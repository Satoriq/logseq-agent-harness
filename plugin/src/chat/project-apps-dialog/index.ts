import type { ProjectAppChange, ProjectAppState } from '../../../../core/src/contracts/project-access.ts';
import type { ProjectSummary } from '../../../../core/src/contracts/projects.ts';
import { errorMessage } from '../../../../core/src/shared/errors.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { copyText } from '../../shared/dom/clipboard.ts';
import { createElement, setChildren } from '../../shared/dom/element.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import { ModalDialog } from '../../shared/modal-dialog/index.ts';
import { closeMenu } from '../../shared/popup-menu/index.ts';
import { settingsChoice, settingsToggle } from '../settings-field.ts';
import {
  GRAPH_ACCESS,
  PROJECT_APPS_CLASS,
  PROJECT_APPS_KEY,
  PROJECT_APPS_TEXT,
  SAVED_CHATS,
} from './project-apps-dialog-constants.ts';

/** The Bridge's record of what apps may do with a project. Both calls need a running Bridge. */
export type ProjectAppsPort = {
  state: (uuid: string) => Promise<ProjectAppState>;
  change: (uuid: string, change: ProjectAppChange) => Promise<ProjectAppState>;
};

export type ProjectAppsDialogOptions = {
  doc: Document;
  host: HTMLElement;
  project: ProjectSummary;
  port: ProjectAppsPort;
};

/** Connects Claude Code to one project and says what it may see. Nothing is connected before the click. */
class ProjectAppsDialog {
  readonly #options: ProjectAppsDialogOptions;
  readonly #modal: ModalDialog;
  #content: HTMLElement[] = [];
  #isWorking = false;

  constructor(options: ProjectAppsDialogOptions) {
    const title = PROJECT_APPS_TEXT.title(options.project.name);
    this.#options = options;
    this.#modal = new ModalDialog({
      document: options.doc,
      host: options.host,
      label: title,
      title,
      closeTitle: PROJECT_APPS_TEXT.close,
      instanceKey: PROJECT_APPS_KEY,
      onClose: closeMenu,
    });
  }

  open(): void {
    const { doc, port, project } = this.#options;
    setChildren(this.#modal.body, [createStatusLine(doc, PROJECT_APPS_TEXT.loading)]);
    this.#modal.open();
    void this.#run(() => port.state(project.uuid));
  }

  /** Shows what the Bridge answers. After a failure the last state stays, with the reason under it. */
  async #run(work: () => Promise<ProjectAppState>): Promise<void> {
    if (this.#isWorking) return;

    this.#isWorking = true;

    try {
      const state = await work();
      if (!this.#modal.isClosed) this.#render(state);
    } catch (error) {
      if (!this.#modal.isClosed) this.#showNotice(errorMessage(error, PROJECT_APPS_TEXT.failed), 'bad');
    } finally {
      this.#isWorking = false;
    }
  }

  #change(change: ProjectAppChange): void {
    const { port, project } = this.#options;
    void this.#run(() => port.change(project.uuid, change));
  }

  #render(state: ProjectAppState): void {
    const { doc } = this.#options;
    const steps = state.isConnected
      ? [
          this.#text(PROJECT_APPS_TEXT.run),
          createElement(doc, 'code', { className: PROJECT_APPS_CLASS.command, text: state.command }),
          this.#text(PROJECT_APPS_TEXT.ownServer),
        ]
      : [this.#text(PROJECT_APPS_TEXT.about), this.#text(PROJECT_APPS_TEXT.codex)];
    this.#content = [...steps, this.#graphAccess(state), this.#savedChats(state)];
    setChildren(this.#modal.body, this.#content);
    setChildren(this.#modal.actions, state.isConnected ? this.#connectedButtons(state) : [this.#connectButton()]);
  }

  #graphAccess({ isLimited: current }: ProjectAppState): HTMLElement {
    const { label, hint, choices } = GRAPH_ACCESS;
    const shown = choices.find(({ isLimited }) => isLimited === current)?.label ?? '';
    return settingsChoice(this.#options.doc, {
      ...{ label, hint, shown, value: shown },
      rows: () =>
        choices.map((choice) => ({
          ...{ kind: 'item', label: choice.label, on: choice.isLimited === current },
          pick: () => this.#change({ action: 'save', isLimited: choice.isLimited }),
        })),
    });
  }

  #savedChats({ readsChats }: ProjectAppState): HTMLElement {
    return settingsToggle(this.#options.doc, {
      ...SAVED_CHATS,
      isOn: readsChats,
      signal: this.#modal.lifecycleSignal,
      onToggle: () => this.#change({ action: 'save', readsChats: !readsChats }),
    });
  }

  #connectButton(): HTMLButtonElement {
    return createButton(this.#options.doc, {
      className: PROJECT_APPS_CLASS.primaryButton,
      label: PROJECT_APPS_TEXT.connect,
      title: PROJECT_APPS_TEXT.connectTitle,
      signal: this.#modal.lifecycleSignal,
      onClick: () => this.#change({ action: 'connect' }),
    });
  }

  #connectedButtons({ command }: ProjectAppState): HTMLButtonElement[] {
    const { doc } = this.#options;
    return [
      createButton(doc, {
        className: PROJECT_APPS_CLASS.secondaryButton,
        label: PROJECT_APPS_TEXT.disconnect,
        title: PROJECT_APPS_TEXT.disconnectTitle,
        signal: this.#modal.lifecycleSignal,
        onClick: () => this.#change({ action: 'disconnect' }),
      }),
      createButton(doc, {
        className: PROJECT_APPS_CLASS.primaryButton,
        label: PROJECT_APPS_TEXT.copy,
        title: PROJECT_APPS_TEXT.copy,
        signal: this.#modal.lifecycleSignal,
        onClick: () => void this.#copy(command),
      }),
    ];
  }

  async #copy(command: string): Promise<void> {
    const copied = await copyText(this.#options.doc, command);
    if (this.#modal.isClosed) return;

    this.#showNotice(copied ? PROJECT_APPS_TEXT.copied : PROJECT_APPS_TEXT.copyFailed, copied ? 'good' : 'bad');
  }

  #showNotice(text: string, tone: 'good' | 'bad'): void {
    setChildren(this.#modal.body, [...this.#content, createStatusLine(this.#options.doc, text, tone)]);
  }

  #text(text: string): HTMLElement {
    return createElement(this.#options.doc, 'div', { className: PROJECT_APPS_CLASS.text, text });
  }
}

export function openProjectAppsDialog(options: ProjectAppsDialogOptions): void {
  new ProjectAppsDialog(options).open();
}
