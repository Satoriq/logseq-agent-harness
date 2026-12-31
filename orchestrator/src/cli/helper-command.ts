import { createInterface } from 'node:readline/promises';
import { HELPER_PATHS } from '../../../core/src/contracts/helper-app.ts';
import { createHelperApp, defaultHelperAppDeps } from '../automation/helper-app/index.ts';
import { loadOrCreateTokens } from '../security/token-authentication/index.ts';
import type { HelperAppControl, HelperProgress, HelperStatus } from '../automation/helper-app/index.ts';
import { print, setExitCode } from './command-arguments.ts';
import type { CommandContext } from './command-arguments.ts';

const BYTES_PER_MB = 1_000_000;
const PERCENT = 100;
/** Download progress is printed every this many percent. */
const PROGRESS_STEP_PERCENT = 10;
const YES_FLAG = '--yes';
const YES_ANSWER = /^y(es)?$/iu;

const HELPER_COMMAND_TEXT = {
  usage: 'Usage: helper status | install [--yes] | remove [--yes] | toggle',
  install: (version: string, downloadMegabytes: number) =>
    `This downloads Electron ${version} (${downloadMegabytes} MB) from Electron's official GitHub releases, checks its ` +
    'SHA-256 fingerprint and builds the Logseq AI helper app on this computer. No administrator rights.',
  remove: 'This removes the Logseq AI helper app and its Electron files. Its settings stay.',
  question: 'Continue? [y/N] ',
  noTerminal: `No terminal to ask in: run it again with ${YES_FLAG} to confirm.`,
  cancelled: 'Nothing was changed.',
  unsupported: 'The helper app has no pinned Electron for this system.',
  toggled: { sent: 'Shown or hidden.', launched: 'Starting the helper app.' },
  noOrchestrator: (detail: string) => `The Orchestrator did not answer (${detail}). Start it, then try again.`,
} as const;

function megabytes(bytes: number): number {
  return Math.round(bytes / BYTES_PER_MB);
}

/** What is installed and what is pinned. */
function installLines(status: HelperStatus): string[] {
  return [
    status.installed ? `Installed: Electron ${status.version ?? '?'} at ${status.path ?? '?'}` : 'Not installed.',
    `Pinned: Electron ${status.pinnedVersion} (${megabytes(status.downloadBytes)} MB download)`,
  ];
}

/** What needs the user: an update, the Linux sandbox command, a failed install. */
function noticeLines(status: HelperStatus): string[] {
  const sandbox = status.linuxSandbox;
  const failure = status.progress?.phase === 'failed' ? status.progress.error : undefined;
  return [
    status.updateAvailable ? 'An update is available: run "helper install" again.' : '',
    sandbox?.state === 'blocked' ? `Electron's sandbox is blocked on this system. Run once:\n  ${sandbox.command}` : '',
    failure === undefined ? '' : `Last install failed: ${failure}`,
  ].filter(Boolean);
}

function printStatus(status: HelperStatus): void {
  const lines = status.supported
    ? [...installLines(status), ...noticeLines(status)]
    : [HELPER_COMMAND_TEXT.unsupported];

  for (const line of lines) print(line);
}

async function confirmed(args: readonly string[], question: string): Promise<boolean> {
  print(question);
  if (args.includes(YES_FLAG)) return true;

  if (!process.stdin.isTTY) {
    print(HELPER_COMMAND_TEXT.noTerminal);
    return false;
  }

  const prompt = createInterface({ input: process.stdin, output: process.stdout });

  try {
    return YES_ANSWER.test((await prompt.question(HELPER_COMMAND_TEXT.question)).trim());
  } finally {
    prompt.close();
  }
}

/** Prints each phase once, and the download every 10 %. */
function progressPrinter(): (progress: HelperProgress) => void {
  let lastPhase = '';
  let lastStep = -1;

  return (progress) => {
    const step = Math.floor((progress.bytes / Math.max(progress.totalBytes, 1)) * (PERCENT / PROGRESS_STEP_PERCENT));
    const isNewStep = progress.phase === 'downloading' && step !== lastStep;
    if (progress.phase === lastPhase && !isNewStep) return;

    lastPhase = progress.phase;
    lastStep = step;
    print(progress.phase === 'downloading' ? `downloading ${step * PROGRESS_STEP_PERCENT}%` : progress.phase);
  };
}

async function install(helper: HelperAppControl, args: readonly string[]): Promise<boolean> {
  const status = await helper.status();

  if (!status.supported) {
    print(HELPER_COMMAND_TEXT.unsupported);
    return false;
  }

  const question = HELPER_COMMAND_TEXT.install(status.pinnedVersion, megabytes(status.downloadBytes));

  if (!(await confirmed(args, question))) {
    print(HELPER_COMMAND_TEXT.cancelled);
    return false;
  }

  printStatus(await helper.install(progressPrinter()));
  return true;
}

async function remove(helper: HelperAppControl, args: readonly string[]): Promise<boolean> {
  if (!(await confirmed(args, HELPER_COMMAND_TEXT.remove))) {
    print(HELPER_COMMAND_TEXT.cancelled);
    return false;
  }

  printStatus(await helper.remove());
  return true;
}

const TOGGLE_PATH = HELPER_PATHS.events.replace('events', 'toggle');

/** Asks the running Orchestrator to show or hide the helper's window, starting the helper when it is not running. */
async function toggle({ config, paths }: CommandContext): Promise<boolean> {
  const { plugin } = await loadOrCreateTokens(paths.tokens);

  try {
    const response = await fetch(`http://127.0.0.1:${config.port}${TOGGLE_PATH}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${plugin}`, 'Content-Type': 'application/json' },
      body: '{}',
    });
    const body = (await response.json()) as { result?: 'sent' | 'launched'; error?: string };
    print(body.result ? HELPER_COMMAND_TEXT.toggled[body.result] : (body.error ?? `HTTP ${response.status}`));
    return response.ok;
  } catch (error) {
    print(HELPER_COMMAND_TEXT.noOrchestrator(error instanceof Error ? error.message : String(error)));
    return false;
  }
}

/** `helper status | install | remove | toggle`: the same actions as the panel's helper card, from a terminal. */
export async function runHelperCommand(context: CommandContext): Promise<void> {
  const { args, config, paths } = context;
  const helper = createHelperApp(defaultHelperAppDeps(paths.root, `http://127.0.0.1:${config.port}`));
  const [action = 'status', ...rest] = args;

  if (action === 'toggle') return setExitCode(await toggle(context));

  if (action === 'status') return printStatus(await helper.status());

  if (action === 'install') return setExitCode(await install(helper, rest));

  if (action === 'remove') return setExitCode(await remove(helper, rest));

  throw new Error(HELPER_COMMAND_TEXT.usage);
}
