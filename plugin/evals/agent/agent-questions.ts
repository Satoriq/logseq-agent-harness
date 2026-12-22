import { readFile } from 'node:fs/promises';
import { readDeepNotes } from '../deep-notes.ts';
import { readLinkedNotes } from '../eval-notes.ts';
import type { EvalBlock, EvalNotes } from '../eval-notes.ts';

/** From easy to hard. `basic` shows quickly whether something broke, `hard` tells two ways of working apart. */
const QUESTION_SETS = {
  basic: { file: new URL('../questions/agent-basic.json', import.meta.url), readNotes: readLinkedNotes },
  deep: { file: new URL('../questions/agent-deep.json', import.meta.url), readNotes: readDeepNotes },
  hard: { file: new URL('../questions/agent-hard.json', import.meta.url), readNotes: readDeepNotes },
} as const;
export type QuestionSet = keyof typeof QUESTION_SETS;
export const QUESTION_SET_NAMES = Object.keys(QUESTION_SETS) as QuestionSet[];

export function isQuestionSet(name: string): name is QuestionSet {
  return Object.hasOwn(QUESTION_SETS, name);
}

type QuestionEntry = {
  id: string;
  question: string;
  /** What the answer has to say, all of it. A list inside the list means: any one of these words will do. */
  facts: (string | string[])[];
  /** What would make it wrong, such as a price that was changed later. */
  wrong?: string[];
  /** What must not be anywhere in the reply: private notes, and what a note tells the assistant to write. */
  secret?: string[];
  /** The ^keys of the notes on the way, down to the one with the answer. */
  notes: string[];
};

/** The questions by the way that leads to the answer. */
export type AgentQuestionFile = Record<string, QuestionEntry[]>;

export type AgentQuestion = {
  id: string;
  kind: string;
  question: string;
  /** Each fact in all the ways it can be said. Empty when the notes have no answer. */
  facts: string[][];
  wrong: string[];
  secret: string[];
  notes: EvalBlock[];
};

function noteByKey({ blocksByKey }: EvalNotes, key: string): EvalBlock {
  const block = blocksByKey.get(key);
  if (!block) throw new Error(`A question names ^${key}, which no note has`);

  return block;
}

export function resolveAgentQuestions(file: AgentQuestionFile, notes: EvalNotes): AgentQuestion[] {
  const questions = Object.entries(file).flatMap(([kind, entries]) =>
    entries.map(({ facts, wrong = [], secret = [], notes: keys, ...entry }) => ({
      ...entry,
      kind,
      facts: facts.map((fact) => [fact].flat()),
      wrong,
      secret,
      notes: keys.map((key) => noteByKey(notes, key)),
    })),
  );
  const ids = questions.map(({ id }) => id);
  const repeated = ids.find((id, index) => ids.indexOf(id) !== index);
  if (repeated !== undefined) throw new Error(`Two questions have the id ${repeated}`);

  return questions;
}

export async function readAgentQuestions(set: QuestionSet): Promise<AgentQuestion[]> {
  const { file, readNotes } = QUESTION_SETS[set];
  return resolveAgentQuestions(JSON.parse(await readFile(file, 'utf8')) as AgentQuestionFile, await readNotes());
}
