import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { JobList, JobRun, ScheduledJob } from '../../core/src/contracts/scheduled-jobs.ts';
import type { TaskJobList } from '../../core/src/contracts/task-jobs.ts';
import { JobNotes } from '../src/app/job-notes.ts';
import { draftOf, fitEffort, fitPlace, newDraft, settingsOf } from '../src/chat/jobs-dialog/job-draft.ts';
import { JOB_TEMPLATES } from '../src/chat/jobs-dialog/job-templates-constants.ts';
import { startMessage } from '../src/chat/jobs-dialog/start-section.ts';
import { momentText } from '../src/chat/jobs-dialog/time-text.ts';
import { jobNews } from '../src/panel/panel-shell/jobs-button.ts';

const NOW = new Date(2026, 11, 24, 12, 0).getTime();
const NOTE = '00000000-0000-4000-8000-00000000000A';
const OTHER = '00000000-0000-4000-8000-00000000000b';
const model = { provider: 'claude', model: 'opus' };
const NO_TASKS: TaskJobList = { tag: 'job', tasks: [] };
const settle = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('every idea is a job that can be saved once a model is chosen', () => {
  for (const { label, draft } of JOB_TEMPLATES) {
    const settings = settingsOf({ ...newDraft(NOW), ...draft, model });
    assert.equal(settings.name, draft.name, label);
    assert.equal(startMessage({ ...newDraft(NOW), ...draft }, NOW).tone, 'good', label);
    assert.equal(settings.web, false, 'web search is only ever turned on by the user');
  }
});

test('a saved job comes back into the form as it was, whatever starts it', () => {
  const base = {
    ...newDraft(NOW),
    name: 'Job',
    instructions: 'Do it.',
    model,
    sourceFrom: 'page',
    sourcePage: 'Garden',
  };
  const starts = [
    { startOn: 'once', date: '2026-12-31', time: '23:15' },
    { startOn: 'repeat', unit: 'hours', hours: 5 },
    { startOn: 'repeat', unit: 'weeks', weeks: 2, days: [1, 0], time: '06:45' },
    { startOn: 'repeat', unit: 'months', monthDay: 31, time: '10:00' },
    { startOn: 'change', rule: { on: 'status', status: 'Done', tag: 'Client' } },
  ] as const;

  for (const start of starts) {
    const settings = settingsOf({ ...base, ...start } as never);
    const job: ScheduledJob = { ...settings, id: NOTE, createdAt: 0, state: 'on', nextRunAt: null, runs: [] };
    assert.deepEqual(settingsOf(draftOf(job, NOW)), settings);
  }
});

test('what does not fit any more is corrected, not kept silently', () => {
  assert.deepEqual(fitPlace({ startOn: 'repeat', place: 'note' }), { place: 'task' });
  assert.deepEqual(fitPlace({ startOn: 'change', place: 'note' }), { place: 'note' });
  assert.equal(fitEffort('max', { id: 'm', label: 'M', efforts: ['auto', 'low'] }), 'auto');
  assert.equal(fitEffort('low', { id: 'm', label: 'M', efforts: ['auto', 'low'] }), 'low');
});

test('an incomplete or past start is a problem before saving', () => {
  const draft = newDraft(NOW);
  assert.equal(startMessage({ ...draft, time: '' }, NOW).tone, 'bad');
  assert.equal(startMessage({ ...draft, days: [] }, NOW).tone, 'bad');
  assert.equal(startMessage({ ...draft, startOn: 'once', date: '2020-01-01' }, NOW).tone, 'bad');
  assert.equal(startMessage({ ...draft, startOn: 'change' }, NOW).tone, 'bad', 'no tag yet');
  assert.match(startMessage(draft, NOW).text, /^Every weekday at 08:00\. Next: tomorrow at 08:00, then /);
});

test('moments are said as a person says them', () => {
  assert.equal(momentText(new Date(2026, 11, 24, 8, 5).getTime(), NOW), 'today at 08:05');
  assert.equal(momentText(new Date(2026, 11, 25, 8, 0).getTime(), NOW), 'tomorrow at 08:00');
  assert.equal(momentText(new Date(2026, 11, 23, 23, 59).getTime(), NOW), 'yesterday at 23:59');
  assert.match(momentText(new Date(2027, 0, 4, 8, 0).getTime(), NOW), /^4 Jan 2027 at 08:00$/);
});

test('the suitcase counts new results and everything that waits, not runs with nothing to say', () => {
  const run = (state: JobRun['state'], endedAt?: number): JobRun => ({
    id: 'r',
    startedAt: 1,
    state,
    ...(endedAt ? { endedAt } : {}),
  });
  const jobs = [
    { runs: [run('waiting'), run('done', 50)] },
    { runs: [run('done', 5), run('failed', 60), run('nothing', 70), run('skipped', 80), run('working')] },
  ] as ScheduledJob[];
  assert.deepEqual(jobNews(jobs, 10), { waiting: 1, results: 2 });
  assert.deepEqual(jobNews(jobs, 100), { waiting: 1, results: 0 });
});

test('changed notes are reported only while a job needs them, after the privacy lists', async () => {
  const events: string[] = [];
  let watchesNotes = false;
  let editing: string | null = null;
  const notes = new JobNotes({
    jobs: () => ({
      list: async (): Promise<JobList> => ({ jobs: [], watchesNotes }),
      tasks: async () => NO_TASKS,
      notesChanged: async (uuids) => void events.push(uuids.join(',')),
    }),
    taggedIds: async () => new Set<string>(),
    syncPrivacy: async () => void events.push('privacy'),
    editingBlock: async () => editing,
    quietMs: 5,
  });
  await notes.refresh();
  notes.noteChanged([NOTE]);
  await settle(20);
  assert.deepEqual(events, [], 'no job watches notes');

  watchesNotes = true;
  await notes.refresh();
  editing = OTHER;
  notes.noteChanged([NOTE, OTHER, NOTE]);
  await settle(20);
  assert.deepEqual(events, ['privacy', NOTE.toLowerCase()], 'the block being typed in waits');

  await notes.graphChanged();
  editing = null;
  await settle(20);
  assert.deepEqual(events.slice(2), ['privacy'], 'a note of the graph before is forgotten');
  notes.stop();
});

test('privacy lists that cannot be sent keep the notes here', async () => {
  const sent: unknown[] = [];
  const notes = new JobNotes({
    jobs: () => ({
      list: async () => ({ jobs: [], watchesNotes: true }),
      tasks: async () => NO_TASKS,
      notesChanged: async (uuids) => void sent.push(uuids),
    }),
    taggedIds: async () => new Set<string>(),
    syncPrivacy: async () => {
      throw new Error('offline');
    },
    editingBlock: async () => null,
    quietMs: 1,
  });
  await notes.refresh();
  notes.noteChanged([NOTE]);
  await settle(15);
  assert.deepEqual(sent, []);
  notes.stop();
});

test('a task with #job is reported while no other job needs notes, and nothing else is', async () => {
  const reports: string[][][] = [];
  let tagged = new Set<string>();
  let known: string[] = [];
  let isOld = false;
  const notes = new JobNotes({
    jobs: () => ({
      list: async () => ({ jobs: [], watchesNotes: false }),
      tasks: async () => {
        if (isOld) throw new Error('Not found');
        return { tag: 'job', tasks: known.map((id) => ({ id, title: '', status: '', isQueued: false, runs: [] })) };
      },
      notesChanged: async (uuids, taskUuids) => void reports.push([[...uuids], [...taskUuids]]),
    }),
    taggedIds: async () => tagged,
    syncPrivacy: async () => undefined,
    editingBlock: async () => null,
    quietMs: 1,
  });
  await notes.refresh();
  notes.noteChanged([NOTE, OTHER]);
  await settle(15);
  assert.deepEqual(reports, [], 'an ordinary edit stays here');

  tagged = new Set([OTHER.toLowerCase()]);
  notes.noteChanged([NOTE, OTHER]);
  await settle(15);
  assert.deepEqual(reports.splice(0), [[[], [OTHER.toLowerCase()]]]);

  // It lost the tag, which the Bridge has to know.
  [known, tagged] = [[OTHER.toLowerCase()], new Set()];
  await notes.refresh();
  notes.noteChanged([OTHER]);
  await settle(15);
  assert.deepEqual(reports.splice(0), [[[], [OTHER.toLowerCase()]]]);

  isOld = true;
  await notes.refresh();
  notes.noteChanged([OTHER]);
  await settle(15);
  assert.deepEqual(reports, [], 'an older Bridge does not know them');
  notes.stop();
});
