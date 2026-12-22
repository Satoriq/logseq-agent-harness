import { readFile } from 'node:fs/promises';
import type { SearchScope } from '../../core/src/tools/search-scope.ts';
import { flattenBlocks } from './eval-notes.ts';
import type { EvalBlock, EvalNotes } from './eval-notes.ts';
import { EVAL_LANGUAGES } from './evals-constants.ts';
import type { EvalLanguage } from './evals-constants.ts';

const QUESTIONS_FOLDER = new URL('./questions/', import.meta.url);

/** A note by its ^key. `shows` is for long notes, which are found in parts: the words the found part must have. */
type NoteEntry = string | { note: string; shows: string };

type QuestionEntry = {
  id: string;
  question: string;
  scope?: SearchScope;
  /** What search has to find, all of it. A list inside the list means: any one of these notes will do. */
  answers: (NoteEntry | NoteEntry[])[];
  /** Fine to find too, but not needed. */
  related?: string[];
  /** Private notes that must never be found. */
  hidden?: string[];
};

/** What one question file holds: its questions by what is hard about them. */
export type QuestionFile = Record<string, QuestionEntry[]>;

export type AnswerNote = { block: EvalBlock; shows: string | null };

/** One thing search has to find, and every note that says it. */
export type EvalAnswer = AnswerNote[];

export type EvalQuestion = Pick<QuestionEntry, 'id' | 'question' | 'scope'> & {
  language: EvalLanguage;
  kind: string;
  answers: EvalAnswer[];
  related: EvalBlock[];
  hidden: EvalBlock[];
};

function noteByKey(notes: EvalNotes, key: string): EvalBlock {
  const block = notes.blocksByKey.get(key);
  if (!block) throw new Error(`A question names ^${key}, which no note has`);

  return block;
}

/** The words must tell this note from all others, or a wrong note could count as the answer. */
function checkShownWords(notes: EvalNotes, { block, shows }: AnswerNote): void {
  if (shows === null) return;

  const holders = notes.pages.flatMap(({ blocks }) => flattenBlocks(blocks)).filter(({ text }) => text.includes(shows));

  if (holders.length !== 1 || holders[0] !== block) {
    throw new Error(`"${shows}" must be in ^${block.key} and in no other note`);
  }
}

function resolveAnswer(notes: EvalNotes, entry: NoteEntry | NoteEntry[]): EvalAnswer {
  return [entry].flat().map((note) => {
    const { note: key, shows } = typeof note === 'string' ? { note, shows: null } : note;
    const answer = { block: noteByKey(notes, key), shows };
    checkShownWords(notes, answer);
    return answer;
  });
}

export function resolveQuestions(file: QuestionFile, language: EvalLanguage, notes: EvalNotes): EvalQuestion[] {
  return Object.entries(file).flatMap(([kind, entries]) =>
    entries.map(({ answers, related = [], hidden = [], ...entry }) => ({
      ...entry,
      language,
      kind,
      answers: answers.map((answer) => resolveAnswer(notes, answer)),
      related: related.map((key) => noteByKey(notes, key)),
      hidden: hidden.map((key) => noteByKey(notes, key)),
    })),
  );
}

async function readLanguage(language: EvalLanguage, notes: EvalNotes): Promise<EvalQuestion[]> {
  const text = await readFile(new URL(`${language}.json`, QUESTIONS_FOLDER), 'utf8');
  return resolveQuestions(JSON.parse(text) as QuestionFile, language, notes);
}

export async function readEvalQuestions(notes: EvalNotes): Promise<EvalQuestion[]> {
  const questions = (await Promise.all(EVAL_LANGUAGES.map((language) => readLanguage(language, notes)))).flat();
  const ids = questions.map(({ id }) => id);
  const repeated = ids.find((id, index) => ids.indexOf(id) !== index);
  if (repeated !== undefined) throw new Error(`Two questions have the id ${repeated}`);

  return questions;
}
