import type { JobList, JobSettings, ScheduledJob } from '../../../core/src/contracts/scheduled-jobs.ts';
import type { TaskJob, TaskJobList, TaskJobRules } from '../../../core/src/contracts/task-jobs.ts';
import { nextRunTime } from '../../../core/src/jobs/job-schedule.ts';
import type { JobsPort } from '../../src/chat/jobs-dialog/types.ts';

const id = (value: number) => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const common = {
  ...{ model: { provider: 'claude', model: 'opus' }, source: { from: 'nothing' }, project: null },
  effort: 'auto',
  allow: { writes: false, edits: false, deletes: false },
  ...{ web: false, runsMissed: true, onlyAfterChanges: false, maxPerDay: 10, createdAt: 0 },
} as const satisfies Partial<ScheduledJob>;

/** Long enough to push the link beside it. */
const LONG_NOTE = 'Claude (Pro, claude CLI) did not finish this. The chat of this run shows how far it came.';
const SLOW_MS = 3000;

/** Jobs in every state the list can show. Times are years away, so a picture of them doesn't change by the day. */
function exampleJobs(now: number): ScheduledJob[] {
  const run = { startedAt: now, endedAt: now } as const;
  return [
    {
      ...common,
      ...{ id: id(901), task: id(911), name: 'Morning brief', instructions: 'Write a brief.', state: 'on' },
      start: { on: 'repeat', repeat: { unit: 'weeks', every: 1, days: [1, 2, 3, 4, 5], time: '08:00' } },
      ...{ permission: 'read', place: 'journal', nextRunAt: new Date(2030, 0, 7, 8).getTime() },
      runs: [
        { ...run, id: 'r1', state: 'done', chatId: 'chat-1', block: id(921) },
        { ...run, id: 'r2', state: 'skipped', note: 'Logseq was closed at that time.' },
      ],
    },
    {
      ...common,
      ...{ id: id(902), task: id(912), name: 'Plan started tasks', instructions: 'Plan it.', state: 'on' },
      start: { on: 'change', rule: { on: 'status', status: 'Doing' } },
      ...{ permission: 'change', place: 'chat', nextRunAt: null },
      runs: [{ id: 'r3', startedAt: now, state: 'waiting', chatId: 'chat-2' }],
    },
    {
      ...common,
      ...{ id: id(903), name: 'Weekly review', instructions: 'Review.', state: 'paused' },
      note: 'It failed 3 times in a row.',
      start: { on: 'repeat', repeat: { unit: 'weeks', every: 2, days: [5], time: '16:00' } },
      ...{ permission: 'read', place: 'task', nextRunAt: null },
      runs: [{ ...run, id: 'r4', state: 'failed', chatId: 'chat-4', note: LONG_NOTE }],
    },
  ];
}

/** The user's own tasks with the tag #job: one that needs an answer, one that waits its turn, and a new one. */
function exampleTasks(now: number): TaskJob[] {
  const run = { startedAt: now, endedAt: now } as const;
  return [
    {
      ...{ id: id(931), title: 'Plan the trip to Lviv', status: 'In Review', isQueued: false },
      runs: [
        {
          ...run,
          id: 't1',
          state: 'done',
          changes: 3,
          note: '1 subtask is still open.',
          chatId: 'chat-3',
          block: id(941),
        },
      ],
    },
    { id: id(932), title: 'Compare three hotels', status: 'Doing', isQueued: true, runs: [] },
    { id: id(933), title: 'Sum up the meeting notes', status: 'Todo', isQueued: false, runs: [] },
  ];
}

/** `mode`: 'full', 'empty', 'slow' for one that has jobs and answers late, or 'old' for an Orchestrator from before jobs. */
export function fakeJobs(mode: string | null, calls: string[]): JobsPort {
  const hasJobs = mode === 'full' || mode === 'slow';
  let jobs = hasJobs ? exampleJobs(new Date(2020, 0, 3, 8).getTime()) : [];
  let tasks = hasJobs ? exampleTasks(new Date(2020, 0, 3, 8).getTime()) : [];
  let rules: TaskJobRules = { allow: common.allow, web: false, model: null, maxPerDay: 20, savesResult: true };
  /** The Orchestrator looks for tasks in the graph, which takes a moment. */
  const reading = mode === 'slow' ? new Promise<void>((resolve) => setTimeout(resolve, SLOW_MS)) : Promise.resolve();
  const taskList = (): TaskJobList => ({ tag: 'job', tasks, rules });
  const list = (): JobList => ({ jobs, watchesNotes: false });
  const stored = (settings: JobSettings, jobId: string): ScheduledJob => ({
    ...settings,
    ...{ id: jobId, createdAt: 0, state: 'on', runs: [], nextRunAt: nextRunTime(settings.start, Date.now(), 0) },
  });
  const change = (jobId: string, patch: Partial<ScheduledJob>): JobList => {
    jobs = jobs.map((job) => (job.id === jobId ? { ...job, ...patch } : job));
    return list();
  };
  const port: { [Name in keyof JobsPort]: JobsPort[Name] } = {
    list: async () => {
      await reading;
      if (mode === 'old') throw new Error('Not found');
      return list();
    },
    create: async (settings) => {
      calls.push(`create ${JSON.stringify(settings)}`);
      if (settings.name === 'Refused') throw new Error('There is no page "Garden" in this graph.');
      jobs = [...jobs, stored(settings, id(950 + jobs.length))];
      return list();
    },
    editPrompt: async (jobId, text) => change(jobId, { instructions: text }),
    update: async (jobId, settings) => {
      calls.push(`update ${jobId} ${settings.name}`);
      return change(jobId, settings);
    },
    remove: async (jobId) => {
      calls.push(`delete ${jobId}`);
      jobs = jobs.filter((job) => job.id !== jobId);
      return list();
    },
    act: async (jobId, action, note) => {
      calls.push(`${action} ${jobId}${note ? ` ${note}` : ''}`);
      if (action === 'pause') return change(jobId, { state: 'paused', nextRunAt: null });
      if (action === 'resume') return change(jobId, { state: 'on' });
      const runs = action === 'run' ? [{ id: 'now', startedAt: Date.now(), state: 'working' as const }] : [];
      return change(jobId, { runs });
    },
    tasks: async () => {
      await reading;
      if (mode === 'old') throw new Error('Not found');
      return taskList();
    },
    actOnTask: async (taskId, action) => {
      calls.push(`task ${action} ${taskId}`);
      const status = action === 'run' ? 'Doing' : 'Todo';
      tasks = tasks.map((task) => (task.id === taskId ? { ...task, status, isQueued: action === 'run' } : task));
      return taskList();
    },
    saveTaskRules: async (changed) => {
      calls.push(`rules ${JSON.stringify(changed)}`);
      rules = changed;
      return taskList();
    },
    readTrigger: async (words, _model, current) => {
      if (words.includes('whole page') && current?.code.includes('Client')) {
        return {
          rule: {
            on: 'code',
            per: 'page',
            about: 'When a page has a completed #Client task.',
            code: 'page.blocks.some(block => block.status === "Done" && has(block.tags, "Client"))',
          },
        };
      }
      return words.includes('Client')
        ? {
            rule: {
              ...{ on: 'code', per: 'note', about: 'When a task with #Client becomes Done.' },
              code: 'note.status === "Done" && has(note.tags, "Client")',
            },
          }
        : { reason: 'Say which notes to watch.' };
    },
    tryCondition: async (rule, note) => {
      calls.push(`try ${note} ${rule.code}`);
      return { checked: 14, count: 2, examples: ['Baxter report', 'Second report'] };
    },
  };
  return port as JobsPort;
}
