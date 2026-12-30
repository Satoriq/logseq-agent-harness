import { BRIDGE_VERSION } from '../../../../core/src/contracts/bridge-version.ts';
import type {
  BridgeServiceAction,
  BridgeServiceControls,
  BridgeServiceSnapshot,
  BridgeSetupCommand,
  WindowChoice,
} from '../../app/bridge-service/types.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { Component } from '../../shared/dom/component.ts';
import { createElement, DOM_ATTRIBUTE, setChildren } from '../../shared/dom/element.ts';
import { createStatusLine, serviceHeading } from '../../shared/dom/status-line.ts';
import { BRIDGE_SERVICE_KEY } from '../plugin-settings-schema/index.ts';
import { alwaysShown, watchSettingsSection } from '../settings-section/index.ts';
import { BRIDGE_SERVICE_CARD_TEXT, BRIDGE_SERVICE_LOOK } from './bridge-service-card-constants.ts';

export type BridgeServiceCardOptions = {
  doc: Document;
  service: BridgeServiceControls;
  look: keyof typeof BRIDGE_SERVICE_LOOK;
  /** Off where the place around the card already names it. */
  hasTitle?: boolean;
  openErrorLogs?: () => void;
};

/** A Bridge in a Terminal window has no Reinstall button, so it keeps its own words. */
function needsReinstall({ state, isOutdated }: BridgeServiceSnapshot): boolean {
  return (state === 'running' || state === 'session') && isOutdated;
}

function online({ state, running }: BridgeServiceSnapshot): true | undefined {
  if (running) return undefined;

  return state === 'running' || state === 'manual' || state === 'session' ? true : undefined;
}

function connectionText({ state, otherWindow }: BridgeServiceSnapshot): string {
  return state === 'elsewhere' && otherWindow?.graph
    ? BRIDGE_SERVICE_CARD_TEXT.otherWindow(otherWindow.graph)
    : BRIDGE_SERVICE_CARD_TEXT.state[state];
}

function windowText({ graph, isHere }: WindowChoice): string {
  return isHere ? BRIDGE_SERVICE_CARD_TEXT.graphHere(graph) : BRIDGE_SERVICE_CARD_TEXT.graphElsewhere(graph);
}

function stateText(snapshot: BridgeServiceSnapshot): string {
  const { version, running } = snapshot;
  if (running) return BRIDGE_SERVICE_CARD_TEXT.progress[running];

  const text = needsReinstall(snapshot) ? BRIDGE_SERVICE_CARD_TEXT.outdatedState : connectionText(snapshot);
  return version === null ? text : BRIDGE_SERVICE_CARD_TEXT.withVersion(text, version);
}

/** On Linux a Bridge that runs and is connected does it itself; the rest opens the setup link. */
function progressHint({ state, running }: BridgeServiceSnapshot, { platform, terminal }: BridgeSetupCommand): string {
  if (running === 'command') return BRIDGE_SERVICE_CARD_TEXT.commandProgress(terminal);

  const doesItself = state === 'running' || state === 'manual' || running === 'connect';
  return platform === 'linux' && !doesItself
    ? BRIDGE_SERVICE_CARD_TEXT.linkHint
    : BRIDGE_SERVICE_CARD_TEXT.progressHint;
}

function hintText(snapshot: BridgeServiceSnapshot, command: BridgeSetupCommand): string {
  const { state, running } = snapshot;
  if (running && snapshot.inTerminal) return BRIDGE_SERVICE_CARD_TEXT.fallbackHint;
  if (running) return progressHint(snapshot, command);
  if (needsReinstall(snapshot)) return BRIDGE_SERVICE_CARD_TEXT.outdatedHint;

  const isElsewhere = state === 'manual' && command.platform !== 'macos';
  return isElsewhere ? BRIDGE_SERVICE_CARD_TEXT.manualHintElsewhere : BRIDGE_SERVICE_CARD_TEXT.hint[state];
}

/** Says whether the Bridge is installed and on, with only the buttons that make sense now. */
export class BridgeServiceCard extends Component {
  readonly #options: BridgeServiceCardOptions;
  readonly #unsubscribe: () => void;
  #shown = '';

  constructor(options: BridgeServiceCardOptions) {
    super(
      createElement(options.doc, 'section', {
        className: BRIDGE_SERVICE_LOOK[options.look].card,
        attributes: { [DOM_ATTRIBUTE.ariaLabel]: BRIDGE_SERVICE_CARD_TEXT.title, [DOM_ATTRIBUTE.ariaLive]: 'polite' },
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

  #render(snapshot: BridgeServiceSnapshot): void {
    // The state is checked regularly. The same one again would close a list that the user has open.
    const shown = JSON.stringify([snapshot, this.#options.service.setupCommand]);
    if (shown === this.#shown) return;

    this.#shown = shown;
    const { doc, look, hasTitle, service } = this.#options;
    const classes = BRIDGE_SERVICE_LOOK[look];
    const outdated = look === 'settings' && snapshot.isOutdated;
    this.root.classList.toggle(BRIDGE_SERVICE_LOOK.settings.outdated, outdated);
    const status = outdated && !snapshot.running && snapshot.version
      ? BRIDGE_SERVICE_CARD_TEXT.updateAvailable(
          BRIDGE_SERVICE_CARD_TEXT.withVersion(connectionText(snapshot), snapshot.version),
          BRIDGE_VERSION,
        )
      : stateText(snapshot);
    setChildren(this.root, [
      hasTitle && serviceHeading(doc, BRIDGE_SERVICE_CARD_TEXT.title, online(snapshot)),
      createElement(doc, 'div', { className: classes.state, text: status }),
      createElement(doc, 'div', { className: classes.hint, text: hintText(snapshot, service.setupCommand) }),
      this.#graphChoice(snapshot),
      look === 'settings' &&
        createElement(doc, 'a', {
          text: BRIDGE_SERVICE_CARD_TEXT.help,
          attributes: { href: BRIDGE_SERVICE_CARD_TEXT.helpUrl, target: '_blank', rel: 'noopener noreferrer' },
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
              label: BRIDGE_SERVICE_CARD_TEXT.logs,
              signal: this.signal,
              onClick: this.#options.openErrorLogs,
            }),
        ],
      }),
    ]);
  }

  /** The graph the Bridge works with now, and the other open ones to change to. */
  #graphChoice({ windows, running }: BridgeServiceSnapshot): HTMLElement | null {
    if (windows.length === 0) return null;

    const { doc, look, service } = this.#options;
    const classes = BRIDGE_SERVICE_LOOK[look];
    const select = createElement(doc, 'select', {
      children: windows.map((window) =>
        createElement(doc, 'option', { text: windowText(window), attributes: { value: window.id } }),
      ),
    });
    select.value = windows.find(({ isConnected }) => isConnected)?.id ?? '';
    select.disabled = running !== null || windows.length === 1;
    select.addEventListener('change', () => void service.useWindow(select.value), { signal: this.signal });
    const hint = windows.length === 1 ? BRIDGE_SERVICE_CARD_TEXT.oneGraph : BRIDGE_SERVICE_CARD_TEXT.manyGraphs;
    return createElement(doc, 'div', {
      className: classes.graph,
      children: [
        createElement(doc, 'label', {
          children: [createElement(doc, 'span', { text: BRIDGE_SERVICE_CARD_TEXT.graph }), select],
        }),
        createElement(doc, 'div', { className: classes.hint, text: hint }),
      ],
    });
  }

  #createButton(action: BridgeServiceAction, { actions, running }: BridgeServiceSnapshot): HTMLButtonElement {
    const { doc, look } = this.#options;
    const classes = BRIDGE_SERVICE_LOOK[look];
    let className: string = classes.button;
    if (action === 'reinstall' && look === 'panel') className = BRIDGE_SERVICE_LOOK.panel.reinstall;
    else if (actions[0] === action && action !== 'reinstall') className = classes.mainButton;

    return createButton(doc, {
      className,
      label: BRIDGE_SERVICE_CARD_TEXT.label[action],
      disabled: running !== null,
      signal: this.signal,
      onClick: () => this.#run(action),
    });
  }

  #createCancelButton(): HTMLButtonElement {
    const { doc, look, service } = this.#options;
    return createButton(doc, {
      className: BRIDGE_SERVICE_LOOK[look].button,
      label: BRIDGE_SERVICE_CARD_TEXT.cancel,
      signal: this.signal,
      onClick: () => service.cancel(),
    });
  }

  #run(action: BridgeServiceAction): void {
    const { doc, service } = this.#options;
    const question = action === 'uninstall' ? BRIDGE_SERVICE_CARD_TEXT.confirmUninstall : null;
    if (question !== null && !doc.defaultView?.confirm(question)) return;

    void service.run(action);
  }
}

/** Puts the card under the "Bridge service" heading of the settings page, where this Logseq can run it. */
export function watchBridgeServiceSettings(
  doc: Document,
  service: BridgeServiceControls,
  openErrorLogs: () => void,
): () => void {
  const section = watchSettingsSection({
    doc,
    headingKey: BRIDGE_SERVICE_KEY,
    identity: alwaysShown,
    create: () => new BridgeServiceCard({ doc, service, look: 'settings', openErrorLogs }),
  });
  return () => section.stop();
}
