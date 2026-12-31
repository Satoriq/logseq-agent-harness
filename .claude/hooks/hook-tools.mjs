/** What the `Stop` hooks share: their input and output, the project's files, and running an npm script. */
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export const PROJECT_ROOT = process.env.CLAUDE_PROJECT_DIR ?? resolve(import.meta.dirname, '../..');

const DEPENDENCY_FOLDERS = ['node_modules', 'plugin/node_modules'];
export const STATE_FOLDER = join(PROJECT_ROOT, 'node_modules/.cache/claude-hooks');
const MAX_SCRIPT_OUTPUT_CHARS = 6_000;
const MAX_COMMAND_OUTPUT_BYTES = 64 * 1024 * 1024;

export function readHookInput() {
  return JSON.parse(readFileSync(0, 'utf8') || '{}');
}

export function finish(output) {
  if (output) process.stdout.write(JSON.stringify(output));
  process.exit(0);
}

export function findMissingDependencyFolder() {
  return DEPENDENCY_FOLDERS.find((folder) => !existsSync(join(PROJECT_ROOT, folder)));
}

/** Tracked and new files, relative to the project root. Git-ignored files don't count. */
export function listProjectFiles() {
  const listing = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
    cwd: PROJECT_ROOT,
    encoding: 'utf8',
    maxBuffer: MAX_COMMAND_OUTPUT_BYTES,
  });
  return listing.split('\0').filter(Boolean);
}

/** What a hook saved after its last pass, or null. */
export function readState(name) {
  const path = join(STATE_FOLDER, name);
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

export function saveState(name, text) {
  const path = join(STATE_FOLDER, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

/** The end of the output is kept when asked: a test runner puts its failures there, a linter does not. */
function shorten(output, { script, keepsEnd }) {
  if (output.length <= MAX_SCRIPT_OUTPUT_CHARS) return output;

  const note = `… cut here. Run npm run ${script} for the full output.`;
  return keepsEnd
    ? `${note}\n${output.slice(-MAX_SCRIPT_OUTPUT_CHARS)}`
    : `${output.slice(0, MAX_SCRIPT_OUTPUT_CHARS)}\n${note}`;
}

/** `folder` is where the script's package.json is, relative to the project root. */
export function runScript(script, { keepsEnd = false, folder = '.' } = {}) {
  return new Promise((resolveScript) => {
    const options = { cwd: join(PROJECT_ROOT, folder), encoding: 'utf8', maxBuffer: MAX_COMMAND_OUTPUT_BYTES };
    execFile('npm', ['run', '--silent', script], options, (error, stdout, stderr) => {
      const output = `${stdout}${stderr}`.trim() || (error?.message ?? '');
      resolveScript({ script, hasFailed: error !== null, output: shorten(output, { script, keepsEnd }) });
    });
  });
}
