import type { HelperOverview, HelperProgress, HelperSettings } from '../../../../core/src/contracts/helper-app.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement } from '../../shared/dom/element.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import { BYTES_PER_MB, HELPER_APP_CLASS, HELPER_APP_TEXT as TEXT } from './helper-app-card-constants.ts';

/** What the card's buttons and fields do; each goes to the Orchestrator. */
export type HelperAppActions = {
  install: () => void;
  remove: () => void;
  toggle: () => void;
  save: (settings: HelperSettings) => void;
};

export type ViewContext = { doc: Document; signal: AbortSignal; actions: HelperAppActions };

const INSTALLING: ReadonlySet<string> = new Set(['downloading', 'checking', 'extracting', 'assembling']);

function megabytes(bytes: number): number {
  return Math.round(bytes / BYTES_PER_MB);
}

export function isInstalling(overview: HelperOverview): boolean {
  return overview.progress !== null && INSTALLING.has(overview.progress.phase);
}

function progressText(progress: HelperProgress): string {
  switch (progress.phase) {
    case 'downloading':
      return TEXT.phase.downloading(megabytes(progress.bytes), megabytes(progress.totalBytes));
    case 'failed':
      return TEXT.failed(progress.error ?? '');
    case 'checking':
    case 'extracting':
    case 'assembling':
    case 'finished':
      return TEXT.phase[progress.phase];
  }
}

type ButtonSpec = { label: string; onClick: () => void; primary?: boolean };

function button(context: ViewContext, { label, onClick, primary = false }: ButtonSpec): HTMLButtonElement {
  const className = primary ? HELPER_APP_CLASS.primaryButton : HELPER_APP_CLASS.button;
  return createButton(context.doc, { className, label, onClick, signal: context.signal });
}

function row(doc: Document, children: Node[]): HTMLDivElement {
  return createElement(doc, 'div', { className: HELPER_APP_CLASS.row, children });
}

function notInstalledView(context: ViewContext, overview: HelperOverview): Node[] {
  const { doc, actions } = context;
  const failure = overview.progress?.phase === 'failed' ? overview.progress : null;
  return [
    row(doc, [
      button(context, {
        label: TEXT.install(megabytes(overview.downloadBytes)),
        onClick: actions.install,
        primary: true,
      }),
    ]),
    ...(failure ? [createStatusLine(doc, progressText(failure), 'bad')] : []),
  ];
}

function settingsFields(context: ViewContext, settings: HelperSettings): Node[] {
  const { doc, actions, signal } = context;
  const autoStart = createElement(doc, 'input', {
    className: HELPER_APP_CLASS.checkbox,
    attributes: { type: 'checkbox' },
  });
  autoStart.checked = settings.autoStart;
  autoStart.addEventListener('change', () => actions.save({ ...settings, autoStart: autoStart.checked }), { signal });
  return [
    createElement(doc, 'label', { className: HELPER_APP_CLASS.field, children: [autoStart], text: TEXT.autoStart }),
  ];
}

function noticeLines(doc: Document, overview: HelperOverview): Node[] {
  const sandbox = overview.linuxSandbox;
  return [
    ...(sandbox?.state === 'blocked'
      ? [
          createStatusLine(doc, TEXT.linuxSandbox, 'bad'),
          createElement(doc, 'code', { className: HELPER_APP_CLASS.command, text: sandbox.command }),
        ]
      : []),
  ];
}

function installedView(context: ViewContext, overview: HelperOverview): Node[] {
  const { doc, actions } = context;
  const update = overview.updateAvailable
    ? [button(context, { label: TEXT.update(overview.pinnedVersion), onClick: actions.install })]
    : [];
  return [
    createStatusLine(doc, TEXT.installed(overview.version ?? '', overview.run.running), 'good'),
    ...noticeLines(doc, overview),
    row(doc, [
      button(context, { label: TEXT.toggle, onClick: actions.toggle, primary: true }),
      ...update,
      button(context, { label: TEXT.remove, onClick: actions.remove }),
    ]),
    ...settingsFields(context, overview.settings),
  ];
}

/** The card's content for what the Orchestrator said about the app. */
export function helperAppView(context: ViewContext, overview: HelperOverview): Node[] {
  const { doc } = context;
  if (!overview.supported) return [createStatusLine(doc, TEXT.unsupported)];

  if (isInstalling(overview) && overview.progress) return [createStatusLine(doc, progressText(overview.progress))];

  return overview.installed ? installedView(context, overview) : notInstalledView(context, overview);
}
