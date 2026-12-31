/**
 * Searches the practice graph once with each search tool of the Orchestrator, with the words that a model would write, and
 * looks if the right note comes back. No model takes part, so this needs none of your Claude plan, and it shows
 * within seconds what a change to a search tool does.
 *
 *   npm run evals:tools                       search by words, by meaning (Qwen3) and in page titles
 *   npm run evals:tools -- --search=gemma     EmbeddingGemma 2 for the search by meaning
 *   npm run evals:tools -- --search=off       without search by meaning, so the test copy of Logseq is not needed
 *   npm run evals:tools -- --label=before     the name for the results, to compare them later
 *   npm run evals:tools -- --save             keep the result as the new baseline
 */
import { parseArgs } from 'node:util';
import { ORCHESTRATOR_VERSION } from '../../core/src/contracts/orchestrator-version.ts';
import { isSearchModel, SEARCH_MODELS } from './eval-search.ts';
import type { SearchModelName } from './eval-search.ts';
import { checkedValue, isLabel } from './option-values.ts';
import { OpenThings, workInPlaces } from './practice/open-things.ts';
import { practiceImports } from './practice/practice-edn.ts';
import { practiceFingerprint, practicePlan, practiceTemplate } from './practice/practice-graph.ts';
import { readPracticeNotes } from './practice/practice-notes.ts';
import type { PracticeNotes } from './practice/practice-notes.ts';
import { openPracticeSearch } from './practice/practice-search.ts';
import { checksVersion, programVersion } from './program-version.ts';
import { writeSheet } from './score-sheet.ts';
import { PracticeTools } from './tools/practice-tools.ts';
import { SEARCHES_AT_ONCE } from './tools/tool-constants.ts';
import { formatMissed, formatRates, formatSizes, placesOf, toToolSheet } from './tools/tool-report.ts';
import type { SearchResult } from './tools/tool-report.ts';
import { readToolSearches, wantedUuids, waysFor } from './tools/tool-searches.ts';
import { WORK_ERROR } from './work/work-constants.ts';

const EVAL_NAME = 'tools';
const NO_SEARCH = 'off';
const ISO_DAY_CHARS = 10;

function readOptions() {
  const { values } = parseArgs({
    options: {
      search: { type: 'string', default: 'qwen' },
      label: { type: 'string', default: 'now' },
      save: { type: 'boolean', default: false },
    },
  });
  const choices = `Use --search=${[...Object.keys(SEARCH_MODELS), NO_SEARCH].join('|')}`;
  return {
    search: values.search === NO_SEARCH ? null : checkedValue(values.search, isSearchModel, choices),
    label: checkedValue(values.label, isLabel, WORK_ERROR.label),
    save: values.save,
  };
}

async function runSearches(notes: PracticeNotes, model: SearchModelName | null): Promise<SearchResult[]> {
  const template = await practiceTemplate(practicePlan(notes.pages));
  const open = new OpenThings();
  const meaning = model && (await openPracticeSearch(template, notes.pages, model));
  if (meaning) open.add(meaning.close);

  try {
    const tools = await PracticeTools.open(template, meaning?.rag ?? null);
    open.add(() => tools.close());
    const planned = (await readToolSearches()).flatMap((search) =>
      waysFor(search, meaning !== null).map((way) => ({ search, way })),
    );
    const results: SearchResult[] = [];
    await workInPlaces([...planned.entries()], { places: SEARCHES_AT_ONCE }, async ([index, { search, way }]) => {
      const { text, sentUuids } = await tools.search(way, search.query);
      results[index] = { search, way, places: placesOf(wantedUuids(search, notes), sentUuids), chars: text.length };
    });
    return results;
  } finally {
    await open.closeAll();
  }
}

const { search, label, save } = readOptions();
const notes = await readPracticeNotes();
const about = {
  ...{ eval: EVAL_NAME, label, date: new Date().toISOString().slice(0, ISO_DAY_CHARS), search: search ?? NO_SEARCH },
  ...{ orchestrator: ORCHESTRATOR_VERSION, program: await programVersion() },
  ...{ 'tasks and checks': await checksVersion(EVAL_NAME), notes: practiceFingerprint(practiceImports(notes.pages)) },
};
const results = await runSearches(notes, search);
const sheet = toToolSheet(results, about);
const sections = [formatMissed(results), formatRates(results), formatSizes(results)];
console.log(`\n${sections.filter((section) => section !== '').join('\n\n')}`);
await writeSheet(`${EVAL_NAME}-${label}`, sheet);
if (save) await writeSheet(`${EVAL_NAME}-${label}`, sheet, true);
