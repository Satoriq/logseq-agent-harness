import { BRIDGE_SCRIPT } from '../automation/bridge-process.ts';
import { CLAUDE_CODE_CLIENT } from '../mcp/client-connections/index.ts';
import { runtimeEnvironment, runtimeProgram } from '../runtime/logseq-runtime.ts';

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
};

const THIS_BRIDGE = (): ConnectCommandParts => ({
  program: runtimeProgram(),
  script: BRIDGE_SCRIPT,
  environment: runtimeEnvironment(),
  platform: process.platform,
});

/** The line for the terminal of a repo. It names the project; the token stays in the Bridge's own folder. */
export function connectCommand(projectUuid: string, parts: ConnectCommandParts = THIS_BRIDGE()): string {
  const { program, script, environment, platform } = parts;
  const variables = Object.entries(environment).flatMap(([name, value]) => ['-e', `${name}=${value}`]);
  const words = [
    ...['claude', 'mcp', 'add', 'logseq-ai', '--scope', 'local', ...variables, '--'],
    ...[program, script, 'mcp', CLAUDE_CODE_CLIENT, '--project', projectUuid.toLowerCase()],
  ];
  return words.map((word) => quoted(word, platform)).join(' ');
}
