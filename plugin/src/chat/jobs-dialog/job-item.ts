import { PROMPT_TEXT } from '../mode-prompt-constants.ts';
import type { JobAction, ScheduledJob } from '../../../../core/src/contracts/scheduled-jobs.ts';
import { describeStart } from '../../../../core/src/jobs/job-settings.ts';
import type { OpenPage } from '../../contracts/plugin-contracts.ts';
import { createElement } from '../../shared/dom/element.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import { openMenu } from '../../shared/popup-menu/index.ts';
import type { MenuRow } from '../../shared/popup-menu/index.ts';
import { JOB_ITEM_TEXT, JOBS_CLASS } from './jobs-dialog-constants.ts';
import { isRunning, itemHead, textButton, withRuns } from './run-lines.ts';
import type { RunLineOptions } from './run-lines.ts';
import { momentText } from './time-text.ts';

export type JobItemOptions = RunLineOptions & {
  page: OpenPage | null;
  /** The user pressed Delete once. */
  isAsking: boolean;
  act: (action: JobAction) => void;
  edit: () => void;
  editPrompt: () => void;
  copy: () => void;
  /** Asks first; `remove` is the answer. */
  ask: (isAsking: boolean) => void;
  remove: () => void;
};

/** When the job runs next, or why it doesn't. */
export function nextText({ state, note, nextRunAt, start }: ScheduledJob, now: number): string {
  if (state === 'paused') return [JOB_ITEM_TEXT.paused, note].filter(Boolean).join(' · ');
  if (state === 'finished') return JOB_ITEM_TEXT.finished;
  if (nextRunAt === null) return start.on === 'change' ? JOB_ITEM_TEXT.waitsForNote : JOB_ITEM_TEXT.finished;

  return nextRunAt <= now ? JOB_ITEM_TEXT.asked : JOB_ITEM_TEXT.nextRun(momentText(nextRunAt, now));
}

/** One job in the list. */
export function jobItem(job: ScheduledJob, options: JobItemOptions): HTMLElement {
  const { doc, now, isAsking } = options;
  return createElement(doc, 'li', {
    className: JOBS_CLASS.job,
    children: [
      itemHead(doc, job.name, nextText(job, now)),
      createStatusLine(
        doc,
        describeStart(job.start, (moment) => momentText(moment, now)),
      ),
      ...withRuns(job.runs, isAsking ? deleteQuestion(options) : actionButtons(job, options), options),
    ],
  });
}

function deleteQuestion(options: JobItemOptions): HTMLElement {
  const { doc, ask, remove } = options;
  return createElement(doc, 'div', {
    className: JOBS_CLASS.buttons,
    children: [
      createStatusLine(doc, JOB_ITEM_TEXT.question, 'bad'),
      textButton(options, { label: JOB_ITEM_TEXT.keep, title: JOB_ITEM_TEXT.keepTitle }, () => ask(false)),
      textButton(options, { label: JOB_ITEM_TEXT.confirmRemove, title: JOB_ITEM_TEXT.confirmRemoveTitle }, remove),
    ],
  });
}

function actionButtons(job: ScheduledJob, options: JobItemOptions): HTMLElement {
  const { doc, act, edit } = options;
  const isOn = job.state === 'on';
  return createElement(doc, 'div', {
    className: JOBS_CLASS.buttons,
    children: [
      isRunning(job.runs[0])
        ? textButton(options, { label: JOB_ITEM_TEXT.stop, title: JOB_ITEM_TEXT.stopTitle }, () => act('stop'))
        : runButton(job, options),
      isOn && textButton(options, { label: JOB_ITEM_TEXT.pause, title: JOB_ITEM_TEXT.pauseTitle }, () => act('pause')),
      job.state === 'paused' &&
        textButton(options, { label: JOB_ITEM_TEXT.resume, title: JOB_ITEM_TEXT.resumeTitle }, () => act('resume')),
      textButton(options, { label: JOB_ITEM_TEXT.edit, title: JOB_ITEM_TEXT.editTitle }, edit),
      textButton(options, { label: PROMPT_TEXT.edit, title: PROMPT_TEXT.job }, options.editPrompt),
      moreButton(job, options),
    ],
  });
}

/** A job that starts from a note is tried on the page that is open. */
function runButton({ start }: ScheduledJob, options: JobItemOptions): HTMLButtonElement {
  const { page, act } = options;

  if (start.on !== 'change') {
    return textButton(options, { label: JOB_ITEM_TEXT.run, title: JOB_ITEM_TEXT.runTitle }, () => act('run'));
  }

  const title = page ? JOB_ITEM_TEXT.runOnPage(page.title) : JOB_ITEM_TEXT.runNoPage;
  const button = textButton(options, { label: JOB_ITEM_TEXT.run, title }, () => act('run'));
  button.disabled ||= page === null;
  return button;
}

function moreButton({ name, task }: ScheduledJob, options: JobItemOptions): HTMLButtonElement {
  const { copy, ask, openBlock } = options;
  const button = textButton(options, { label: JOB_ITEM_TEXT.more, title: JOB_ITEM_TEXT.moreTitle(name) }, () => {
    const rows: MenuRow[] = [
      { kind: 'item', name: 'copy', label: JOB_ITEM_TEXT.copy, pick: copy },
      { kind: 'item', name: 'trash', label: JOB_ITEM_TEXT.remove, pick: () => ask(true) },
    ];

    if (task !== undefined) {
      rows.unshift({ kind: 'item', name: 'page', label: JOB_ITEM_TEXT.openTask, pick: () => openBlock(task) });
    }

    openMenu(button, rows);
  });
  return button;
}
