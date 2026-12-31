import { ORCHESTRATOR_SCRIPT } from '../automation/orchestrator-process.ts';
import type { ProjectApp } from '../../../core/src/contracts/project-access.ts';
import { runtimeEnvironment, runtimeProgram } from '../runtime/logseq-runtime.ts';

const SERVER_NAME = 'logseq-ai';
const PROJECT_NAME_DIGITS = 8;
const PLAIN_WORD = /^[\w@%+=:,./\\-]+$/u;
const POSIX_SPECIAL = /["\\$`]/gu;

/** Double quotes work in zsh, bash, PowerShell and cmd. A backslash is an ordinary character on Windows. */
function quoted(word: string, platform: NodeJS.Platform): string {
  if (PLAIN_WORD.test(word) && (platform === 'win32' || !word.includes('\\'))) return word;

  return `"${platform === 'win32' ? word : word.replace(POSIX_SPECIAL, '\\$&')}"`;
}

export type ConnectCommandParts = {
  program: string;
  script: string;
  environment: Record<string, string>;
  platform: NodeJS.Platform;
  /** Where Codex is, when it is not a command that the terminal knows. */
  codex?: string | undefined;
};

const THIS_ORCHESTRATOR = (): ConnectCommandParts => ({
  program: runtimeProgram(),
  script: ORCHESTRATOR_SCRIPT,
  environment: runtimeEnvironment(),
  platform: process.platform,
});

/** Codex has one list of servers for all folders, so each project needs a name of its own there. */
function addServer(app: ProjectApp, project: string, { environment, codex = 'codex' }: ConnectCommandParts): string[] {
  const variables = Object.entries(environment).map(([name, value]) => `${name}=${value}`);

  if (app === 'claude-code') {
    return ['claude', 'mcp', 'add', SERVER_NAME, '--scope', 'local', ...variables.flatMap((pair) => ['-e', pair])];
  }

  const name = `${SERVER_NAME}-${project.slice(-PROJECT_NAME_DIGITS)}`;
  return [codex, 'mcp', 'add', name, ...variables.flatMap((pair) => ['--env', pair])];
}

/** The line for the terminal. It names the project; the token stays in the Orchestrator's own folder. */
export function connectCommand(app: ProjectApp, projectUuid: string, given: Partial<ConnectCommandParts> = {}): string {
  const parts = { ...THIS_ORCHESTRATOR(), ...given };
  const project = projectUuid.toLowerCase();
  const words = [
    ...[...addServer(app, project, parts), '--'],
    ...[parts.program, parts.script, 'mcp', app, '--project', project],
  ];
  const line = words.map((word) => quoted(word, parts.platform)).join(' ');
  // PowerShell runs a quoted program only after "&".
  return parts.platform === 'win32' && line.startsWith('"') ? `& ${line}` : line;
}
