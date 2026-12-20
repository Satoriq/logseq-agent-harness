import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import type { ElectronManifest, RunTool, ToolRun } from '../../src/automation/helper-app/types.ts';

/** A zip entry for the writer: a file, or a symlink whose content is its target. */
export type FixtureEntry = { name: string; content?: string; linkTarget?: string };

const FILE_MODE = 0o100_644;
const LINK_MODE = 0o120_777;
const MADE_BY_UNIX = (3 << 8) | 20;

/** A minimal stored (uncompressed) zip with Unix modes, enough for the reader and the safety check. */
export function buildZip(entries: readonly FixtureEntry[]): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name);
    const data = Buffer.from(entry.linkTarget ?? entry.content ?? '');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04_03_4b_50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02_01_4b_50, 0);
    header.writeUInt16LE(MADE_BY_UNIX, 4);
    header.writeUInt16LE(20, 6);
    header.writeUInt32LE(data.length, 20);
    header.writeUInt32LE(data.length, 24);
    header.writeUInt16LE(name.length, 28);
    header.writeUInt32LE(((entry.linkTarget === undefined ? FILE_MODE : LINK_MODE) << 16) >>> 0, 38);
    header.writeUInt32LE(offset, 42);
    locals.push(local, name, data);
    central.push(header, name);
    offset += local.length + name.length + data.length;
  }

  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06_05_4b_50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

export const SENTINEL = 'dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX';
/** Electron 42's wire as found in Logseq.app: RunAsNode, NodeOptions and the inspector on. */
export const ELECTRON_42_WIRE = [0x31, 0x30, 0x31, 0x31, 0x30, 0x30, 0x30, 0x31, 0x31];

/** Bytes around a fuse wire, like the framework binary. */
export function fakeFramework(wire: readonly number[] = ELECTRON_42_WIRE): Buffer {
  return Buffer.concat([
    Buffer.from('binary before '),
    Buffer.from(SENTINEL),
    Buffer.from([1, wire.length, ...wire]),
    Buffer.from(' binary after'),
  ]);
}

export function manifestFor(zip: Buffer, system = 'darwin-arm64'): ElectronManifest {
  return {
    version: '45.8.2',
    assets: {
      [system]: {
        name: `electron-v45.8.2-${system}.zip`,
        size: zip.length,
        sha256: createHash('sha256').update(zip).digest('hex'),
      },
    },
  };
}

/** The real zips are not used in tests; this is the layout the extractor would leave. */
const LAYOUT: Readonly<Record<string, readonly string[]>> = {
  darwin: [
    'Electron.app/Contents/MacOS/Electron',
    'Electron.app/Contents/Info.plist',
    'Electron.app/Contents/Resources/default_app.asar',
  ],
  win32: ['electron.exe', 'resources/default_app.asar'],
  linux: ['electron', 'chrome-sandbox', 'resources/default_app.asar'],
};
const FRAMEWORK = 'Electron.app/Contents/Frameworks/Electron Framework.framework/Electron Framework';

async function writeLayout(into: string, system: string): Promise<void> {
  for (const file of LAYOUT[system] ?? []) {
    await mkdir(dirname(join(into, file)), { recursive: true });
    await writeFile(join(into, file), system === 'win32' && file === 'electron.exe' ? 'official exe' : 'x');
  }

  if (system === 'darwin') {
    await mkdir(dirname(join(into, FRAMEWORK)), { recursive: true });
    await writeFile(join(into, FRAMEWORK), fakeFramework());
  }
}

const EXTRACT_FLAGS: ReadonlySet<string> = new Set(['-x', '-xf', '-q']);

export type ToolCall = { program: string; args: readonly string[] };

/**
 * Stands in for ditto, tar, unzip, plutil and codesign. Extracting writes the release layout; the others
 * succeed unless `failing` names them.
 */
export function fakeTools(system: string, failing: readonly string[] = []): { runTool: RunTool; calls: ToolCall[] } {
  const calls: ToolCall[] = [];
  const ok: ToolRun = { ok: true, stdout: '', stderr: '' };
  const runTool: RunTool = async (program, args) => {
    calls.push({ program, args });
    if (failing.some((name) => program.endsWith(name))) return { ok: false, stdout: '', stderr: `${program} broke` };

    // ditto -x -k <zip> <into>, tar -xf <zip> -C <into>, unzip -q <zip> -d <into>: the folder is fourth.
    const extractInto = EXTRACT_FLAGS.has(args[0] ?? '') ? args[3] : undefined;
    if (extractInto) await writeLayout(extractInto, system);

    return ok;
  };
  return { runTool, calls };
}

export type DownloadServer = { base: string; requests: string[]; close: () => Promise<void> };

/** Serves `files` by path on 127.0.0.1, like GitHub's release downloads. */
export async function serveDownloads(files: Readonly<Record<string, Buffer>>): Promise<DownloadServer> {
  const requests: string[] = [];
  const server = createServer((request, response) => {
    const path = request.url ?? '';
    requests.push(path);
    const body = files[path];
    if (!body) {
      response.writeHead(404).end();
      return;
    }

    response.writeHead(200, { 'content-length': body.length }).end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
