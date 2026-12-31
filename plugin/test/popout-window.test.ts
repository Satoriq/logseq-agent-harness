import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  fitPopoutBounds,
  formatPopoutBounds,
  parsePopoutBounds,
  popoutFeatures,
  screenWorkArea,
  windowBounds,
} from '../src/app/popout-mount/popout-bounds.ts';
import { restoreLayout } from '../src/panel/panel-shell/saved-layout.ts';
import { CarriedDrafts, collectDrafts } from '../src/panel/panel-shell/carried-drafts.ts';
import type { Draft } from '../src/chat/chat-view/composer.ts';

const SCREEN = { availLeft: 0, availTop: 25, availWidth: 1_440, availHeight: 875 };

test('the features string asks for the place, the size, the smallest size and always on top', () => {
  assert.equal(
    popoutFeatures({ x: 100.4, y: 50, width: 440, height: 640.6 }),
    'left=100,top=50,width=440,height=641,minWidth=320,minHeight=320,alwaysOnTop=yes',
  );
});

test('the features string has no spaces, which window.open treats as separators', () => {
  assert.doesNotMatch(popoutFeatures({ x: 0, y: 0, width: 400, height: 500 }), /\s/u);
});

test('a first pop-out opens at the right edge of the screen, vertically centred', () => {
  const area = screenWorkArea(SCREEN);
  assert.deepEqual(area, { x: 0, y: 25, width: 1_440, height: 875 });
  assert.deepEqual(fitPopoutBounds(area), { x: 986, y: 143, width: 440, height: 640 });
});

test("screens without Chromium's availLeft and availTop start at zero", () => {
  assert.deepEqual(screenWorkArea({ availWidth: 800, availHeight: 600 }), { x: 0, y: 0, width: 800, height: 600 });
});

test('saved bounds come back where they were when they fit the screen', () => {
  const saved = { x: 200, y: 100, width: 500, height: 700 };
  assert.deepEqual(fitPopoutBounds(screenWorkArea(SCREEN), saved), saved);
});

test('saved bounds off the screen or too small are pulled back onto it', () => {
  const area = screenWorkArea(SCREEN);
  assert.deepEqual(fitPopoutBounds(area, { x: -3_000, y: 5_000, width: 100, height: 100 }), {
    x: 0,
    y: 580,
    width: 320,
    height: 320,
  });
  assert.deepEqual(fitPopoutBounds(area, { x: 0, y: 0, width: 4_000, height: 4_000 }), {
    x: 0,
    y: 25,
    width: 1_440,
    height: 875,
  });
});

test('saved bounds round-trip through the setting, and anything else is ignored', () => {
  const bounds = { x: 1, y: 2, width: 330, height: 340 };
  assert.deepEqual(parsePopoutBounds(formatPopoutBounds(bounds)), bounds);
  assert.equal(parsePopoutBounds(undefined), undefined);
  assert.equal(parsePopoutBounds('not json'), undefined);
  assert.equal(parsePopoutBounds('{"x":1,"y":2,"width":"wide","height":3}'), undefined);
  assert.equal(parsePopoutBounds('[1,2,3,4]'), undefined);
});

test('window bounds are the outer place and size the features string takes', () => {
  assert.deepEqual(windowBounds({ screenX: 10, screenY: 20, outerWidth: 440, outerHeight: 640 }), {
    x: 10,
    y: 20,
    width: 440,
    height: 640,
  });
});

const DRAFT: Draft = { text: 'half a question', attachments: [] };

test('only tabs with something typed or attached hand over a draft', () => {
  const views = new Map([
    ['tab-a', { draft: DRAFT }],
    ['tab-b', { draft: null }],
  ]);
  assert.deepEqual([...collectDrafts(views)], [['tab-a', DRAFT]]);
});

test('a carried draft goes into its own tab once', () => {
  const restored: Draft[] = [];
  const view = { restoreDraft: (draft: Draft) => restored.push(draft) };
  const drafts = new CarriedDrafts(new Map([['tab-a', DRAFT]]));
  drafts.restoreInto('tab-b', view);
  drafts.restoreInto('tab-a', view);
  drafts.restoreInto('tab-a', view);
  assert.deepEqual(restored, [DRAFT]);
});

test('a draft keeps its first unsaved tab across a window rebuild and survives a newer layout', () => {
  const tab = { id: 'first', chatId: null };
  const drafts = collectDrafts(new Map([[tab.id, { tab, draft: DRAFT }]]));
  const engines = { adoptTab: () => undefined, preferredEngine: () => 'orchestrator' as const };
  const first = restoreLayout(undefined, engines, drafts);
  assert.equal(first.kind, 'group');
  assert.deepEqual(first, { kind: 'group', id: first.id, tabs: [tab], active: tab.id });
  const other = { id: 'another', chatId: null };
  const shared = { kind: 'group', id: 'group', tabs: [other], active: other.id };
  const restored = restoreLayout(JSON.stringify(shared), engines, drafts);
  assert.deepEqual(restored, { ...shared, tabs: [other, tab] });
  assert.deepEqual(restoreLayout(JSON.stringify(restored), engines, drafts), restored);
  assert.equal(JSON.stringify(restored).includes(DRAFT.text), false);
});
