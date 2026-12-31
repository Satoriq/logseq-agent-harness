import { readFile } from 'node:fs/promises';
import { isTunnelId } from '../../../../core/src/contracts/connected-apps.ts';
import type { TunnelStatus } from '../../../../core/src/contracts/connected-apps.ts';
import { isRecord } from '../../../../core/src/shared/guards.ts';
import { writeFileAtomic } from '../../configuration/orchestrator-configuration/index.ts';
import { isPlausibleApiKey, secretStoreFailure } from '../../security/keychain-secrets/index.ts';
import type { Secrets } from '../../security/keychain-secrets/index.ts';
import { TUNNEL_KEY_NAME } from '../chatgpt-tunnel/chatgpt-tunnel-constants.ts';
import type { TunnelOptions } from '../chatgpt-tunnel/index.ts';
import type { TunnelProgram } from '../chatgpt-tunnel/tunnel-program.ts';
import type { TunnelProcess } from '../chatgpt-tunnel/tunnel-process.ts';
import { ConnectedAppError } from '../client-connections/connected-app-error.ts';
import { CONNECTED_APP_ERROR } from './connected-apps-constants.ts';

export type ChatgptConnectionOptions = Pick<TunnelOptions, 'runtimeEnvironment'> & {
  /** Keeps the tunnel's id. The key is in the password store. */
  file: string;
  secrets: Secrets;
  tunnel: Pick<TunnelProcess, 'start' | 'stop' | 'health'>;
  program: Pick<TunnelProgram, 'find' | 'offer' | 'ensure'>;
};

export type TunnelInput = { tunnelId?: string | undefined; tunnelKey?: string | undefined };

/** The tunnel that lets ChatGPT's site reach this Orchestrator: its id, its key and the program that runs it. */
export class ChatgptConnection {
  readonly #options: ChatgptConnectionOptions;

  constructor(options: ChatgptConnectionOptions) {
    this.#options = options;
  }

  /** Saves what was typed. A part that was left empty keeps its saved value. */
  async save({ tunnelId, tunnelKey }: TunnelInput): Promise<void> {
    const { file, secrets } = this.#options;
    if (tunnelId !== undefined && !isTunnelId(tunnelId)) throw new ConnectedAppError(CONNECTED_APP_ERROR.tunnelId);
    if (tunnelKey !== undefined && !isPlausibleApiKey(tunnelKey)) throw new ConnectedAppError(CONNECTED_APP_ERROR.key);

    if (tunnelKey !== undefined && (await secrets.set?.(TUNNEL_KEY_NAME, tunnelKey)) !== true) {
      throw new ConnectedAppError(secretStoreFailure('save'));
    }

    if (tunnelId !== undefined) await writeFileAtomic(file, `${JSON.stringify({ tunnelId }, null, 2)}\n`);
  }

  /**
   * Gets everything the tunnel needs: checks the saved id and key first, so nothing is downloaded for a click that
   * can't work, then downloads the program if it is missing.
   */
  async prepare(): Promise<void> {
    const { secrets, program } = this.#options;
    if ((await this.#tunnelId()) === null) throw new ConnectedAppError(CONNECTED_APP_ERROR.noId);
    if (!(await secrets.has(TUNNEL_KEY_NAME))) throw new ConnectedAppError(CONNECTED_APP_ERROR.noKey);

    await program.ensure();
  }

  /** Runs the tunnel for one connection's adapter. Throws a ConnectedAppError that says which part is missing. */
  async start(adapter: TunnelOptions['adapter']): Promise<void> {
    const { secrets, tunnel, runtimeEnvironment } = this.#options;
    const program = this.#options.program.find();
    if (program === undefined) throw new ConnectedAppError(CONNECTED_APP_ERROR.noProgram);

    const tunnelId = await this.#tunnelId();
    if (tunnelId === null) throw new ConnectedAppError(CONNECTED_APP_ERROR.noId);

    const key = await secrets.get(TUNNEL_KEY_NAME);
    if (key === null) throw new ConnectedAppError(CONNECTED_APP_ERROR.noKey);

    tunnel.start({ program, tunnelId, key, adapter, ...(runtimeEnvironment ? { runtimeEnvironment } : {}) });
  }

  stop(): void {
    this.#options.tunnel.stop();
  }

  async forgetKey(): Promise<void> {
    const { secrets } = this.#options;
    this.stop();
    if (!(await secrets.has(TUNNEL_KEY_NAME))) return;
    if ((await secrets.remove?.(TUNNEL_KEY_NAME)) !== true) throw new ConnectedAppError(secretStoreFailure('remove'));
  }

  async status(isConnected: boolean): Promise<TunnelStatus> {
    const { secrets, program, tunnel } = this.#options;
    const download = program.offer();
    const parts = {
      hasProgram: program.find() !== undefined,
      ...(download ? { download } : {}),
      hasKey: await secrets.has(TUNNEL_KEY_NAME),
      isKeyUnencrypted: (await secrets.isUnencrypted?.(TUNNEL_KEY_NAME)) === true,
      tunnelId: await this.#tunnelId(),
    };
    const health = await tunnel.health();
    if (health.state !== 'off' || !isConnected) return { ...parts, ...health };

    // Connected, but the Orchestrator could not start the tunnel.
    return { ...parts, state: 'failed', problem: missingPart(parts) };
  }

  async #tunnelId(): Promise<string | null> {
    try {
      const saved: unknown = JSON.parse(await readFile(this.#options.file, 'utf8'));
      const tunnelId = isRecord(saved) && typeof saved.tunnelId === 'string' ? saved.tunnelId : undefined;
      return isTunnelId(tunnelId) ? tunnelId : null;
    } catch {
      // No file yet, or a damaged one: the user pastes the id again.
      return null;
    }
  }
}

function missingPart({ hasProgram, hasKey, tunnelId }: Omit<TunnelStatus, 'state'>): TunnelStatus['problem'] {
  if (!hasProgram) return 'no-program';
  if (tunnelId === null) return 'no-id';

  return hasKey ? 'stopped' : 'no-key';
}
