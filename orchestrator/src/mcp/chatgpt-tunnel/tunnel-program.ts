import { existsSync, readdirSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { TunnelDownload } from '../../../../core/src/contracts/connected-apps.ts';
import { log } from '../../observability/orchestrator-logger/index.ts';
import { downloadAsset } from '../../runtime/pinned-archive/download-asset.ts';
import { extractZip } from '../../runtime/pinned-archive/extract-zip.ts';
import { realRunTool } from '../../runtime/pinned-archive/run-tool.ts';
import type { PinnedAsset, PinnedRelease, RunTool } from '../../runtime/pinned-archive/types.ts';
import { listZipEntries } from '../../runtime/pinned-archive/zip-entries.ts';
import { checkZipEntries } from '../../runtime/pinned-archive/zip-safety.ts';
import { isOlderVersion } from '../../../../core/src/contracts/orchestrator-version.ts';
import { ConnectedAppError } from '../client-connections/connected-app-error.ts';
import {
  TUNNEL_DOWNLOAD_BASE,
  TUNNEL_INSTALL_LIMIT,
  TUNNEL_INSTALL_TEXT,
  TUNNEL_PROGRAM,
  TUNNEL_PROGRAM_MODE,
  tunnelProgramFile,
} from './chatgpt-tunnel-constants.ts';
import { TUNNEL_CLIENT_MANIFEST } from './tunnel-client-manifest.ts';

const VERSION_FOLDER = /^\d+\.\d+\.\d+$/u;
const STAGING_PREFIX = 'install-';

export type TunnelProgramOptions = {
  /** The Orchestrator's own copies, one folder for each version. */
  folder: string;
  platform: NodeJS.Platform;
  arch: string;
  release: PinnedRelease;
  /** Where the zips are downloaded from; only tests change it. */
  downloadBase: string;
  fetch: typeof fetch;
  runTool: RunTool;
};

/**
 * OpenAI's tunnel-client: the pinned release that the Orchestrator downloads from GitHub when the user connects ChatGPT.
 * A download is used only when its size and SHA-256 match the pin in this repo, and no other copy is ever started.
 */
export class TunnelProgram {
  readonly #options: TunnelProgramOptions;

  constructor(options: TunnelProgramOptions) {
    this.#options = options;
  }

  /** An older own copy still counts, so a plugin update with a newer pin never ends a connection. */
  find(): string | undefined {
    return this.#currentCopy() ?? this.#olderCopy();
  }

  /** What `ensure` would download. Undefined when nothing is to do, or without a release for this system. */
  offer(): TunnelDownload | undefined {
    const asset = this.#asset();
    if (!asset || this.#currentCopy() !== undefined) return undefined;

    return { version: this.#options.release.version, bytes: asset.size };
  }

  /** Gets the pinned release unless it is there. An older copy will do when that fails, such as while offline. */
  async ensure(): Promise<void> {
    if (this.#currentCopy() !== undefined) return;

    try {
      await this.#install();
    } catch (error) {
      if (this.#olderCopy() === undefined) throw error;

      log.warn('tunnel-client was not updated', { error: String(error) });
    }
  }

  #asset(): PinnedAsset | undefined {
    const { release, platform, arch } = this.#options;
    return release.assets[`${platform}-${arch}`];
  }

  #copyOf(version: string): string {
    const { folder, platform } = this.#options;
    return join(folder, version, tunnelProgramFile(platform));
  }

  #currentCopy(): string | undefined {
    const program = this.#copyOf(this.#options.release.version);
    return existsSync(program) ? program : undefined;
  }

  #olderVersions(): string[] {
    const { folder, release } = this.#options;
    if (!existsSync(folder)) return [];

    return readdirSync(folder).filter((name) => VERSION_FOLDER.test(name) && name !== release.version);
  }

  #olderCopy(): string | undefined {
    return this.#olderVersions()
      .toSorted((left, right) => (isOlderVersion(left, right) ? 1 : -1))
      .map((version) => this.#copyOf(version))
      .find((program) => existsSync(program));
  }

  async #install(): Promise<void> {
    const { folder, platform } = this.#options;
    const asset = this.#asset();
    if (!asset) throw new ConnectedAppError(TUNNEL_INSTALL_TEXT.unsupported);

    await mkdir(folder, { recursive: true });
    const staging = await mkdtemp(join(folder, STAGING_PREFIX));

    try {
      const unpacked = await this.#fetchAndUnpack(asset, staging);
      await this.#place(join(unpacked, tunnelProgramFile(platform)));
    } catch (error) {
      throw new ConnectedAppError(installFailure(error), { cause: error });
    } finally {
      await rm(staging, { recursive: true, force: true });
    }

    await this.#removeOlderCopies();
  }

  async #fetchAndUnpack(asset: PinnedAsset, staging: string): Promise<string> {
    const { downloadBase, release, fetch, platform, runTool } = this.#options;
    const zip = join(staging, asset.name);
    await downloadAsset({
      ...{ product: TUNNEL_PROGRAM, asset, file: zip, fetch },
      url: `${downloadBase}/v${release.version}/${asset.name}`,
      timeoutMs: TUNNEL_INSTALL_LIMIT.downloadTimeoutMs,
    });
    checkZipEntries(
      await listZipEntries(zip, TUNNEL_INSTALL_LIMIT.maxZipEntries),
      TUNNEL_INSTALL_LIMIT.maxUnpackedBytes,
    );
    const into = join(staging, 'unpacked');
    await extractZip({ zip, into, system: platform }, runTool);
    return into;
  }

  /** Only the program is kept. The zip's `cloudflared` is for users with a Cloudflare token, and never runs here. */
  async #place(unpacked: string): Promise<void> {
    if (!existsSync(unpacked)) throw new Error(TUNNEL_INSTALL_TEXT.notInZip);

    const { folder, release } = this.#options;
    await chmod(unpacked, TUNNEL_PROGRAM_MODE);
    await mkdir(join(folder, release.version), { recursive: true });
    await rename(unpacked, this.#copyOf(release.version));
  }

  async #removeOlderCopies(): Promise<void> {
    for (const version of this.#olderVersions()) {
      await rm(join(this.#options.folder, version), { recursive: true, force: true }).catch((error: unknown) => {
        // Windows keeps a program that still runs. The next update removes it.
        log.warn('an older tunnel-client was not removed', { version, error: String(error) });
      });
    }
  }
}

/** Node reports a lost connection as a TypeError without a useful text. */
function installFailure(error: unknown): string {
  if (error instanceof TypeError) return TUNNEL_INSTALL_TEXT.offline;
  if (error instanceof Error && error.name === 'TimeoutError') return TUNNEL_INSTALL_TEXT.timeout;

  return error instanceof Error ? error.message : TUNNEL_INSTALL_TEXT.failed;
}

export function createTunnelProgram(folder: string): TunnelProgram {
  const { platform, arch } = process;
  return new TunnelProgram({
    ...{ folder, platform, arch, fetch: globalThis.fetch },
    release: TUNNEL_CLIENT_MANIFEST,
    downloadBase: TUNNEL_DOWNLOAD_BASE,
    runTool: realRunTool(homedir()),
  });
}
