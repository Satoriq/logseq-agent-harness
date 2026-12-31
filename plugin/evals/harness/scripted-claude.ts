import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { shellText } from '../agent/eval-orchestrator.ts';

const HOME_FOLDER = 'home';
/** Where Claude Code keeps its own copy of every chat. */
const CONFIG_FOLDER = '.claude';
/** Every `claude` that begins an answer writes its process id into this file. */
const PROCESS_FILE = 'process-ids';
const run = promisify(execFile);

/** Claude Code without the user's account, settings and chats, and with the scripted model in place of the servers. */
export function scriptedClaude(program: string, { url, home }: { url: string; home: string }): string {
  return `#!/bin/sh
mkdir -p ${shellText(home)}
case "$*" in *stream-json*) echo $$ >> ${shellText(join(home, PROCESS_FILE))} ;; esac
export ANTHROPIC_BASE_URL=${shellText(url)} ANTHROPIC_API_KEY=scripted HOME=${shellText(home)}
export CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1
unset CLAUDE_CONFIG_DIR ANTHROPIC_AUTH_TOKEN CLAUDE_CODE_OAUTH_TOKEN
exec ${shellText(program)} "$@"
`;
}

/** The `claude` programs of one lab. Only those are ever stopped. */
export class ScriptedClaude {
  readonly script: string;
  readonly configFolder: string;
  readonly #folder: string;
  readonly #processFile: string;

  /** Everything of this lab is in `folder`, so the programs that belong to it have that name in their arguments. */
  constructor(program: string, { url, folder }: { url: string; folder: string }) {
    const home = join(folder, HOME_FOLDER);
    this.#folder = folder;
    this.#processFile = join(home, PROCESS_FILE);
    this.configFolder = join(home, CONFIG_FOLDER);
    this.script = scriptedClaude(program, { url, home });
  }

  /** The process ids of those that still run, the oldest first. */
  async #running(): Promise<number[]> {
    const ids = (await readFile(this.#processFile, 'utf8').catch(() => '')).split('\n').filter(Boolean);
    if (ids.length === 0) return [];

    // `ps` fails when none of them is there any more.
    const { stdout } = await run('ps', ['-p', ids.join(','), '-o', 'pid=,command=']).catch(() => ({ stdout: '' }));
    return stdout
      .split('\n')
      .filter((line) => line.includes(this.#folder))
      .map((line) => Number.parseInt(line, 10))
      .sort((one, other) => ids.indexOf(String(one)) - ids.indexOf(String(other)));
  }

  /** The one that is at work right now dies. */
  async kill(): Promise<void> {
    const id = (await this.#running()).at(-1);
    if (id !== undefined) process.kill(id, 'SIGKILL');
  }

  /** Ends those that have outlived their Orchestrator. */
  async close(): Promise<void> {
    for (const id of await this.#running()) process.kill(id, 'SIGKILL');
  }
}
