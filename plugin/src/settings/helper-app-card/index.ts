import type { OrchestratorSetupCommands } from '../../app/orchestrator-setup.ts';
import { terminalHelp } from '../terminal-help.ts';
import { errorMessage } from '../../../../core/src/shared/errors.ts';
import type { HelperOverview, HelperSettings } from '../../../../core/src/contracts/helper-app.ts';
import { Component } from '../../shared/dom/component.ts';
import { createElement, DOM_ATTRIBUTE, setChildren, updateElement } from '../../shared/dom/element.ts';
import { statusLineClassName } from '../../shared/dom/status-line.ts';
import type { StatusTone } from '../../shared/dom/status-line.ts';
import type { OrchestratorClient } from '../../transport/orchestrator-client/index.ts';
import { HELPER_APP_KEY } from '../plugin-settings-schema/index.ts';
import { alwaysShown, watchSettingsSection } from '../settings-section/index.ts';
import {
  BYTES_PER_MB,
  HELPER_APP_CLASS,
  HELPER_APP_TEXT as TEXT,
  HELPER_POLL_MS,
  OUTDATED_ORCHESTRATOR_ERROR,
} from './helper-app-card-constants.ts';
import { helperAppView, isInstalling } from './helper-app-view.ts';
import type { HelperAppActions } from './helper-app-view.ts';

export type HelperAppCardOptions = {
  doc: Document;
  setup?: OrchestratorSetupCommands;
  /** Null when no Orchestrator is configured. */
  orchestrator: () => OrchestratorClient | null;
  /** Told whether the app is installed each time the card learns it, so the panel can offer the app. */
  onInstalled?: (installed: boolean) => void;
};

type HelperClient = Pick<OrchestratorClient, 'helperStatus' | 'helperAction' | 'toggleHelper' | 'saveHelperSettings'>;

function loadFailure(error: unknown): string {
  return error instanceof Error && OUTDATED_ORCHESTRATOR_ERROR.test(error.message)
    ? TEXT.outdatedOrchestrator
    : TEXT.offline;
}

/**
 * The Logseq AI app on Logseq's settings page: install it (after asking), follow the install, show or hide
 * its window, change whether it starts with the Orchestrator, or remove it. Everything goes through the Orchestrator.
 */
export class HelperAppCard extends Component {
  readonly #options: HelperAppCardOptions;
  readonly #body: HTMLDivElement;
  readonly #status: HTMLDivElement;
  #pollTimer: ReturnType<typeof setTimeout> | undefined;
  /** Rebuilt with every render, so the old fields' listeners go with them. */
  #viewLifecycle = new AbortController();

  constructor(options: HelperAppCardOptions) {
    const { doc } = options;
    const body = createElement(doc, 'div', { className: HELPER_APP_CLASS.body });
    const status = createElement(doc, 'div', {
      className: statusLineClassName('neutral'),
      attributes: { [DOM_ATTRIBUTE.role]: 'status', [DOM_ATTRIBUTE.ariaLive]: 'polite' },
    });
    super(
      createElement(doc, 'section', {
        className: HELPER_APP_CLASS.card,
        children: [body, options.setup && terminalHelp(doc, options.setup, 'helper'), status],
      }),
    );
    this.#options = options;
    this.#body = body;
    this.#status = status;
    void this.#load();
  }

  override destroy(): void {
    clearTimeout(this.#pollTimer);
    this.#viewLifecycle.abort();
    super.destroy();
  }

  async #load(): Promise<void> {
    const client = this.#client();
    if (!client) return;

    try {
      this.#render(await client.helperStatus());
    } catch (error) {
      this.#setStatus(loadFailure(error), 'bad');
    }
  }

  #client(): HelperClient | null {
    const client = this.#options.orchestrator();
    if (!client) this.#setStatus(TEXT.noOrchestrator, 'bad');

    return client;
  }

  #render(overview: HelperOverview): void {
    if (this.signal.aborted) return;

    this.#viewLifecycle.abort();
    this.#viewLifecycle = new AbortController();
    const context = { doc: this.#options.doc, signal: this.#viewLifecycle.signal, actions: this.#actions(overview) };
    setChildren(this.#body, helperAppView(context, overview));
    this.#options.onInstalled?.(overview.installed);
    clearTimeout(this.#pollTimer);
    // An install takes minutes; its progress is asked for until it ends.
    if (isInstalling(overview)) this.#pollTimer = setTimeout(() => void this.#load(), HELPER_POLL_MS);
  }

  #actions(overview: HelperOverview): HelperAppActions {
    const ask = (question: string) => this.#options.doc.defaultView?.confirm(question) === true;
    const megabytes = Math.round(overview.downloadBytes / BYTES_PER_MB);
    return {
      install: () => {
        const question = TEXT.confirmInstall(overview.pinnedVersion, megabytes);
        if (ask(question)) this.#run((client) => client.helperAction('install'));
      },
      remove: () => {
        if (ask(TEXT.confirmRemove)) this.#run((client) => client.helperAction('remove'));
      },
      toggle: () =>
        this.#run(async (client) => {
          await client.toggleHelper();
          return client.helperStatus();
        }),
      save: (settings: HelperSettings) =>
        this.#run(async (client) => {
          // Pinning can change in the app while this settings page is open.
          const latest = await client.helperStatus();
          await client.saveHelperSettings({
            ...latest.settings,
            autoStart: settings.autoStart,
          });
          return client.helperStatus();
        }, TEXT.saved),
    };
  }

  #run(send: (client: HelperClient) => Promise<HelperOverview>, done = ''): void {
    const client = this.#client();
    if (!client) return;

    send(client).then(
      (overview) => {
        this.#render(overview);
        this.#setStatus(done);
      },
      (error: unknown) => this.#setStatus(TEXT.actionFailed(errorMessage(error, '')), 'bad'),
    );
  }

  #setStatus(text: string, tone: StatusTone = 'neutral'): void {
    if (!this.signal.aborted) updateElement(this.#status, { text, className: statusLineClassName(tone) });
  }
}

/** Mounts the card under the "Logseq AI app" heading whenever the settings page shows. */
export function watchHelperAppSettings(options: HelperAppCardOptions): () => void {
  const section = watchSettingsSection({
    doc: options.doc,
    headingKey: HELPER_APP_KEY,
    identity: alwaysShown,
    create: () => new HelperAppCard(options),
  });
  return () => section.stop();
}
