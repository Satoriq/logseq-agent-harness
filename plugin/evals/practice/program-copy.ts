import { constants } from 'node:fs';
import { cp, mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * A run takes minutes, and you may go on working meanwhile. So its Orchestrators start from a copy of the program that is
 * made at the beginning. Otherwise the last ones would run other code than the first ones.
 */

const REPOSITORY = fileURLToPath(new URL('../../../', import.meta.url));
const COPY_NAME = 'logseq-ai-practice-program-';
const PROGRAM_PARTS = [
  ...[
    'orchestrator/bin',
    'orchestrator/src',
    'orchestrator/prompts',
    'orchestrator/scripts',
    'orchestrator/package.json',
  ],
  ...['core/src', 'core/package.json'],
];
const ORCHESTRATOR_PROGRAM = 'orchestrator/bin/logseq-ai-orchestrator.ts';
/** The Orchestrator takes its PDF reader from here. It never changes while a run goes on. */
const PLUGIN_FOLDER = 'plugin';
const PACKAGES = 'node_modules';

export type ProgramCopy = {
  /** The file that Node starts. */
  program: string;
  close: () => Promise<void>;
};

export async function copyProgram(): Promise<ProgramCopy> {
  const folder = await mkdtemp(join(tmpdir(), COPY_NAME));
  const close = (): Promise<void> => rm(folder, { recursive: true, force: true });

  try {
    for (const part of PROGRAM_PARTS) {
      await cp(join(REPOSITORY, part), join(folder, part), { recursive: true, mode: constants.COPYFILE_FICLONE });
    }

    await mkdir(join(folder, PLUGIN_FOLDER));
    await symlink(join(REPOSITORY, PLUGIN_FOLDER, PACKAGES), join(folder, PLUGIN_FOLDER, PACKAGES), 'junction');
    return { program: join(folder, ORCHESTRATOR_PROGRAM), close };
  } catch (error) {
    await close();
    throw error;
  }
}
