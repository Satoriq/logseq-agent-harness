import type { JobDraft } from './job-draft.ts';
import { ASK_FOR_ALL, EVERY_DAY, FRIDAY, WORK_DAYS } from './jobs-dialog-constants.ts';

/** Ideas to start from. Each one only fills in the form. */

export type JobTemplate = { label: string; about: string; draft: Partial<JobDraft> & Pick<JobDraft, 'name'> };

export const JOB_TEMPLATES: readonly JobTemplate[] = [
  {
    label: 'Plan a task when I start it',
    about: 'When a task becomes Doing, adds its steps as tasks',
    draft: {
      name: 'Plan started tasks',
      instructions:
        'Read the attached task and the notes it links to. Break it into three to seven small steps and save them as a plan of Logseq tasks under it. If it already has steps, or is too small to need any, change nothing. Say which step to do first.',
      ...{
        startOn: 'change',
        rule: { on: 'code', per: 'note', about: 'When a task becomes Doing.', code: 'note.status === "Doing"' },
        place: 'chat',
      },
      ...{ permission: 'change', allow: { ...ASK_FOR_ALL, writes: true } },
    },
  },
  {
    label: 'Sum up a finished task',
    about: 'When a task becomes Done, under that task',
    draft: {
      name: 'Sum up finished tasks',
      instructions:
        'Read the attached task with its steps and notes. In two or three lines, say what was achieved, what was decided, and what has to happen next. If there is nothing under the task, there is nothing to report.',
      ...{
        startOn: 'change',
        rule: { on: 'code', per: 'note', about: 'When a task becomes Done.', code: 'note.status === "Done"' },
        permission: 'read',
        place: 'note',
      },
    },
  },
  {
    label: 'Sum up a page after I write on it',
    about: '10 minutes after your last change on a page with #Summarize',
    draft: {
      name: 'Sum up my page',
      instructions:
        'Summarize the attached page in at most five points. If an earlier summary is on it already, say only what is new since then. If nothing important is new, there is nothing to report.',
      rule: {
        ...{ on: 'code', per: 'page' },
        about: '10 minutes after the last edit on a page with #Summarize.',
        code: 'has(page.tags, "Summarize") && minutesSince(page.changedAt) >= 10',
      },
      ...{ startOn: 'change', permission: 'read', place: 'note' },
    },
  },
  {
    label: 'Summarize notes with a tag',
    about: 'When a note gets #Summarize, under that note',
    draft: {
      name: 'Summarize tagged notes',
      instructions:
        'Summarize the attached note in at most five points. Then list its open questions and anything in it that should become a task.',
      ...{
        startOn: 'change',
        rule: { on: 'code', per: 'note', about: 'When a block gets #Summarize.', code: 'has(note.tags, "Summarize")' },
        permission: 'read',
        place: 'note',
      },
    },
  },
  {
    label: 'Morning brief',
    about: 'Weekdays at 08:00, in today’s journal',
    draft: {
      name: 'Morning brief',
      instructions:
        'Write a short brief for today. Use my tasks: first those that are overdue or due today, then those in progress. Then name anything in my last two journal days that still needs an answer. At most ten lines, the most important first, and link each task or note.',
      ...{ startOn: 'repeat', unit: 'weeks', weeks: 1, days: WORK_DAYS, time: '08:00' },
      ...{ sourceFrom: 'journal', permission: 'read', place: 'journal' },
    },
  },
  {
    label: 'Weekly review',
    about: 'Fridays at 16:00',
    draft: {
      name: 'Weekly review',
      instructions:
        'Review my week from my tasks and the journal pages of the last seven days. Say what was finished, what is stuck and why, and what was started and forgotten. Then suggest three priorities for next week. Link the notes you mean.',
      ...{ startOn: 'repeat', unit: 'weeks', weeks: 1, days: [FRIDAY], time: '16:00' },
      ...{ permission: 'read', place: 'task', onlyAfterChanges: true },
    },
  },
  {
    label: 'Overdue tasks',
    about: 'Every day at 09:00, asks before it changes a task',
    draft: {
      name: 'Overdue tasks',
      instructions:
        'Find my open tasks whose deadline or scheduled date has passed. For each one, say in one line what seems to hold it up. Then propose a new date that fits my other tasks, or to cancel it if nothing points to it any more.',
      ...{ startOn: 'repeat', unit: 'weeks', weeks: 1, days: EVERY_DAY, time: '09:00' },
      ...{ permission: 'change', allow: ASK_FOR_ALL, place: 'task' },
    },
  },
];
