process.env.TZ = 'Europe/Kyiv';

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { JobStart, RepeatRule } from '../../core/src/contracts/scheduled-jobs.ts';
import { nextRunTime, nextRunTimes } from '../../core/src/jobs/job-schedule.ts';
import { describeStart, JobSettingsError, parseJobSettings } from '../../core/src/jobs/job-settings.ts';

const at = (year: number, month: number, day: number, hours = 0, minutes = 0): number =>
  new Date(year, month - 1, day, hours, minutes).getTime();
const repeat = (rule: RepeatRule): JobStart => ({ on: 'repeat', repeat: rule });
const shown = (moment: number | null): string | null =>
  moment === null ? null : new Date(moment).toString().slice(0, 21);
/** A Thursday. */
const NOW = at(2026, 12, 24, 9, 30);

test('a weekly job runs on its days, and today only while the time is ahead', () => {
  const weekdays = repeat({ unit: 'weeks', every: 1, days: [1, 2, 3, 4, 5], time: '08:00' });
  const times = nextRunTimes(weekdays, { now: NOW, count: 3 }).map(shown);
  assert.deepEqual(times, ['Fri Dec 25 2026 08:00', 'Mon Dec 28 2026 08:00', 'Tue Dec 29 2026 08:00']);

  const evening = repeat({ unit: 'weeks', every: 1, days: [4], time: '20:15' });
  assert.equal(shown(nextRunTime(evening, NOW, NOW)), 'Thu Dec 24 2026 20:15');
});

test('every second week counts from the week in which the job was made', () => {
  const rule = repeat({ unit: 'weeks', every: 2, days: [1, 5], time: '08:00' });
  const times = nextRunTimes(rule, { now: NOW, count: 4 }).map(shown);
  assert.deepEqual(times, [
    'Fri Dec 25 2026 08:00',
    'Mon Jan 04 2027 08:00',
    'Fri Jan 08 2027 08:00',
    'Mon Jan 18 2027 08:00',
  ]);
});

test('a job keeps its local time when the clocks change', () => {
  const daily = repeat({ unit: 'weeks', every: 1, days: [0, 1, 2, 3, 4, 5, 6], time: '08:00' });
  // On 28 March 2027 the clock goes from 03:00 to 04:00.
  const times = nextRunTimes(daily, { now: at(2027, 3, 27, 9), count: 2 });
  assert.deepEqual(times.map(shown), ['Sun Mar 28 2027 08:00', 'Mon Mar 29 2027 08:00']);
  const [first = 0] = times;
  assert.equal(first - at(2027, 3, 27, 8), 23 * 3_600_000);

  const lost = repeat({ unit: 'weeks', every: 1, days: [0], time: '03:30' });
  assert.equal(shown(nextRunTime(lost, at(2027, 3, 28, 1), NOW)), 'Sun Mar 28 2027 04:30');
});

test('the 31st is the last day of a shorter month', () => {
  const monthly = repeat({ unit: 'months', day: 31, time: '18:00' });
  const times = nextRunTimes(monthly, { now: at(2027, 1, 31, 19), count: 3 }).map(shown);
  assert.deepEqual(times, ['Sun Feb 28 2027 18:00', 'Wed Mar 31 2027 18:00', 'Fri Apr 30 2027 18:00']);
});

test('an hourly job does not catch up, and a note or a past time gives no time', () => {
  const hourly = repeat({ unit: 'hours', every: 2 });
  assert.equal(nextRunTime(hourly, NOW + 7 * 3_600_000, NOW), NOW + 8 * 3_600_000);
  assert.equal(nextRunTime(hourly, NOW, NOW), NOW + 2 * 3_600_000);
  assert.equal(nextRunTime({ on: 'once', at: NOW }, NOW, NOW), null);
  assert.equal(nextRunTime({ on: 'change', rule: { on: 'journal' } }, NOW, NOW), null);
});

const VALID = {
  ...{ name: ' Brief ', instructions: 'Do it', model: { provider: 'claude', model: 'opus' }, effort: 'auto' },
  start: { on: 'repeat', repeat: { unit: 'weeks', every: 1, days: [1, 1, 2], time: '08:00' } },
  ...{ source: { from: 'journal' }, project: null, permission: 'read', web: false, place: 'task' },
  allow: { writes: false, edits: false, deletes: false },
  ...{ runsMissed: true, onlyAfterChanges: false, maxPerDay: 5 },
};

test('settings are read strictly, and nothing that is not known is kept', () => {
  const settings = parseJobSettings({ ...VALID, graph: 'Other', runs: [], known: [1] });
  assert.equal(settings.name, 'Brief');
  assert.deepEqual(settings.start, { on: 'repeat', repeat: { unit: 'weeks', every: 1, days: [1, 2], time: '08:00' } });
  assert.deepEqual(Object.keys(settings).toSorted(), Object.keys(VALID).toSorted());

  const bad: Record<string, unknown>[] = [
    { name: '' },
    { name: 'x'.repeat(81) },
    { instructions: ' ' },
    { permission: 'everything' },
    { allow: undefined },
    { allow: { writes: true, edits: 'yes', deletes: false } },
    { start: { on: 'change', rule: { on: 'journal' }, waitMinutes: 0 } },
    { start: { on: 'change', rule: { on: 'journal' }, waitMinutes: 1_441 } },
    { web: 'yes' },
    { place: 'note' },
    { project: '../..' },
    { source: { from: 'page', title: '' } },
    { maxPerDay: 0 },
    { maxPerDay: 1.5 },
    { start: { on: 'change', rule: { on: 'script', code: 'x' } } },
    { start: { on: 'repeat', repeat: { unit: 'weeks', every: 1, days: [], time: '08:00' } } },
    { start: { on: 'repeat', repeat: { unit: 'weeks', every: 1, days: [7], time: '08:00' } } },
    { start: { on: 'repeat', repeat: { unit: 'months', day: 1, time: '24:00' } } },
    { start: { on: 'repeat', repeat: { unit: 'hours', every: 0 } } },
  ];
  for (const patch of bad) {
    assert.throws(() => parseJobSettings({ ...VALID, ...patch }), JobSettingsError, JSON.stringify(patch));
  }
});

test('a start is said in plain words', () => {
  const say = (start: JobStart): string => describeStart(start, () => 'tomorrow');
  assert.equal(
    say(repeat({ unit: 'weeks', every: 1, days: [1, 2, 3, 4, 5], time: '08:00' })),
    'Every weekday at 08:00.',
  );
  assert.equal(
    say(repeat({ unit: 'weeks', every: 2, days: [0, 1], time: '08:00' })),
    'Every 2 weeks: Monday, Sunday at 08:00.',
  );
  assert.equal(say(repeat({ unit: 'hours', every: 1 })), 'Every hour.');
  assert.equal(say({ on: 'once', at: NOW }), 'Once, tomorrow.');
  assert.equal(say({ on: 'change', rule: { on: 'tag', tag: 'Review' } }), 'When a note gets the tag #Review.');
  assert.equal(
    say({ on: 'change', rule: { on: 'tag', tag: 'Review' }, waitMinutes: 1 }),
    'When a note gets the tag #Review. It starts 1 minute later.',
  );
  assert.equal(
    say({ on: 'change', rule: { on: 'page', page: 'Trips' }, waitMinutes: 10 }),
    'When something changes on the page “Trips”. It starts 10 minutes after your last change.',
  );
});
