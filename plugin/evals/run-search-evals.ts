/**
 * Asks every question in questions/ with the plugin's own search code, on the example notes in the open
 * graph, and reports what was found.
 *
 *   npm run evals                             Qwen3, notes added to a question automatically
 *   npm run evals -- --model=gemma            EmbeddingGemma 2
 *   npm run evals -- --search=requested       a model's own search_knowledge call
 *   npm run evals -- --only=meaning           one kind of question, or one question id
 *   npm run evals -- --language=english       one language: english, ukrainian or chinese
 *   npm run evals -- --pieces=0               another piece size for long notes, or 0 for none
 *   npm run evals -- --save                   keep the result as the new baseline
 */
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { scopedQuestion } from '../../core/src/tools/search-scope.ts';
import {
  DEFAULT_NOTE_PIECE_SIZE,
  NOTE_PIECE_SIZES,
} from '../src/settings/plugin-settings-schema/note-piece-settings-constants.ts';
import type { NotePieceSize } from '../src/settings/plugin-settings-schema/note-piece-settings-constants.ts';
import { readEvalNotes } from './eval-notes.ts';
import type { EvalPage } from './eval-notes.ts';
import { readEvalQuestions } from './eval-questions.ts';
import type { EvalQuestion } from './eval-questions.ts';
import { buildSearch, isSearchModel, LOCALITY, openSearchParts, SEARCH_MODELS } from './eval-search.ts';
import type { EvalSearch, SearchModelName, SearchParts } from './eval-search.ts';
import { EVAL_LANGUAGES, MAIN_LANGUAGE, QUESTIONS_AT_ONCE } from './evals-constants.ts';
import { LogseqApp } from './logseq-app.ts';
import { formatChanges, formatProblems, formatTables, toBaseline } from './search-report.ts';
import type { Baseline, QuestionReport } from './search-report.ts';
import { scoreQuestion } from './search-scores.ts';

const PURPOSES = ['automatic', 'requested'] as const;

type Purpose = (typeof PURPOSES)[number];
type EvalRun = { model: SearchModelName; purpose: Purpose; pieceSize: NotePieceSize };
type EvalSelection = { only: string | undefined; language: string | undefined };
type LanguageSet = { pages: EvalPage[]; questions: EvalQuestion[] };

async function askQuestion({ rag, hits }: EvalSearch, item: EvalQuestion, run: EvalRun): Promise<QuestionReport> {
  const question = scopedQuestion(item.question, item.scope);
  const notes = await rag.search(question, { locality: LOCALITY, purpose: run.purpose });
  const score = scoreQuestion(item, notes);
  const minScore = SEARCH_MODELS[run.model].profile.minScore[run.purpose];
  return { score, question, notes, reasons: score.missing.map((answer) => hits.explain(answer, minScore)) };
}

function isSelected({ id, kind, language }: EvalQuestion, selection: EvalSelection): boolean {
  const { only = id, language: wanted = language } = selection;
  return (only === id || only === kind) && wanted === language;
}

async function runLanguage(parts: SearchParts, run: EvalRun, set: LanguageSet): Promise<QuestionReport[]> {
  if (set.questions.length === 0) return [];

  const search = await buildSearch({ ...parts, pieceSize: run.pieceSize }, set.pages);
  const { questions } = set;
  const reports: QuestionReport[] = [];
  const waiting = [...questions.entries()];

  const askWaiting = async (): Promise<void> => {
    for (let entry = waiting.shift(); entry; entry = waiting.shift()) {
      const [index, question] = entry;
      reports[index] = await search.hits.during(() => askQuestion(search, question, run));
    }
  };

  await Promise.all(Array.from({ length: QUESTIONS_AT_ONCE }, askWaiting));
  return reports;
}

async function readSets(selection: EvalSelection): Promise<LanguageSet[]> {
  const notes = await readEvalNotes();
  const questions = (await readEvalQuestions(notes)).filter((question) => isSelected(question, selection));
  return EVAL_LANGUAGES.map((name) => ({
    pages: notes.pages.filter(({ language }) => language === name || language === MAIN_LANGUAGE),
    questions: questions.filter(({ language }) => language === name),
  }));
}

async function runQuestions(app: LogseqApp, run: EvalRun, selection: EvalSelection): Promise<QuestionReport[]> {
  const sets = await readSets(selection);
  const parts = await openSearchParts(app, run.model);

  try {
    const reports: QuestionReport[] = [];

    for (const set of sets) {
      reports.push(...(await runLanguage(parts, run, set)));
    }

    console.log(`${parts.vectors.made} texts were new and had to be embedded.\n`);
    return reports;
  } finally {
    await parts.vectors.close();
  }
}

function readOptions() {
  const { values } = parseArgs({
    options: {
      model: { type: 'string', default: 'qwen' },
      search: { type: 'string', default: 'automatic' },
      pieces: { type: 'string', default: String(DEFAULT_NOTE_PIECE_SIZE) },
      only: { type: 'string' },
      language: { type: 'string' },
      save: { type: 'boolean', default: false },
    },
  });
  const purpose = PURPOSES.find((name) => name === values.search);
  const pieceSize = NOTE_PIECE_SIZES.find((size) => String(size) === values.pieces);

  if (!isSearchModel(values.model) || !purpose) {
    throw new Error(`Use --model=${Object.keys(SEARCH_MODELS).join('|')} and --search=${PURPOSES.join('|')}`);
  }

  if (pieceSize === undefined) throw new Error(`Use --pieces=${NOTE_PIECE_SIZES.join('|')}`);

  if (values.language !== undefined && !EVAL_LANGUAGES.some((name) => name === values.language)) {
    throw new Error(`Use --language=${EVAL_LANGUAGES.join('|')}`);
  }

  if (values.save && (values.language !== undefined || values.only !== undefined)) {
    throw new Error('A baseline needs every question: leave out --only and --language.');
  }

  return {
    run: { model: values.model, purpose, pieceSize },
    selection: { only: values.only, language: values.language },
    save: values.save,
  };
}

const { run, selection, save } = readOptions();
const baselineFile = new URL(`./baselines/${run.model}-${run.purpose}.json`, import.meta.url);
const app = await LogseqApp.connect();

try {
  const reports = await runQuestions(app, run, selection);
  const scores = reports.map(({ score }) => score);
  const baseline = await readFile(baselineFile, 'utf8').then(
    (text) => JSON.parse(text) as Baseline,
    () => null,
  );
  console.log(`${formatProblems(reports)}\n\n${formatTables(scores)}\n`);
  if (baseline) console.log(formatChanges(scores, baseline));
  if (save) await writeFile(baselineFile, `${JSON.stringify(toBaseline(scores), null, 2)}\n`);
  if (scores.some(({ leaked }) => leaked.length > 0)) process.exitCode = 1;
} finally {
  app.close();
}
