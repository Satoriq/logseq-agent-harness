import assert from 'node:assert/strict';
import { test } from 'node:test';
import { staysDismissed } from '../src/panel/panel-shell/usage-warning.ts';
import { usageText } from '../src/shared/usage-summary/index.ts';

const now = new Date(2026, 10, 5, 1, 0);
const at = (d: Date): number => d.getTime() / 1000;

test('a warning says how much is used and when it resets', () => {
  const text = usageText(
    { status: 'allowed_warning', window: 'five_hour', used: 0.934, resetsAt: at(new Date(2026, 10, 5, 3, 30)) },
    now,
  );
  assert.match(String(text), /^93% of your 5-hour Claude limit used · resets 3:30/);
});

test('a reset on another day names the day', () => {
  const text = usageText(
    { status: 'allowed_warning', window: 'seven_day', used: 0.8, resetsAt: at(new Date(2026, 10, 8, 9, 0)) },
    now,
  );
  assert.match(String(text), /weekly Claude limit used · resets Sun 9:00/);
});

test('reaching the limit says so', () => {
  assert.match(
    String(usageText({ status: 'rejected', window: 'five_hour' }, now)),
    /^You've reached your 5-hour Claude limit/,
  );
});

test('with nothing to report it stays quiet, and no raw status ever shows', () => {
  assert.equal(usageText({ status: 'allowed' }, now), null);
  assert.doesNotMatch(String(usageText({ status: 'allowed_warning' }, now)), /allowed_warning/);
});

test('dismissal lasts five percentage points or until crossing 95%, within one limit period', () => {
  const usage = (used: number) => ({ status: 'allowed_warning', window: 'seven_day', used, resetsAt: 123 });
  assert.ok(staysDismissed(usage(0.86), usage(0.90)));
  assert.ok(!staysDismissed(usage(0.86), usage(0.91)));
  assert.ok(!staysDismissed(usage(0.93), usage(0.95)));
  assert.ok(staysDismissed(usage(0.95), usage(0.99)));
  assert.ok(!staysDismissed(usage(0.95), { ...usage(0.95), resetsAt: 456 }));
  assert.ok(!staysDismissed(usage(0.95), { ...usage(0.95), status: 'rejected' }));
});
