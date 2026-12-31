import type { TaskJob, TaskJobAction, TaskJobList } from '../../../../core/src/contracts/task-jobs.ts';
import { JOB_TAG } from '../../../../core/src/jobs/task-jobs.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, DOM_ATTRIBUTE, setAttributes } from '../../shared/dom/element.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import { icon } from '../../shared/icon-library/index.ts';
import { JOB_ITEM_TEXT, JOBS_CLASS, SETTINGS_ICON_PX, TASK_TEXT } from './jobs-dialog-constants.ts';
import { findModel } from './model-fields.ts';
import { isRunning, itemHead, loadingLine, textButton, withRuns } from './run-lines.ts';
import type { RunLineOptions } from './run-lines.ts';
import { taskRuleFields } from './task-rules.ts';
import type { TaskRulesOptions } from './task-rules.ts';

export type TaskItemOptions = RunLineOptions & { act: (action: TaskJobAction) => void };
type TaskSectionOptions = Omit<TaskRulesOptions, 'save'> & {
  /** Null while the Orchestrator looks for them, and when it could not. */
  list: TaskJobList | null;
  hasFailed: boolean;
  areRulesOpen: boolean;
  toggleRules: () => void;
  saveRules: TaskRulesOptions['save'];
  optionsFor: (id: string) => TaskItemOptions;
};

/** The user's own tasks with the tag, and how one becomes a job. It is always there, so the window doesn't jump. */
export function taskSection(options: TaskSectionOptions): HTMLElement {
  const { doc, list, areRulesOpen, saveRules } = options;
  const rules = list?.rules;
  return createElement(doc, 'section', {
    className: JOBS_CLASS.section,
    children: [
      titleRow(options),
      createStatusLine(doc, TASK_TEXT.about(JOB_TAG)),
      areRulesOpen && rules !== undefined && taskRuleFields(rules, { ...options, save: saveRules }),
      ...(list ? foundTasks(list, options) : [unreadTasks(options)]),
    ],
  });
}

/** An Orchestrator that is older than the settings has no button for them. */
function titleRow({ doc, signal, list, hasFailed, areRulesOpen, toggleRules }: TaskSectionOptions): HTMLElement {
  const hasSettings = list ? list.rules !== undefined : !hasFailed;
  const button = createButton(doc, {
    ...{ className: JOBS_CLASS.secondaryButton, title: TASK_TEXT.settingsTitle, signal, onClick: toggleRules },
    content: [icon(doc, 'settings', SETTINGS_ICON_PX), doc.createTextNode(TASK_TEXT.settings)],
    disabled: !list,
  });
  setAttributes(button, { [DOM_ATTRIBUTE.ariaExpanded]: String(areRulesOpen && list !== null) });
  return createElement(doc, 'div', {
    className: JOBS_CLASS.titleRow,
    children: [
      createElement(doc, 'h3', { className: JOBS_CLASS.sectionTitle, text: TASK_TEXT.title(JOB_TAG) }),
      hasSettings && button,
    ],
  });
}

function unreadTasks({ doc, hasFailed }: TaskSectionOptions): HTMLElement {
  return hasFailed ? createStatusLine(doc, TASK_TEXT.failed, 'bad') : loadingLine(doc, TASK_TEXT.loading);
}

function foundTasks({ tasks, rules }: TaskJobList, options: TaskSectionOptions): (HTMLElement | false)[] {
  const { doc, providers, defaultModel, optionsFor } = options;
  // A browser-local model or one that is gone cannot do a task.
  const canStart = findModel(providers, rules?.model ?? defaultModel) !== null;
  return [
    !canStart && createStatusLine(doc, TASK_TEXT.noModel, 'bad'),
    tasks.length === 0
      ? createStatusLine(doc, TASK_TEXT.none)
      : createElement(doc, 'ul', {
          className: JOBS_CLASS.list,
          children: tasks.map((task) => taskItem(task, optionsFor(task.id))),
        }),
  ];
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
