import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ToolDef } from '../../core/src/contracts/tool.ts';
import { KRAKEN_SEARCH, NORMAL_SEARCH } from '../../core/src/contracts/search-settings.ts';
import { KRAKEN_ALL_LEVELS } from '../../core/src/contracts/work-limits.ts';
import { searchAdvice } from '../src/providers/search-advice.ts';
import { ToolRunner } from '../src/tools/tool-runner/index.ts';

test('the model hears about its links, and else only about settings that differ from every other chat', () => {
  assert.equal(searchAdvice(undefined, true), '');
  assert.equal(searchAdvice({ ...NORMAL_SEARCH, levelsUp: 0, levelsDown: 0 }, true), '');
  const normal = searchAdvice(NORMAL_SEARCH, true);
  assert.match(
    normal,
    /Up: follow backlinks at least 1 level from .* Down: follow outgoing links at least 1 level from/u,
  );
  assert.doesNotMatch(normal, /Passes|Wordings|Fewest searches|Web/u);

  const advice = searchAdvice(
    {
      ...KRAKEN_SEARCH,
      ...{ searches: 4, webSearches: 6, webPages: 8 },
      agent: false,
      passes: 3,
      rephrasings: 0,
      levelsUp: KRAKEN_ALL_LEVELS,
      levelsDown: 0,
    },
    true,
  );
  assert.match(advice, /Passes: up to 3/u);
  assert.match(advice, /one wording only/u);
  assert.match(advice, /Fewest searches.*: 4 with search_knowledge\. Make more/u);
  assert.match(advice, /Up: follow backlinks with no level limit/u);
  assert.match(advice, /Down: outgoing links are yours to follow or leave/u);
  assert.match(advice, /at least 6 web searches and 8 opened pages/u);
  assert.doesNotMatch(searchAdvice(KRAKEN_SEARCH, false), /Web/u, 'the globe is off');
});

test('the search agent gets its own sizes when the user set them, and the chat keeps its own', async () => {
  const seen: (number | undefined)[] = [];
  const tool: ToolDef = {
    ...{ name: 'get_page', description: '', inputSchema: {}, kind: 'read', label: () => 'reading' },
    run: async (_args, { searchLimits }) => {
      seen.push(searchLimits?.notes);
      return { text: '', sentUuids: [], hiddenCount: 0 };
    },
  };
  const { notes: _notes, ...sizes } = NORMAL_SEARCH;
  const runner = new ToolRunner({
    tools: [tool],
    audit: { record: async () => {} },
    events: () => ({ append: () => {} }),
    readLimits: () => ({ searchLimits: { ...sizes, notes: 9 }, agentSearchLimits: { ...sizes, notes: 3 } }),
  });
  const caller = { locality: 'cloud', chatId: 'chat', turnId: 'turn' } as const;
  await runner.call('get_page', {}, { ...caller, mode: 'kraken' });
  await runner.call('get_page', {}, caller);
  assert.deepEqual(seen, [3, 9]);
});
