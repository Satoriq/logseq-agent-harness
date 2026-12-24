import assert from 'node:assert/strict';
import test from 'node:test';
import { readPracticeNotes } from '../evals/practice/practice-notes.ts';
import { formatComparison } from '../evals/sheet-report.ts';
import { PAGE_KIND } from '../evals/tools/tool-constants.ts';
import type { SearchWay } from '../evals/tools/tool-constants.ts';
import { formatMissed, formatRates, formatSizes, placesOf, toToolSheet } from '../evals/tools/tool-report.ts';
import type { SearchResult } from '../evals/tools/tool-report.ts';
import { readToolSearches, wantedUuids, waysFor } from '../evals/tools/tool-searches.ts';

const notes = await readPracticeNotes();
const searches = await readToolSearches();

test('every search is there once and wants notes that exist', () => {
  assert.equal(new Set(searches.map(({ query }) => query)).size, searches.length);
  assert.ok(searches.length > 90, `${searches.length} searches`);
  for (const search of searches) assert.equal(wantedUuids(search, notes).length, search.finds.length);

  const [first] = searches;
  assert.ok(first);
  assert.throws(() => wantedUuids({ ...first, finds: ['no-such-note'] }, notes), /neither the key/u);
});

const plain = (text: string): string => text.toLowerCase();

test('the kinds of search are what their names say', () => {
  const textOf = (name: string): string => plain(notes.blocksByKey.get(name)?.text ?? '');
  const says = (query: string, finds: readonly string[]): boolean =>
    finds.some((name) => textOf(name).includes(plain(query)));

  for (const { kind, query, finds } of searches) {
    if (kind === PAGE_KIND) continue;

    const standsThere = says(query, finds);
    const isExact = kind === 'exact words' || kind === 'name or number';
    assert.equal(standsThere, isExact, `"${query}" is ${standsThere ? '' : 'not '}word for word in a note`);
  }

  // The words are all in one note, only not next to each other.
  for (const { query, finds } of searches.filter(({ kind }) => kind === 'words apart')) {
    const words = plain(query).split(' ');
    assert.ok(
      finds.some((name) => words.every((word) => textOf(name).includes(word))),
      query,
    );
  }
});

test('a search is done in every way that fits it', () => {
  const [note] = searches.filter(({ kind }) => kind === 'meaning');
  const [page] = searches.filter(({ kind }) => kind === PAGE_KIND);
  assert.ok(note && page);
  assert.deepEqual(waysFor(note, true), ['words', 'meaning']);
  assert.deepEqual(waysFor(note, false), ['words']);
  assert.deepEqual(waysFor(page, true), ['pages']);
});

test('the place of a note is counted from 1, in the order of the result', () => {
  assert.deepEqual(placesOf(['B', 'x'], ['a', 'b', 'c']), [2, null]);
});

const resultOf = (query: string, way: SearchWay, places: (number | null)[]): SearchResult => ({
  ...{ search: { kind: 'meaning', query, finds: places.map(String) }, way, places, chars: 100 },
});

test('the report says how often each way finds the note, and what both of them miss', () => {
  const results = [
    resultOf('one', 'words', [null]),
    resultOf('one', 'meaning', [3, null]),
    resultOf('two', 'words', [null]),
    resultOf('two', 'meaning', [null]),
  ];
  assert.match(formatRates(results), /meaning +2 +0 % +50 % +50 %/u);
  assert.match(formatMissed(results), /words, meaning: all of them/u);
  assert.match(formatMissed(results), /meaning, meaning: "two"/u);
  assert.match(formatSizes(results), /meaning +100 +3\.0/u);

  const better = [...results.slice(0, 3), resultOf('two', 'meaning', [1])];
  const comparison = formatComparison(toToolSheet(results, {}), toToolSheet(better, {}));
  assert.match(comparison, /meaning "two" \(0\/1 → 1\/1\)/u);
  assert.match(comparison, /no failure here is luck/u);
});
