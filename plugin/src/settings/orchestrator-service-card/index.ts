import type { OrchestratorSetupCommands } from '../../app/orchestrator-setup.ts';
import { terminalHelp } from '../terminal-help.ts';
import { ORCHESTRATOR_VERSION } from '../../../../core/src/contracts/orchestrator-version.ts';
import type {
  OrchestratorServiceAction,
  OrchestratorServiceControls,
  OrchestratorServiceSnapshot,
  OrchestratorSetupCommand,
  WindowChoice,
} from '../../app/orchestrator-service/types.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { Component } from '../../shared/dom/component.ts';
import { createElement, DOM_ATTRIBUTE, setChildren } from '../../shared/dom/element.ts';
import { createStatusLine, serviceHeading } from '../../shared/dom/status-line.ts';
import { ORCHESTRATOR_SERVICE_KEY } from '../plugin-settings-schema/index.ts';
import { alwaysShown, watchSettingsSection } from '../settings-section/index.ts';
import { ORCHESTRATOR_SERVICE_CARD_TEXT, ORCHESTRATOR_SERVICE_LOOK } from './orchestrator-service-card-constants.ts';

export type OrchestratorServiceCardOptions = {
  doc: Document;
  setup?: OrchestratorSetupCommands;
  service: OrchestratorServiceControls;
  look: keyof typeof ORCHESTRATOR_SERVICE_LOOK;
  /** Off where the place around the card already names it. */
  hasTitle?: boolean;
  openErrorLogs?: () => void;
};

/** An Orchestrator in a Terminal window has no Reinstall button, so it keeps its own words. */
function needsReinstall({ state, isOutdated }: OrchestratorServiceSnapshot): boolean {
  return (state === 'running' || state === 'session') && isOutdated;
}

function online({ state, running }: OrchestratorServiceSnapshot): true | undefined {
  if (running) return undefined;

  return state === 'running' || state === 'manual' || state === 'session' ? true : undefined;
}

function connectionText({ state, otherWindow }: OrchestratorServiceSnapshot): string {
  return state === 'elsewhere' && otherWindow?.graph
    ? ORCHESTRATOR_SERVICE_CARD_TEXT.otherWindow(otherWindow.graph)
    : ORCHESTRATOR_SERVICE_CARD_TEXT.state[state];
}

function windowText({ graph, isHere }: WindowChoice): string {
  return isHere
    ? ORCHESTRATOR_SERVICE_CARD_TEXT.graphHere(graph)
    : ORCHESTRATOR_SERVICE_CARD_TEXT.graphElsewhere(graph);
}

function stateText(snapshot: OrchestratorServiceSnapshot): string {
  const { version, running } = snapshot;
  if (running) return ORCHESTRATOR_SERVICE_CARD_TEXT.progress[running];

  const text = needsReinstall(snapshot) ? ORCHESTRATOR_SERVICE_CARD_TEXT.outdatedState : connectionText(snapshot);
  return version === null ? text : ORCHESTRATOR_SERVICE_CARD_TEXT.withVersion(text, version);
}

/** On Linux an Orchestrator that runs and is connected does it itself; the rest opens the setup link. */
function progressHint(
  { state, running }: OrchestratorServiceSnapshot,
  { platform, terminal }: OrchestratorSetupCommand,
): string {
  if (running === 'command') return ORCHESTRATOR_SERVICE_CARD_TEXT.commandProgress(terminal);

  const doesItself = state === 'running' || state === 'manual' || running === 'connect';
  return platform === 'linux' && !doesItself
    ? ORCHESTRATOR_SERVICE_CARD_TEXT.linkHint
    : ORCHESTRATOR_SERVICE_CARD_TEXT.progressHint;
}

function hintText(snapshot: OrchestratorServiceSnapshot, command: OrchestratorSetupCommand): string {
  const { state, running } = snapshot;
  if (running && snapshot.inTerminal) return ORCHESTRATOR_SERVICE_CARD_TEXT.fallbackHint;
  if (running) return progressHint(snapshot, command);
  if (needsReinstall(snapshot)) return ORCHESTRATOR_SERVICE_CARD_TEXT.outdatedHint;

  const isElsewhere = state === 'manual' && command.platform !== 'macos';
  return isElsewhere ? ORCHESTRATOR_SERVICE_CARD_TEXT.manualHintElsewhere : ORCHESTRATOR_SERVICE_CARD_TEXT.hint[state];
}

/** Says whether the Orchestrator is installed and on, with only the buttons that make sense now. */
export class OrchestratorServiceCard extends Component {
  readonly #options: OrchestratorServiceCardOptions;
  readonly #unsubscribe: () => void;
  #shown = '';

  constructor(options: OrchestratorServiceCardOptions) {
    super(
      createElement(options.doc, 'section', {
        className: ORCHESTRATOR_SERVICE_LOOK[options.look].card,
        attributes: {
          [DOM_ATTRIBUTE.ariaLabel]: ORCHESTRATOR_SERVICE_CARD_TEXT.title,
          [DOM_ATTRIBUTE.ariaLive]: 'polite',
        },
      }),
    );
    this.#options = options;
    this.#unsubscribe = options.service.subscribe((snapshot) => this.#render(snapshot));
    void options.service.refresh();
  }

  override destroy(): void {
    this.#unsubscribe();
    super.destroy();
  }

  #help?: HTMLDetailsElement;

  #render(snapshot: OrchestratorServiceSnapshot): void {
    // The state is checked regularly. The same one again would close a list that the user has open.
    const shown = JSON.stringify([snapshot, this.#options.service.setupCommand]);
    if (shown === this.#shown) return;

    this.#shown = shown;
    const { doc, look, hasTitle, service } = this.#options;
    const classes = ORCHESTRATOR_SERVICE_LOOK[look];
    if (look === 'settings' && this.#options.setup) this.#help ??= terminalHelp(doc, this.#options.setup, 'service');
    const outdated = look === 'settings' && snapshot.isOutdated;
    this.root.classList.toggle(ORCHESTRATOR_SERVICE_LOOK.settings.outdated, outdated);
    const status = serviceStatus(snapshot, outdated);
    setChildren(this.root, [
      hasTitle && serviceHeading(doc, ORCHESTRATOR_SERVICE_CARD_TEXT.title, online(snapshot)),
      createElement(doc, 'div', { className: classes.state, text: status }),
      createElement(doc, 'div', { className: classes.hint, text: hintText(snapshot, service.setupCommand) }),
      this.#graphChoice(snapshot),
      look === 'settings' &&
        createElement(doc, 'a', {
          text: ORCHESTRATOR_SERVICE_CARD_TEXT.help,
          attributes: { href: ORCHESTRATOR_SERVICE_CARD_TEXT.helpUrl, target: '_blank', rel: 'noopener noreferrer' },
        }),
      snapshot.running === 'command' &&
        createElement(doc, 'code', { className: classes.command, text: service.setupCommand.text }),
      snapshot.error !== null && createStatusLine(doc, snapshot.error, 'bad'),
      createElement(doc, 'div', {
        className: classes.actions,
        children: [
          ...snapshot.actions.map((action) => this.#createButton(action, snapshot)),
          snapshot.running === 'command' && this.#createCancelButton(),
          look === 'settings' &&
            this.#options.openErrorLogs &&
            createButton(doc, {
              className: classes.button,
              label: ORCHESTRATOR_SERVICE_CARD_TEXT.logs,
              signal: this.signal,
              onClick: this.#options.openErrorLogs,
            }),
        ],
      }),
      this.#help,
    ]);
  }

  /** The graph the Orchestrator works with now, and the other open ones to change to. */
  #graphChoice({ windows, running }: OrchestratorServiceSnapshot): HTMLElement | null {
    if (windows.length === 0) return null;

    const { doc, look, service } = this.#options;
    const classes = ORCHESTRATOR_SERVICE_LOOK[look];
    const select = createElement(doc, 'select', {
      children: windows.map((window) =>
        createElement(doc, 'option', { text: windowText(window), attributes: { value: window.id } }),
      ),
    });
    select.value = windows.find(({ isConnected }) => isConnected)?.id ?? '';
    select.disabled = running !== null || windows.length === 1;
    select.addEventListener('change', () => void service.useWindow(select.value), { signal: this.signal });
    const hint =
      windows.length === 1 ? ORCHESTRATOR_SERVICE_CARD_TEXT.oneGraph : ORCHESTRATOR_SERVICE_CARD_TEXT.manyGraphs;
    return createElement(doc, 'div', {
      className: classes.graph,
      children: [
        createElement(doc, 'label', {
          children: [createElement(doc, 'span', { text: ORCHESTRATOR_SERVICE_CARD_TEXT.graph }), select],
        }),
        createElement(doc, 'div', { className: classes.hint, text: hint }),
      ],
    });
  }

  #createButton(
    action: OrchestratorServiceAction,
    { actions, running }: OrchestratorServiceSnapshot,
  ): HTMLButtonElement {
    const { doc, look } = this.#options;
    const classes = ORCHESTRATOR_SERVICE_LOOK[look];
    let className: string = classes.button;
    if (action === 'reinstall' && look === 'panel') className = ORCHESTRATOR_SERVICE_LOOK.panel.reinstall;
    else if (actions[0] === action && action !== 'reinstall') className = classes.mainButton;

    return createButton(doc, {
      className,
      label: ORCHESTRATOR_SERVICE_CARD_TEXT.label[action],
      disabled: running !== null,
      signal: this.signal,
      onClick: () => this.#run(action),
    });
  }

  #createCancelButton(): HTMLButtonElement {
    const { doc, look, service } = this.#options;
    return createButton(doc, {
      className: ORCHESTRATOR_SERVICE_LOOK[look].button,
      label: ORCHESTRATOR_SERVICE_CARD_TEXT.cancel,
      signal: this.signal,
      onClick: () => service.cancel(),
    });
  }

  #run(action: OrchestratorServiceAction): void {
    const { doc, service } = this.#options;
    const question = action === 'uninstall' ? ORCHESTRATOR_SERVICE_CARD_TEXT.confirmUninstall : null;
    if (question !== null && !doc.defaultView?.confirm(question)) return;

    void service.run(action);
  }
}

/** Puts the card under the "Orchestrator service" heading of the settings page, where this Logseq can run it. */
export function watchOrchestratorServiceSettings(
  doc: Document,
  service: OrchestratorServiceControls,
  openErrorLogs: () => void,
  setup: OrchestratorSetupCommands,
): () => void {
  const section = watchSettingsSection({
    doc,
    headingKey: ORCHESTRATOR_SERVICE_KEY,
    identity: alwaysShown,
    create: () => new OrchestratorServiceCard({ doc, service, look: 'settings', openErrorLogs, setup }),
  });
  return () => section.stop();
}

function serviceStatus(snapshot: OrchestratorServiceSnapshot, outdated: boolean) {
  return outdated && !snapshot.running && snapshot.version
    ? ORCHESTRATOR_SERVICE_CARD_TEXT.updateAvailable(
        ORCHESTRATOR_SERVICE_CARD_TEXT.withVersion(connectionText(snapshot), snapshot.version),
        ORCHESTRATOR_VERSION,
      )
    : stateText(snapshot);
}
