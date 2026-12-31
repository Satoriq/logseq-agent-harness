/**
 * Rebuilds the plugin, the Orchestrator copy it carries and the Logseq AI app after a session changed their code.
 * It never reloads the plugin or restarts the Orchestrator: a restart interrupts replies, so the user picks the moment.
 */
import { mkdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { raiseVersions, saveBuiltVersions } from './build-stamp.mjs';
import { listProjectFiles, runScript, STATE_FOLDER } from './hook-tools.mjs';
import { findSessionChanges, saveSessionCheck } from './session-changes.mjs';

const CHECKS_FILE = 'build-session-checks.json';
const BUILT_CODE = /^(?:(?:plugin|core|helper)\/src|orchestrator\/(?:src|bin|prompts|scripts))\//;
const NOTES = /\/README\.md$/;
/** `stage:orchestrator` copies the Orchestrator, `bundle` builds the rest. The type check already ran. */
const BUILD_SCRIPTS = ['stage:orchestrator', 'bundle'];
const LOCK_FOLDER = join(STATE_FOLDER, 'build.lock');
const ABANDONED_LOCK_MS = 10 * 60 * 1000;

/** Two builds at once would delete each other's files. */
function takeLock() {
  const lock = statSync(LOCK_FOLDER, { throwIfNoEntry: false });
  if (lock && Date.now() - lock.mtimeMs > ABANDONED_LOCK_MS) rmSync(LOCK_FOLDER, { recursive: true, force: true });
  mkdirSync(STATE_FOLDER, { recursive: true });
  try {
    mkdirSync(LOCK_FOLDER);
    return true;
  } catch {
    return false;
  }
}

async function build(changed) {
  const versions = raiseVersions(changed);
  for (const script of BUILD_SCRIPTS) {
    const { hasFailed } = await runScript(script, { folder: 'plugin' });
    if (hasFailed) return null;
  }
  saveBuiltVersions(versions);
  return versions;
}

/** What to tell the user, or null when this session changed no built code since its last build. */
export async function rebuildAfterChanges(hookInput, passesTypecheck) {
  const startedAt = Date.now();
  const builtCode = listProjectFiles().filter((path) => BUILT_CODE.test(path) && !NOTES.test(path));
  const changed = findSessionChanges(hookInput, builtCode, CHECKS_FILE);
  if (changed.length === 0) return null;
  if (!(await passesTypecheck())) return 'Not rebuilt: the type check fails. The next reply tries again.';
  if (!takeLock()) return 'Not rebuilt: another session is building. The next reply tries again.';

  try {
    const versions = await build(changed);
    if (!versions) return 'The rebuild failed. Run npm run build in plugin/.';

    saveSessionCheck(hookInput, startedAt, CHECKS_FILE);
    const built = Object.entries(versions).map(([name, version]) => `${name} ${version}`);
    return `Rebuilt: ${built.join(', ')}. Reload the plugin in Logseq, then restart the Orchestrator if the panel asks.`;
  } finally {
    rmSync(LOCK_FOLDER, { recursive: true, force: true });
  }
}
