import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { app } from 'electron';
import { isHelperLocation, parseHelperSettings } from '../../../core/src/contracts/helper-app.ts';
import type { HelperLocation, HelperSettings } from '../../../core/src/contracts/helper-app.ts';
import { isBounds } from '../../../plugin/src/panel/floating-panel/geometry.ts';
import type { Bounds } from '../../../plugin/src/panel/floating-panel/geometry.ts';
import { LOADER_CONFIG_FILE, WINDOW_BOUNDS_FILE } from './helper-main-constants.ts';

/** What the Orchestrator wrote for this app. The loader already checked that `main` is this script. */

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as unknown;
  } catch {
    return null;
  }
}

/** `resources/app/loader.json` names the location file in the Orchestrator data folder. */
export async function readLocation(): Promise<HelperLocation | null> {
  const loader = (await readJson(join(app.getAppPath(), LOADER_CONFIG_FILE))) as { locationFile?: unknown } | null;
  const locationFile = loader?.locationFile;
  if (typeof locationFile !== 'string') return null;

  const location = await readJson(locationFile);
  return isHelperLocation(location) ? location : null;
}

/** Read again before every connection: the panel can renew it. */
export async function readToken(location: HelperLocation): Promise<string | null> {
  const saved = (await readJson(location.tokenFile)) as { token?: unknown } | null;
  return typeof saved?.token === 'string' ? saved.token : null;
}

export async function readSettings(location: HelperLocation): Promise<HelperSettings> {
  return parseHelperSettings(await readJson(location.settingsFile));
}

function boundsFile(): string {
  return join(app.getPath('userData'), WINDOW_BOUNDS_FILE);
}

export async function readWindowBounds(): Promise<Bounds | undefined> {
  const bounds = await readJson(boundsFile());
  return isBounds(bounds) ? bounds : undefined;
}

export async function saveWindowBounds(bounds: Bounds): Promise<void> {
  await writeFile(boundsFile(), JSON.stringify(bounds), { mode: 0o600 }).catch(() => undefined);
}
