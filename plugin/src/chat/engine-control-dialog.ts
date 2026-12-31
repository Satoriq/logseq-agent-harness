import type { ClaudeSource, ClaudeStatus } from '../../../core/src/contracts/orchestrator-api';
import { errorMessage } from '../../../core/src/shared/errors.ts';
import type { PluginEngineChatClient } from '../app/plugin-engine-chat-client';
import type { CodexSource, CodexStatus } from '../contracts/plugin-contracts';
import type { OrchestratorServiceControls } from '../app/orchestrator-service/types';
import { OrchestratorServiceCard } from '../settings/orchestrator-service-card/index.ts';
import { createButton, flashButtonLabel } from '../shared/dom/buttons.ts';
import { classNames } from '../shared/dom/class-names.ts';
import { copyText } from '../shared/dom/clipboard.ts';
import { createElement, DOM_ATTRIBUTE, setChildren } from '../shared/dom/element.ts';
import { listen } from '../shared/dom/events.ts';
import { STATE_CLASS } from '../shared/dom/state-classes.ts';
import { createStatusLine, serviceHeading } from '../shared/dom/status-line.ts';
import type { StatusMessage } from '../shared/dom/status-line.ts';
import { ModalDialog } from '../shared/modal-dialog/index.ts';
import type { OrchestratorClient } from '../transport/orchestrator-client/index';
import { waitForRestartedOrchestrator } from './orchestrator-restart.ts';
import {
  ENGINE_CONTROL_CLASS,
  ENGINE_CONTROL_INSTANCE_KEY,
  ENGINE_CONTROL_LIMIT,
  ENGINE_CONTROL_ROLE,
  ENGINE_CONTROL_STATUS,
  ENGINE_CONTROL_TEXT,
} from './engine-control-dialog-constants.ts';
import {
  CHECKING_ORCHESTRATOR_RUNTIMES,
  claudeChoices,
  claudeSummary,
  codexChoices,
  codexStateFromSettings,
  codexSummary,
  isCodexSignedIn,
  connectedOrchestratorRuntimes,
  isPickedCodexSource,
  nativeModelStatus,
  noticeAfterAction,
  OFFLINE_ORCHESTRATOR_RUNTIMES,
  shouldOfferCodexInstall,
  UNCONFIGURED_ORCHESTRATOR_RUNTIMES,
} from './engine-control-status.ts';
import type { OrchestratorRuntimes, CodexChoice, CodexState, RuntimeStatus } from './engine-control-status.ts';

export type EngineControlOptions = {
  doc: Document;
  host: HTMLElement;
  current: string;
  nativeQwen?: PluginEngineChatClient;
  nativeModel?: string;
  nativeModelLabel?: string;
  orchestrator: OrchestratorClient | null;
  /** The Orchestrator's one-click buttons; without them its row only restarts it. */
  service?: OrchestratorServiceControls | undefined;
  /** Reloads the Model menu after the Orchestrator starts running a different program. */
  onProvidersChanged?: () => void;
};

type EngineAction = { label: string; run: () => Promise<void> };
type RuntimeRow = RuntimeStatus & { name: string; action: EngineAction | null };
type ActionButtonOptions = { label: string; title: string; onClick: () => void };

function failureText(error: unknown): string {
  return errorMessage(error, ENGINE_CONTROL_TEXT.unknownError);
}

/** Shows each runtime's status with its restart control. It never changes the chat's selected provider. */
class EngineControlDialog {
  readonly #options: EngineControlOptions;
  readonly #document: Document;
  readonly #modal: ModalDialog;
  #serviceCard: OrchestratorServiceCard | null = null;
  #runtimes: OrchestratorRuntimes;
  #claude: ClaudeStatus | null = null;
  #codex: CodexState = { kind: 'checking' };
  #notice: StatusMessage | null = null;
  #busy = false;

  constructor(options: EngineControlOptions) {
    this.#options = options;
    this.#document = options.doc;
    this.#runtimes = options.orchestrator ? CHECKING_ORCHESTRATOR_RUNTIMES : UNCONFIGURED_ORCHESTRATOR_RUNTIMES;
    this.#modal = new ModalDialog({
      size: 'wide',
      document: options.doc,
      host: options.host,
      label: ENGINE_CONTROL_TEXT.dialogLabel,
      title: ENGINE_CONTROL_TEXT.title,
      closeTitle: ENGINE_CONTROL_TEXT.close,
      wrapperClassName: ENGINE_CONTROL_CLASS.wrapper,
      dialogClassName: ENGINE_CONTROL_CLASS.dialog,
      bodyClassName: ENGINE_CONTROL_CLASS.body,
      instanceKey: ENGINE_CONTROL_INSTANCE_KEY,
    });
  }

  open(): void {
    this.#modal.open();
    if (this.#options.service) this.#addServiceCard(this.#options.service);

    void this.#refreshStatus();
  }

  /** The card takes the place of the Orchestrator's row. The other rows depend on the Orchestrator, so they follow it. */
  #addServiceCard(service: OrchestratorServiceControls): void {
    const card = new OrchestratorServiceCard({ doc: this.#document, service, look: 'panel', hasTitle: true });
    let wasRunning = false;
    const unsubscribe = service.subscribe(({ running }) => {
      if (wasRunning && running === null) void this.#refreshStatus();

      wasRunning = running !== null;
    });
    this.#modal.lifecycleSignal.addEventListener('abort', () => {
      unsubscribe();
      card.destroy();
    });
    this.#serviceCard = card;
  }

  #render(): void {
    if (this.#modal.isClosed) return;

    setChildren(this.#modal.body, [
      createElement(this.#document, 'div', {
        className: ENGINE_CONTROL_CLASS.summary,
        text: ENGINE_CONTROL_TEXT.summary(this.#options.current),
      }),
      ...this.#runtimeRows().map((row) => this.#createRuntimeRow(row)),
      this.#createClaudeSection(),
      this.#createCodexSection(),
    ]);
    setChildren(this.#modal.notice, [
      this.#notice && createStatusLine(this.#document, this.#notice.text, this.#notice.tone),
    ]);
    setChildren(this.#modal.actions, [
      this.#createActionButton({
        label: ENGINE_CONTROL_TEXT.refresh,
        title: ENGINE_CONTROL_TEXT.refreshHint,
        onClick: () => {
          void this.#options.service?.refresh();
          void this.#refreshStatus();
        },
      }),
    ]);
  }

  #runtimeRows(): RuntimeRow[] {
    const { orchestrator, nativeQwen, nativeModel } = this.#options;
    const state = nativeQwen?.nativeQwenStatus(nativeModel) ?? 'unavailable';
    const native = nativeModelStatus(state, this.#options.nativeModelLabel);
    const restartModel =
      state === 'ready' && nativeQwen
        ? { label: ENGINE_CONTROL_TEXT.restartModel, run: () => nativeQwen.restartNativeQwen(nativeModel) }
        : null;
    const restartOrchestrator: EngineAction = {
      label: ENGINE_CONTROL_TEXT.restartOrchestrator,
      run: () => this.#restartOrchestrator(),
    };
    return [
      { name: ENGINE_CONTROL_TEXT.nativeName, ...native, action: restartModel },
      { name: ENGINE_CONTROL_TEXT.ollamaName, ...this.#runtimes.ollama, action: null },
      {
        name: ENGINE_CONTROL_TEXT.orchestratorName,
        ...this.#runtimes.orchestrator,
        action: orchestrator ? restartOrchestrator : null,
      },
    ];
  }

  #createRuntimeRow(row: RuntimeRow): HTMLElement {
    if (this.#serviceCard && row.name === ENGINE_CONTROL_TEXT.orchestratorName) return this.#serviceCard.root;

    const { action } = row;
    return createElement(this.#document, 'section', {
      className: ENGINE_CONTROL_CLASS.row,
      children: [
        this.#createRuntimeWords(row.name, row),
        action &&
          this.#createActionButton({
            label: action.label,
            title: ENGINE_CONTROL_TEXT.actionHint(row.name, action.label),
            onClick: () => void this.#runAction(action),
          }),
      ],
    });
  }

  #createRuntimeWords(name: string, runtime: RuntimeStatus, login?: boolean | null): HTMLElement {
    const online =
      runtime.status === ENGINE_CONTROL_STATUS.connected || runtime.status === ENGINE_CONTROL_STATUS.ready
        ? true
        : undefined;
    return createElement(this.#document, 'div', {
      className: ENGINE_CONTROL_CLASS.words,
      children: [
        serviceHeading(this.#document, name, login === undefined ? online : login),
        createElement(this.#document, 'span', {
          className: classNames(ENGINE_CONTROL_CLASS.status, { [STATE_CLASS.bad]: runtime.isMissing ?? false }),
          text: runtime.status,
        }),
        login === undefined && createStatusLine(this.#document, runtime.detail),
      ],
    });
  }

  #createClaudeSection(): HTMLElement {
    const status = this.#claude;

    if (!status) {
      return this.#createRuntimeRow({ name: ENGINE_CONTROL_TEXT.claudeName, ...this.#runtimes.claude, action: null });
    }

    const summary = claudeSummary(status);
    return createElement(this.#document, 'section', {
      className: ENGINE_CONTROL_CLASS.codexSection,
      children: [
        this.#createRuntimeWords(ENGINE_CONTROL_TEXT.claudeName, summary, summary.isMissing ? false : status.signedIn),
        this.#createChoices(
          ENGINE_CONTROL_TEXT.claudeChoicesLabel,
          claudeChoices(status).map((choice) =>
            this.#createChoice(choice, () => void this.#pickClaude(choice.source), !choice.isFound),
          ),
        ),
        createStatusLine(this.#document, summary.detail),
      ],
    });
  }

  async #pickClaude(source: ClaudeSource): Promise<void> {
    const { orchestrator } = this.#options;
    if (!orchestrator || this.#busy || this.#claude?.source === source) return;

    await this.#runAction({
      label: ENGINE_CONTROL_TEXT.claudeSwitch,
      run: async () => {
        await orchestrator.saveClaudeSource(source);
        this.#options.onProvidersChanged?.();
      },
    });
  }

  /** Codex: which of its two programs the Orchestrator runs, what it found, and how to get the CLI. */
  #createCodexSection(): HTMLElement | null {
    if (!this.#options.orchestrator) return null;

    const status = this.#codex.kind === 'reported' ? this.#codex.status : null;
    const summary = codexSummary(this.#codex);
    const isCliMissing = status?.source === 'cli' && !status.cli;
    return createElement(this.#document, 'section', {
      className: ENGINE_CONTROL_CLASS.codexSection,
      children: [
        this.#createRuntimeWords(ENGINE_CONTROL_TEXT.codexName, summary, isCodexSignedIn(this.#codex)),
        status && this.#createCodexChoices(status),
        !isCliMissing && createStatusLine(this.#document, summary.detail),
        status && shouldOfferCodexInstall(status) && this.#createCodexInstall(status),
      ],
    });
  }

  #createCodexChoices(status: CodexStatus): HTMLElement {
    return this.#createChoices(
      ENGINE_CONTROL_TEXT.codexChoicesLabel,
      codexChoices(status).map((choice) => this.#createChoice(choice, () => void this.#pickCodex(choice.source))),
    );
  }

  #createChoices(label: string, children: HTMLElement[]): HTMLElement {
    return createElement(this.#document, 'div', {
      className: ENGINE_CONTROL_CLASS.choices,
      attributes: { [DOM_ATTRIBUTE.role]: ENGINE_CONTROL_ROLE.radioGroup, [DOM_ATTRIBUTE.ariaLabel]: label },
      children,
    });
  }

  /** A radio whose visible label and note name it, so it gets no aria-label of its own. */
  #createChoice(choice: Omit<CodexChoice, 'source'>, pick: () => void, disabled = false): HTMLButtonElement {
    const button = createElement(this.#document, 'button', {
      className: ENGINE_CONTROL_CLASS.choice,
      title: choice.title,
      attributes: {
        [DOM_ATTRIBUTE.type]: 'button',
        [DOM_ATTRIBUTE.role]: ENGINE_CONTROL_ROLE.radio,
        [DOM_ATTRIBUTE.ariaChecked]: String(choice.isSelected),
        [DOM_ATTRIBUTE.disabled]: this.#busy || disabled,
      },
      children: [
        createElement(this.#document, 'span', { className: ENGINE_CONTROL_CLASS.choiceLabel, text: choice.label }),
        createElement(this.#document, 'span', {
          className: classNames(ENGINE_CONTROL_CLASS.choiceNote, { [STATE_CLASS.bad]: !choice.isFound }),
          text: choice.note,
        }),
      ],
    });
    listen({
      target: button,
      type: 'click',
      listener: pick,
      signal: this.#modal.lifecycleSignal,
    });
    return button;
  }

  #createCodexInstall(status: CodexStatus): HTMLElement {
    return createElement(this.#document, 'div', {
      className: ENGINE_CONTROL_CLASS.install,
      children: [
        createStatusLine(this.#document, ENGINE_CONTROL_TEXT.codexInstall),
        ...status.install.map((command) => this.#createInstallCommand(command)),
      ],
    });
  }

  #createInstallCommand(command: string): HTMLElement {
    const copyButton = createButton(this.#document, {
      className: ENGINE_CONTROL_CLASS.copyButton,
      label: ENGINE_CONTROL_TEXT.copy,
      title: ENGINE_CONTROL_TEXT.copyHint(command),
      signal: this.#modal.lifecycleSignal,
      onClick: () => void this.#copyInstallCommand(command, copyButton),
    });
    return createElement(this.#document, 'div', {
      className: ENGINE_CONTROL_CLASS.command,
      children: [
        createElement(this.#document, 'code', { className: ENGINE_CONTROL_CLASS.code, text: command }),
        copyButton,
      ],
    });
  }

  #createActionButton(options: ActionButtonOptions): HTMLButtonElement {
    return createButton(this.#document, {
      className: ENGINE_CONTROL_CLASS.actionButton,
      label: options.label,
      title: options.title,
      disabled: this.#busy,
      signal: this.#modal.lifecycleSignal,
      onClick: options.onClick,
    });
  }

  async #copyInstallCommand(command: string, copyButton: HTMLButtonElement): Promise<void> {
    if (!(await copyText(this.#document, command))) return;

    flashButtonLabel(copyButton, {
      label: ENGINE_CONTROL_TEXT.copied,
      restoreLabel: ENGINE_CONTROL_TEXT.copy,
      durationMs: ENGINE_CONTROL_LIMIT.copiedLabelMs,
    });
  }

  /** Locks every control and redraws, so a second click cannot start overlapping work. */
  #startWork(notice: StatusMessage | null): void {
    this.#busy = true;
    this.#notice = notice;
    this.#render();
  }

  async #refreshStatus(): Promise<void> {
    if (this.#busy) return;

    this.#startWork(null);
    this.#notice = await this.#loadStatus();
    this.#busy = false;
    this.#render();
  }

  /** Reloads the Orchestrator's runtimes; returns the error to show when the Orchestrator did not answer. */
  async #loadStatus(): Promise<StatusMessage | null> {
    const { orchestrator } = this.#options;
    if (!orchestrator) return null;

    try {
      const [health, providers, codex, claude] = await Promise.all([
        orchestrator.health(ENGINE_CONTROL_LIMIT.refreshHealthTimeoutMs),
        orchestrator.providers(),
        orchestrator.codexStatus().catch(async () => (await orchestrator.settings().catch(() => null))?.codex),
        orchestrator.claudeStatus?.().catch(() => null),
      ]);
      this.#claude = claude ?? null;
      this.#codex = codexStateFromSettings(codex ? { codex } : null);
      this.#runtimes = connectedOrchestratorRuntimes({ version: health.version, providers });
      return null;
    } catch (error) {
      this.#codex = { kind: 'unreported' };
      this.#claude = null;
      this.#runtimes = OFFLINE_ORCHESTRATOR_RUNTIMES;
      return { text: ENGINE_CONTROL_TEXT.refreshFailed(failureText(error)), tone: 'bad' };
    }
  }

  async #runAction(action: EngineAction): Promise<void> {
    if (this.#busy) return;

    this.#startWork({ text: ENGINE_CONTROL_TEXT.actionRunning(action.label), tone: 'neutral' });
    const outcome = await this.#actionOutcome(action);
    this.#notice = noticeAfterAction(outcome, await this.#loadStatus());
    this.#busy = false;
    this.#render();
  }

  async #actionOutcome(action: EngineAction): Promise<StatusMessage> {
    try {
      await action.run();
      return { text: ENGINE_CONTROL_TEXT.actionFinished(action.label), tone: 'neutral' };
    } catch (error) {
      return { text: ENGINE_CONTROL_TEXT.actionFailed(action.label, failureText(error)), tone: 'bad' };
    }
  }

  async #pickCodex(source: CodexSource): Promise<void> {
    const { orchestrator } = this.#options;
    if (!orchestrator || this.#busy || isPickedCodexSource(this.#codex, source)) return;

    this.#startWork(null);
    const switched = await this.#saveCodexSource(orchestrator, source);
    this.#busy = false;
    // A refresh clears the notice, so a failed switch only redraws to keep its message.
    if (switched) await this.#refreshStatus();
    else this.#render();
  }

  async #saveCodexSource(orchestrator: OrchestratorClient, source: CodexSource): Promise<boolean> {
    try {
      const settings = await orchestrator.saveCodexSource(source);
      if (settings.codex) this.#codex = { kind: 'reported', status: settings.codex };
    } catch (error) {
      this.#notice = { text: ENGINE_CONTROL_TEXT.codexSwitchFailed(failureText(error)), tone: 'bad' };
      return false;
    }

    this.#options.onProvidersChanged?.();
    return true;
  }

  async #restartOrchestrator(): Promise<void> {
    const { orchestrator } = this.#options;
    if (!orchestrator) throw new Error(ENGINE_CONTROL_TEXT.orchestratorMissingError);

    await orchestrator.agentAction('restart');
    await waitForRestartedOrchestrator(orchestrator);
  }
}

/** A compact control surface for runtimes; it never changes the selected chat provider. */
export function openEngineControlDialog(options: EngineControlOptions): void {
  new EngineControlDialog(options).open();
}
