import type { JobRun } from '../../../../core/src/contracts/scheduled-jobs.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, DOM_ATTRIBUTE, setAttributes } from '../../shared/dom/element.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import type { StatusTone } from '../../shared/dom/status-line.ts';
import { JOB_ITEM_TEXT, JOBS_CLASS, RUN_LABEL } from './jobs-dialog-constants.ts';
import { momentText } from './time-text.ts';

/** What every kind of job in the list has: a name with its state, buttons, and its runs. */

export type RunLineOptions = {
  doc: Document;
  signal: AbortSignal;
  now: number;
  isBusy: boolean;
  areRunsOpen: boolean;
  openChat: (id: string) => void;
  openBlock: (uuid: string) => void;
  showRuns: (isOpen: boolean) => void;
};
type ButtonText = { label: string; title: string };

export function isRunning(run: JobRun | undefined): run is JobRun {
  return run?.state === 'working' || run?.state === 'waiting';
}

/** What a run came to: "Done · 2 changes". */
function runText({ state, note, changes = 0 }: JobRun): string {
  return [RUN_LABEL[state], changes > 0 && JOB_ITEM_TEXT.changes(changes), note].filter(Boolean).join(' · ');
}

function toneOf({ state }: JobRun): StatusTone {
  if (state === 'failed') return 'bad';

  return state === 'waiting' ? 'good' : 'neutral';
}

/** Says that a list is on its way. */
export function loadingLine(doc: Document, text: string): HTMLElement {
  const line = createStatusLine(doc, text);
  line.classList.add(JOBS_CLASS.loading);
  setAttributes(line, { [DOM_ATTRIBUTE.role]: 'status' });
  return line;
}

export function itemHead(doc: Document, name: string, state: string): HTMLElement {
  return createElement(doc, 'div', {
    className: JOBS_CLASS.head,
    children: [
      createElement(doc, 'strong', { className: JOBS_CLASS.name, text: name }),
      createElement(doc, 'span', { className: JOBS_CLASS.state, text: state }),
    ],
  });
}

/** The newest run, the buttons, and the earlier runs folded away. */
export function withRuns(
  runs: readonly JobRun[],
  buttons: HTMLElement,
  options: RunLineOptions,
): (HTMLElement | false)[] {
  const [latest, ...earlier] = runs;
  return [
    latest !== undefined && runLine(latest, options),
    buttons,
    earlier.length > 0 && earlierRuns(earlier, options),
  ];
}

export function textButton(
  { doc, signal, isBusy }: RunLineOptions,
  { label, title }: ButtonText,
  onClick: () => void,
): HTMLButtonElement {
  return createButton(doc, {
    ...{ className: JOBS_CLASS.secondaryButton, label, title, disabled: isBusy, signal, onClick },
  });
}

function linkButton({ doc, signal }: RunLineOptions, { label, title }: ButtonText, onClick: () => void): HTMLElement {
  return createButton(doc, { className: JOBS_CLASS.linkButton, label, title, signal, onClick });
}

function runLine(run: JobRun, options: RunLineOptions): HTMLElement {
  const { doc, now, openChat, openBlock } = options;
  const { chatId, block, state, startedAt } = run;
  const isWaiting = state === 'waiting';
  const chat = isWaiting
    ? { label: JOB_ITEM_TEXT.answerChat, title: JOB_ITEM_TEXT.answerChatTitle }
    : { label: JOB_ITEM_TEXT.openChat, title: JOB_ITEM_TEXT.openChatTitle };
  const text = createStatusLine(doc, `${momentText(startedAt, now)} · ${runText(run)}`, toneOf(run));
  text.classList.add(JOBS_CLASS.runText);
  return createElement(doc, 'div', {
    className: JOBS_CLASS.run,
    children: [
      text,
      block !== undefined &&
        linkButton(options, { label: JOB_ITEM_TEXT.openNote, title: JOB_ITEM_TEXT.openNoteTitle }, () =>
          openBlock(block),
        ),
      chatId !== undefined && linkButton(options, chat, () => openChat(chatId)),
    ],
  });
}

function earlierRuns(runs: readonly JobRun[], options: RunLineOptions): HTMLElement {
  const { doc, signal, areRunsOpen, showRuns } = options;
  const details = createElement(doc, 'details', {
    className: JOBS_CLASS.runs,
    children: [
      createElement(doc, 'summary', { text: JOB_ITEM_TEXT.earlierRuns(runs.length) }),
      ...runs.map((run) => runLine(run, options)),
    ],
  });
  details.open = areRunsOpen;
  details.addEventListener('toggle', () => showRuns(details.open), { signal });
  return details;
}
