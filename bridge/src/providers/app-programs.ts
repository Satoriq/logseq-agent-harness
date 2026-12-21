import { stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { DESKTOP_APPS, LINUX_APP_PARENTS, LINUX_APPS, PROGRAM_LABELS } from './installed-programs-constants.ts';
import { entries, folderFrom } from './program-candidates.ts';
import type { Candidate, SearchPlace } from './program-candidates.ts';

const CACHED_BUILD = /^[a-f0-9]{12,64}$/iu;
const STORE_PACKAGE = /^OpenAI\.(Codex|ChatGPT)_[\d.]+_(?:x64|arm64)__2p2nqsd0c76g0$/iu;

/** Codex inside the ChatGPT and Codex desktop apps. */
export async function appPrograms(place: SearchPlace): Promise<Candidate[]> {
  if (place.platform === 'darwin') return macApps(place);
  if (place.platform === 'linux') return linuxApps(place);

  return place.platform === 'win32' ? windowsApps(place) : [];
}

/** The places inside one app's resources folder where Codex has been shipped. */
function inResources(root: string, label: string, { exe, key = root }: { exe: string; key?: string }): Candidate[] {
  return ['codex-cli/bin', 'bin', ''].map((directory) => ({ path: join(root, directory, exe), label, key }));
}

function macApps({ home, systemBinDirectories }: SearchPlace): Candidate[] {
  const parents = [join(home, 'Applications'), ...(systemBinDirectories ? [] : ['/Applications'])];
  return parents.flatMap((parent) =>
    DESKTOP_APPS.flatMap((app) =>
      inResources(join(parent, `${app}.app/Contents/Resources`), `${app} app`, { exe: 'codex' }),
    ),
  );
}

function linuxApps({ home, systemBinDirectories }: SearchPlace): Candidate[] {
  const parents = [join(home, '.local/opt'), ...(systemBinDirectories ? [] : LINUX_APP_PARENTS)];
  return parents.flatMap((parent) =>
    LINUX_APPS.flatMap((app) => {
      const label = app.toLowerCase() === 'chatgpt' ? PROGRAM_LABELS.chatGptApp : PROGRAM_LABELS.codexApp;
      return inResources(join(parent, app, 'resources'), label, { exe: 'codex' });
    }),
  );
}

async function windowsApps({ home, env }: SearchPlace): Promise<Candidate[]> {
  const local = folderFrom(env.LOCALAPPDATA, home, 'AppData/Local');
  const programFiles = [env.ProgramFiles, env.PROGRAMFILES].find(Boolean) ?? '';
  const parents = [join(local, 'Programs'), programFiles].filter((parent) => isAbsolute(parent));
  const installed = parents.flatMap((parent) =>
    DESKTOP_APPS.flatMap((app) => inResources(join(parent, app, 'resources'), `${app} app`, { exe: 'codex.exe' })),
  );
  const cached = await cachedBuilds(join(local, 'OpenAI/Codex/bin'));
  const store = isAbsolute(programFiles) ? await storeApps(join(programFiles, 'WindowsApps')) : [];
  return [...installed, ...cached, ...store];
}

/** Newest first: the app keeps the builds it downloaded in folders named by hash. */
async function cachedBuilds(cache: string): Promise<Candidate[]> {
  const folders = (await entries(cache)).filter((name) => CACHED_BUILD.test(name));
  const builds = await Promise.all(
    folders.map(async (name) => {
      const path = join(cache, name, 'codex.exe');
      return { path, time: (await stat(path).catch(() => null))?.mtimeMs ?? 0 };
    }),
  );
  return builds
    .sort((first, second) => second.time - first.time)
    .map(({ path }) => ({ path, label: PROGRAM_LABELS.codexApp, key: 'codex-cache' }));
}

async function storeApps(store: string): Promise<Candidate[]> {
  const packages = (await entries(store)).sort((first, second) =>
    second.localeCompare(first, undefined, { numeric: true }),
  );
  return packages.flatMap((name) => {
    const app = STORE_PACKAGE.exec(name)?.[1];
    return app === undefined
      ? []
      : inResources(join(store, name, 'app/resources'), `${app} app (Store)`, {
          exe: 'codex.exe',
          key: `OpenAI.${app}`,
        });
  });
}
