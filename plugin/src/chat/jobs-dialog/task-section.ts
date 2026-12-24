import type { TaskJob, TaskJobAction, TaskJobList } from '../../../../core/src/contracts/task-jobs.ts';
import { createElement } from '../../shared/dom/element.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import { JOB_ITEM_TEXT, JOBS_CLASS, TASK_TEXT } from './jobs-dialog-constants.ts';
import { isRunning, itemHead, textButton, withRuns } from './run-lines.ts';
import type { RunLineOptions } from './run-lines.ts';

export type TaskItemOptions = RunLineOptions & { act: (action: TaskJobAction) => void };
type TaskSectionOptions = {
  doc: Document;
  /** False for a browser-local model or one that is gone: it cannot do a task. */
  canStart: boolean;
  optionsFor: (id: string) => TaskItemOptions;
};

/** The user's own tasks with the tag, and how one becomes a job. */
export function taskSection(
  { tag, tasks }: TaskJobList,
  { doc, canStart, optionsFor }: TaskSectionOptions,
): HTMLElement {
  return createElement(doc, 'section', {
    className: JOBS_CLASS.section,
    children: [
      createElement(doc, 'h3', { className: JOBS_CLASS.sectionTitle, text: TASK_TEXT.title(tag) }),
      createStatusLine(doc, TASK_TEXT.about(tag)),
      !canStart && createStatusLine(doc, TASK_TEXT.noModel, 'bad'),
      tasks.length > 0 &&
        createElement(doc, 'ul', {
          className: JOBS_CLASS.list,
          children: tasks.map((task) => taskItem(task, optionsFor(task.id))),
        }),
    ],
  });
}

function taskItem(task: TaskJob, options: TaskItemOptions): HTMLElement {
  const { title, status, isQueued, runs } = task;
  const state = isQueued ? TASK_TEXT.queued : status;
  return createElement(options.doc, 'li', {
    className: JOBS_CLASS.job,
    children: [itemHead(options.doc, title, state), ...withRuns(runs, taskButtons(task, options), options)],
  });
}

function taskButtons({ id, isQueued, runs }: TaskJob, options: TaskItemOptions): HTMLElement {
  const { doc, act, openBlock } = options;
  const canStop = isQueued || isRunning(runs[0]);
  return createElement(doc, 'div', {
    className: JOBS_CLASS.buttons,
    children: [
      canStop
        ? textButton(options, { label: JOB_ITEM_TEXT.stop, title: TASK_TEXT.stopTitle }, () => act('stop'))
        : textButton(options, { label: JOB_ITEM_TEXT.run, title: TASK_TEXT.runTitle }, () => act('run')),
      textButton(options, { label: TASK_TEXT.open, title: TASK_TEXT.openTitle }, () => openBlock(id)),
    ],
  });
}
