/**
 * Gives each automatic build version numbers of its own. Logseq loads a new bundle only when the version in its address
 * changes, and the panel offers to restart the Orchestrator only when the Orchestrator's version went up.
 */
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT_ROOT, readState, saveState } from './hook-tools.mjs';

const STATE_FILE = 'last-build.json';
const SHARED_CODE = /^core\/src\//;
const PANEL_CODE = /^plugin\/src\//;
const ORCHESTRATOR_CODE = /^orchestrator\//;
const LAST_NUMBER = /\d+$/;

/** In each file the pattern's first match is the version. The first file of a part is the one that is read. */
const PARTS = {
  Orchestrator: {
    isChangedBy: (path) => ORCHESTRATOR_CODE.test(path) || SHARED_CODE.test(path),
    files: [['core/src/contracts/orchestrator-version.ts', /(?<=ORCHESTRATOR_VERSION = ')[\d.]+/]],
  },
  panel: {
    isChangedBy: (path) => PANEL_CODE.test(path) || SHARED_CODE.test(path),
    files: [['plugin/src/metadata/panel-version.ts', /(?<=PANEL_VERSION = ')[\d.]+/]],
  },
  plugin: {
    isChangedBy: () => true,
    files: [
      ['plugin/package.json', /(?<="version": ")[\d.]+/],
      ['plugin/package-lock.json', /(?<="version": ")[\d.]+/],
      ['plugin/package-lock.json', /(?<="packages": \{\s+"": \{\s+"name": "[^"]+",\s+"version": ")[\d.]+/],
      ['plugin/index.html', /(?<=\?__v__=)[\d.]+/],
    ],
  },
};

function readLastBuild() {
  try {
    return JSON.parse(readState(STATE_FILE) ?? '{}');
  } catch {
    return {};
  }
}

function readVersion([path, pattern]) {
  const version = pattern.exec(readFileSync(join(PROJECT_ROOT, path), 'utf8'))?.[0];
  if (!version) throw new Error(`No version found in ${path}`);
  return version;
}

function writeVersion([path, pattern], version) {
  const fullPath = join(PROJECT_ROOT, path);
  const text = readFileSync(fullPath, 'utf8');
  const updated = text.replace(pattern, version);
  if (updated !== text) writeFileSync(fullPath, updated);
}

const changeTime = (path) => statSync(join(PROJECT_ROOT, path)).ctimeMs;

/** Raises the versions of the changed parts. One that Claude already raised since the last build stays as it is. */
export function raiseVersions(changedFiles) {
  const lastBuild = readLastBuild();
  const stamped = { ...lastBuild.stamped };
  const versions = {};
  for (const [name, { isChangedBy, files }] of Object.entries(PARTS)) {
    const version = readVersion(files[0]);
    const isUsed = version === (lastBuild.versions?.[name] ?? version);
    versions[name] = version;
    if (!isUsed || !changedFiles.some(isChangedBy)) continue;

    versions[name] = version.replace(LAST_NUMBER, (number) => String(Number(number) + 1));
    for (const file of files) {
      writeVersion(file, versions[name]);
      stamped[file[0]] = changeTime(file[0]);
    }
  }
  // Saved before the build, so its version files never look like a session's edit. `versions` waits for its success.
  saveState(STATE_FILE, JSON.stringify({ ...lastBuild, stamped }));
  return versions;
}

export function saveBuiltVersions(versions) {
  saveState(STATE_FILE, JSON.stringify({ ...readLastBuild(), versions }));
}

/** True when this file last changed because a build raised its version. */
export function createStampCheck() {
  const { stamped = {} } = readLastBuild();
  return (path, time) => stamped[path] === time;
}
