import { access, readFile } from 'node:fs/promises';
import { dirname, isAbsolute } from 'node:path';
import { clientConfigFiles } from './client-config-files.ts';
import type { ClientPlace } from './client-config-files.ts';
import { findEntry } from './config-entries.ts';
import type { ConfiguredClientName } from './types.ts';

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

async function startsOurAdapter(client: ConfiguredClientName, server: string, file: string): Promise<boolean> {
  const text = await readFile(file, 'utf8').catch(() => '');
  const entry = findEntry(client, server, text);
  if (!entry?.isOurs) return false;

  // A bare name such as "node" is looked up on PATH by the app itself.
  const paths = [entry.command, entry.script].filter((path) => path !== undefined && isAbsolute(path));
  return (await Promise.all(paths.map((path) => exists(path ?? '')))).every(Boolean);
}

/** The app has made its folder, so it is on this computer. */
export async function isInstalled(client: ConfiguredClientName, place: ClientPlace): Promise<boolean> {
  const files = await clientConfigFiles(client, place);
  return (await Promise.all(files.map((file) => exists(dirname(file))))).some(Boolean);
}

/** The app's config starts our adapter, and what it starts is still there. A plugin update can move it. */
export async function isEntryWorking(
  { client, server }: { client: ConfiguredClientName; server: string },
  place: ClientPlace,
): Promise<boolean> {
  const files = await clientConfigFiles(client, place);
  return (await Promise.all(files.map((file) => startsOurAdapter(client, server, file)))).every(Boolean);
}
