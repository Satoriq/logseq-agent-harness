import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readList, readRecord } from '../../../core/src/shared/field-readers.ts';
import { EvalOrchestrator, shellText } from '../agent/eval-orchestrator.ts';
import type { OrchestratorSetup } from '../agent/eval-orchestrator.ts';
import type { LogseqRoot } from './logseq-root.ts';
import { logseqProgram } from './logseq-root.ts';
import type { OpenThings } from './open-things.ts';
import { placeFolder, takeFolder } from './place-folder.ts';
import { CLOCK_VARIABLE, PRACTICE_GRAPH, START_HOUR, TODAY } from './practice-constants.ts';
import { copyPractice, practiceTemplate } from './practice-graph.ts';
import type { GraphPlan } from './practice-graph.ts';
import { copyProgram } from './program-copy.ts';

const FAILING_WRITES_FILE = 'failing-writes';
/** What the Orchestrator's calls look like that change a graph. */
const WRITE_COMMANDS = 'upsert\\ *|remove\\ *';
const CLOCK_MODULE = new URL('./fixed-clock.ts', import.meta.url).href;
/** The plugin's package.json names no module type, and Node would say so at every start. */
const NO_MODULE_WARNING = '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON';
/** The moment at which every chat begins. */
const STARTS_AT = new Date(`${TODAY}T${START_HOUR}:00`).getTime();
const FAILURE = JSON.stringify({ status: 'error', error: { code: 'db-worker-busy', message: 'the graph is busy' } });

/** Which of the next changes to the graph go wrong. */
export type FailingWrites = {
  /** This many still work before that. */
  works?: number;
  fails: number;
  /** Logseq makes the change, and only its answer gets lost. */
  isDone?: boolean;
};

const DONE = 'done';
const NOT_DONE = 'not-done';

const failureLine = ({ works = 0, fails, isDone = false }: FailingWrites): string =>
  `${works} ${fails} ${isDone ? DONE : NOT_DONE}\n`;

/**
 * Runs the real `logseq` program on one throwaway folder. While the file `failures` says so, changes go wrong.
 * Previews of a change are left alone.
 */
export function practiceLogseq(program: string, { folder, failures }: { folder: string; failures: string }): string {
  const [real, file] = [`${shellText(program)} "$@" --root-dir=${shellText(folder)}`, shellText(failures)];
  return `#!/bin/sh
case "$*" in
  *--dry-run*) ;;
  ${WRITE_COMMANDS})
    read -r works fails outcome 2>/dev/null < ${file} || fails=0
    if [ "\${works:-0}" -gt 0 ]; then
      echo "$((works - 1)) $fails $outcome" > ${file}
    elif [ "\${fails:-0}" -gt 0 ]; then
      echo "0 $((fails - 1)) $outcome" > ${file}
      if [ "$outcome" = ${DONE} ]; then ${real} > /dev/null; fi
      echo ${shellText(FAILURE)}
      exit 1
    fi ;;
esac
exec ${real}
`;
}

/** The number of a note in the graph, which Logseq's program wants in a list of notes. */
const numberQuery = (uuid: string): string => `[:find ?note . :where [?note :block/uuid #uuid "${uuid}"]]`;

/** What every place of a run starts from: the same graph and the same program. */
export type PracticeBase = { template: string; program: string };

export async function practiceBase(plan: GraphPlan, open: OpenThings): Promise<PracticeBase> {
  const template = await practiceTemplate(plan);
  const { program, close } = await copyProgram();
  open.add(close);
  return { template, program };
}

/** What one place needs beyond the graph: another program in place of Claude, for example. */
export type PlaceOptions = Pick<OrchestratorSetup, 'config' | 'environment'> & { claudeScript?: string };

/** A fresh copy of the practice graph, with an Orchestrator that can reach only this copy. */
export class PracticePlace {
  readonly root: LogseqRoot;
  readonly orchestrator: EvalOrchestrator;
  readonly #folder: string;
  readonly #openedAt = Date.now();

  private constructor(folder: string, root: LogseqRoot, orchestrator: EvalOrchestrator) {
    this.#folder = folder;
    this.root = root;
    this.orchestrator = orchestrator;
  }

  /** `slot` tells places apart that are open at the same time. Its folder is always the same one. */
  static async open(
    slot: number,
    { template, program }: PracticeBase,
    { claudeScript, config, environment }: PlaceOptions = {},
  ): Promise<PracticePlace> {
    const folder = placeFolder(slot);
    await takeFolder(folder);

    try {
      const root = await copyPractice(template, join(folder, 'graph'));
      const failures = join(folder, FAILING_WRITES_FILE);
      const orchestrator = await EvalOrchestrator.start({
        folder: join(folder, 'orchestrator'),
        ...{ graph: PRACTICE_GRAPH, program },
        scripts: {
          logseqBin: practiceLogseq(logseqProgram(), { folder: root.folder, failures }),
          ...(claudeScript === undefined ? {} : { claudeBin: claudeScript }),
        },
        config: { writeGraphs: [PRACTICE_GRAPH], ...config },
        nodeArguments: [NO_MODULE_WARNING, '--import', CLOCK_MODULE],
        environment: { ...environment, [CLOCK_VARIABLE]: new Date(STARTS_AT).toISOString() },
      });
      return new PracticePlace(folder, root, orchestrator);
    } catch (error) {
      await rm(folder, { recursive: true, force: true });
      throw error;
    }
  }

  /** Ends the Orchestrator and starts it again. Its clock goes on from where it was. */
  async restart(signal?: NodeJS.Signals): Promise<void> {
    const now = new Date(STARTS_AT + Date.now() - this.#openedAt);
    await this.orchestrator.restart({ [CLOCK_VARIABLE]: now.toISOString() }, signal);
  }

  async failWrites(failing: FailingWrites): Promise<void> {
    await writeFile(join(this.#folder, FAILING_WRITES_FILE), failureLine(failing));
  }

  /** The user types a new text into a block, in Logseq itself. */
  async type(uuid: string, text: string): Promise<void> {
    await this.root.run(['upsert', 'block', `--graph=${PRACTICE_GRAPH}`, `--uuid=${uuid}`, `--content=${text}`]);
  }

  /** The user puts a tag on a page, in Logseq itself. */
  async tagPage(page: string, tag: string): Promise<void> {
    const tags = `--update-tags=${JSON.stringify([tag])}`;
    await this.root.run(['upsert', 'page', `--graph=${PRACTICE_GRAPH}`, `--page=${page}`, tags]);
  }

  /**
   * The user comments on several notes at once, in Logseq itself. Such a comment stands on the page and not below the
   * notes, and a property of the block around it says which ones they are.
   */
  async comment(page: string, uuids: readonly string[], text: string): Promise<void> {
    const block = ['upsert', 'block', `--graph=${PRACTICE_GRAPH}`];
    const notes = await Promise.all(uuids.map((uuid) => this.root.query(PRACTICE_GRAPH, numberQuery(uuid))));
    const answer = await this.root.run([
      ...[...block, `--target-page=${page}`, '--content=Comments', '--update-tags=[:logseq.class/Comments]'],
      `--update-properties={:logseq.property.comments/blocks [${notes.join(' ')}]}`,
    ]);
    const [area] = readList(readRecord(readRecord(answer).data).result);
    await this.root.run([
      ...[...block, `--target-id=${String(area)}`, '--pos=last-child', `--content=${text}`],
      '--update-tags=[:logseq.class/Comment]',
    ]);
  }

  async close(): Promise<void> {
    try {
      await this.orchestrator.stop();
      await this.root.stopServer(PRACTICE_GRAPH);
    } finally {
      await rm(this.#folder, { recursive: true, force: true });
    }
  }
}
