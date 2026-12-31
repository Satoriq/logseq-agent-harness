import { readFile } from 'node:fs/promises';
import { readEvalNotes, readNoteFiles } from '../eval-notes.ts';
import { readEvalQuestions } from '../eval-questions.ts';
import { EVAL_LANGUAGES } from '../evals-constants.ts';
import { BACKGROUND_WRITTEN } from '../practice/practice-constants.ts';
import { collectPractice, flattenPractice, parsePractice } from '../practice/practice-notes.ts';

export type Probe = { id: string; group: string; query: string; answers: string[][] };

type Contrast = [key: string, answer: string, distractor: string, keywords: string, question: string];

const MIN_NOTES = 3;
const MIN_LETTERS = 4;
const WORDS = /[\p{L}\p{N}]+/gu;
const LETTERS = /^[a-zа-яіїєґ]+$/u;

function bestPair(uuid: string, words: string[], terms: Map<string, Set<string>>): string {
  let best = 0;
  let query = '';

  for (const [index, first] of words.entries()) {
    const left = terms.get(first);
    if (!left || left.size < MIN_NOTES) continue;

    for (const second of words.slice(index + 1)) {
      const right = terms.get(second);
      if (!right || right.size < MIN_NOTES || left.size * right.size <= best) continue;
      if ([...left].some((id) => id !== uuid && right.has(id))) continue;

      best = left.size * right.size;
      query = `${second} ${first}`;
    }
  }

  return query;
}

// Independent of the production tokenizer. Each term occurs in several notes, but only one
// block contains both. Pick the most competitive pair per note and reverse its order.
function collisions(notes: Map<string, string>): Probe[] {
  const terms = new Map<string, Set<string>>();
  const byNote = new Map<string, string[]>();

  for (const [uuid, text] of notes) {
    const words = [...new Set(text.toLowerCase().match(WORDS))].filter(
      (word) => word.length >= MIN_LETTERS && LETTERS.test(word) && !STOP.has(word),
    );
    byNote.set(uuid, words);

    for (const word of words) {
      const ids = terms.get(word) ?? new Set<string>();
      ids.add(uuid);
      terms.set(word, ids);
    }
  }

  const probes: Probe[] = [];

  for (const [uuid, words] of byNote) {
    const query = bestPair(uuid, words, terms);
    if (query) probes.push({ id: `pair-${uuid}`, group: 'generated pairs', query, answers: [[uuid]] });
  }

  return probes;
}

const STOP = new Set(
  'with from this that them they were have will then than when what there their these into only about some after before more also over every should could would first other which very been does just your because both where here still again until between через якщо коли тільки треба після дуже перед щоб'.split(
    ' ',
  ),
);

export async function demoCases() {
  const data = JSON.parse(await readFile(new URL('./contrasts.json', import.meta.url), 'utf8')) as Record<
    string,
    Contrast[]
  >;
  const rows = Object.entries(data).flatMap(([group, entries]) => entries.map((entry) => ({ group, entry })));
  // Alternate insertion order so a tie broken by newest ID helps neither side systematically.
  const blocks = rows.flatMap(({ entry: [key, answer, decoy] }, i) => {
    const pair = [`- ${answer} ^demo-${key}`, `- ${decoy}`];
    return i % 2 ? pair.reverse() : pair;
  });
  const files = (await Promise.all(EVAL_LANGUAGES.map(readNoteFiles))).flat();
  files.push(['# Demo ranking trials', ...blocks].join('\n'));
  const notes = collectPractice(
    files.flatMap((text) => parsePractice(text, BACKGROUND_WRITTEN)),
    [],
  );
  const questions = await readEvalQuestions(await readEvalNotes());
  const probes: Probe[] = questions
    .filter((q) => !q.scope && !q.hidden.length && q.answers.length)
    .map((q) => ({
      id: q.id,
      group: q.kind,
      query: q.question,
      answers: q.answers.map((options) => options.map(({ block }) => block.uuid)),
    }));

  for (const {
    group,
    entry: [key, , , keywords, question],
  } of rows) {
    const block = notes.blocksByKey.get(`demo-${key}`);
    if (!block) throw new Error(key);

    for (const [i, query] of [keywords, question].entries()) {
      probes.push({ id: `contrast-${key}-${i}`, group, query, answers: [[block.uuid]] });
    }
  }

  const visible = notes.pages.filter((page) => !page.tags.includes('private'));
  const corpus = new Map(
    visible.flatMap((page) => flattenPractice(page.blocks).map((block) => [block.uuid, block.text] as const)),
  );
  probes.push(...collisions(corpus));
  if (new Set(probes.map((p) => p.id)).size !== probes.length) throw new Error('Duplicate Demo probe');

  for (const p of probes) {
    if (p.answers.flat().some((id) => !corpus.has(id))) throw new Error(`Missing answer for ${p.id}`);
  }

  return { probes, pages: notes.pages };
}
