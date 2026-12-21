import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changedProperties, omitUndefined } from '../src/shared/objects.ts';

test('omitUndefined removes only undefined own values', () => {
  const source = { omitted: undefined, zero: 0, disabled: false, empty: '', nothing: null };

  assert.deepEqual(omitUndefined(source), { zero: 0, disabled: false, empty: '', nothing: null });
  assert.equal('omitted' in source, true);
});

test('changedProperties keeps only the values that differ', () => {
  const previous = { panelSize: 400, memoryWords: 1000, floatingPanel: { x: 1, y: 2 } };
  const updated = { panelSize: 420, memoryWords: 1000, floatingPanel: { x: 1, y: 2 } };

  assert.deepEqual(changedProperties(updated, previous), { panelSize: 420 });
  assert.deepEqual(changedProperties(updated, undefined), updated);
});
