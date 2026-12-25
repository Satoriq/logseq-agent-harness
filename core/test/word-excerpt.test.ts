import assert from 'node:assert/strict';
import { test } from 'node:test';
import { excerptAround } from '../src/tools/word-excerpt.ts';
import { wordQuery } from '../src/tools/word-search.ts';

const LENGTH = 200;
const FACT = 'The yard lends the tent for a deposit of 50.';
const filler = (sentences: number): string => 'Rules of the house stand on this long sheet. '.repeat(sentences);
const excerpt = (text: string, query: string): string => excerptAround(text, wordQuery(query), LENGTH);

test('the part with the words is shown, with text on both sides and a mark where it was cut', () => {
  const shown = excerpt(`${filler(20)}${FACT} ${filler(20)}`, 'deposit for the tent');
  assert.match(shown, /^….+The yard lends the tent for a deposit of 50\..+…$/u);
  assert.ok(shown.length <= LENGTH + 2, `${shown.length} characters`);
});

test('words at the start or at the end leave no mark there', () => {
  assert.match(excerpt(`${FACT} ${filler(20)}`, 'deposit tent'), /^The yard lends.+[^…]…$/u);
  assert.match(excerpt(`${filler(20)}${FACT}`, 'deposit tent'), /^….+deposit of 50\.$/u);
});

test('a part with more of the words wins over an earlier one with fewer', () => {
  const text = `The deposit is paid. ${filler(15)}${FACT} ${filler(15)}`;
  assert.match(excerpt(text, 'deposit tent'), /lends the tent for a deposit/u);
});

test('a short text stays whole, and one without any of the words begins at its start', () => {
  assert.equal(excerpt(FACT, 'tent'), FACT);
  assert.match(excerpt(filler(20), 'submarine'), /^Rules of the house/u);
});

test('no word, link or id is shown in half', () => {
  const link = '(id:10000000-0000-4000-8000-000000000001)';
  const shown = excerpt(`${`${link} `.repeat(12)}${FACT} ${`${link} `.repeat(12)}`, 'deposit tent');
  assert.equal(shown.replaceAll(link, '').replace(FACT, '').replaceAll('…', '').trim(), '');
});

test('a text without spaces is cut around the words too', () => {
  const text = `${'这是一份很长的说明'.repeat(40)}帐篷押金五十${'这是一份很长的说明'.repeat(40)}`;
  assert.match(excerpt(text, '帐篷押金'), /^….+帐篷押金五十.+…$/u);
});

test('the mark of a hidden link is no word of the note', () => {
  const text = `${filler(20)}Dinner with [hidden] in the evening. ${filler(20)}`;
  assert.match(excerpt(text, 'hidden'), /^Rules of the house/u);
});
