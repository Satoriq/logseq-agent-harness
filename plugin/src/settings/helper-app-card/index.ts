import { errorMessage } from '../../../../core/src/shared/errors.ts';
import type { HelperOverview, HelperSettings } from '../../../../core/src/contracts/helper-app.ts';
import { Component } from '../../shared/dom/component.ts';
import { createElement, DOM_ATTRIBUTE, setChildren, updateElement } from '../../shared/dom/element.ts';
import { createStatusLine, statusLineClassName } from '../../shared/dom/status-line.ts';
import type { StatusTone } from '../../shared/dom/status-line.ts';
import type { BridgeClient } from '../../transport/bridge-client/index.ts';
import { HELPER_APP_KEY } from '../plugin-settings-schema/index.ts';
import { alwaysShown, watchSettingsSection } from '../settings-section/index.ts';
import {
  BYTES_PER_MB,
  HELPER_APP_CLASS,
  HELPER_APP_TEXT as TEXT,
  HELPER_POLL_MS,
  OUTDATED_BRIDGE_ERROR,
} from './helper-app-card-constants.ts';
import { shortcutField } from './shortcut-field.ts';
import { helperAppView, isInstalling } from './helper-app-view.ts';
import type { HelperAppActions } from './helper-app-view.ts';

export type HelperAppCardOptions = {
  doc: Document;
  /** Null when no Bridge is configured. */
  bridge: () => BridgeClient | null;
  /** Told whether the app is installed each time the card learns it, so the panel can offer the app. */
  onInstalled?: (installed: boolean) => void;
};

type HelperClient = Pick<BridgeClient, 'helperStatus' | 'helperAction' | 'toggleHelper' | 'saveHelperSettings'>;

function loadFailure(error: unknown): string {
  return error instanceof Error && OUTDATED_BRIDGE_ERROR.test(error.message) ? TEXT.outdatedBridge : TEXT.offline;
}

/**
 * The Logseq AI app on Logseq's settings page: install it (after asking), follow the install, show or hide
 * its window, change its shortcut and start, or remove it. Everything goes through the Bridge.
 */
export class HelperAppCard extends Component {
  readonly #options: HelperAppCardOptions;
  readonly #body: HTMLDivElement;
  readonly #status: HTMLDivElement;
  readonly #shortcut: HTMLElement;
  readonly #shortcutStatus: HTMLElement;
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
    super(createElement(doc, 'section', { className: HELPER_APP_CLASS.card, children: [body, status] }));
    this.#options = options;
    this.#body = body;
    this.#status = status;
    this.#shortcut = createElement(doc, 'section', { className: HELPER_APP_CLASS.card });
    this.#shortcutStatus = createStatusLine(doc, '');
    const shortcuts = watchSettingsSection({
      doc,
      headingKey: 'headingKeys',
      identity: alwaysShown,
      create: () => ({ root: this.#shortcut, destroy: () => undefined }),
    });
    this.signal.addEventListener('abort', () => shortcuts.stop(), { once: true });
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
    const client = this.#options.bridge();
    if (!client) this.#setStatus(TEXT.noBridge, 'bad');

    return client;
  }

  #render(overview: HelperOverview): void {
    if (this.signal.aborted) return;

    this.#viewLifecycle.abort();
    this.#viewLifecycle = new AbortController();
    const context = { doc: this.#options.doc, signal: this.#viewLifecycle.signal, actions: this.#actions(overview) };
    setChildren(this.#body, helperAppView(context, overview));
    const report = overview.run.report;
    this.#shortcutStatus.replaceChildren();
    setChildren(
      this.#shortcut,
      overview.installed
        ? [
            shortcutField(context, overview.settings),
            ...(report?.shortcut === 'failed' && report.shortcutProblem
              ? [createStatusLine(context.doc, TEXT.shortcutFailed(report.shortcutProblem), 'bad')]
              : []),
            this.#shortcutStatus,
          ]
        : [],
    );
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
        this.#run(
          async (client) => {
            // Pinning can change in the app while this settings page is open.
            const latest = await client.helperStatus();
            await client.saveHelperSettings({
              ...latest.settings,
              shortcut: settings.shortcut,
              autoStart: settings.autoStart,
            });
            return client.helperStatus();
          },
          TEXT.saved,
          settings.shortcut !== overview.settings.shortcut ? this.#shortcutStatus : this.#status,
        ),
    };
  }

  #run(send: (client: HelperClient) => Promise<HelperOverview>, done = '', status: HTMLElement = this.#status): void {
    const client = this.#client();
    if (!client) return;

    send(client).then(
      (overview) => {
        this.#render(overview);
        this.#setStatus(done, 'neutral', status);
      },
      (error: unknown) => this.#setStatus(TEXT.actionFailed(errorMessage(error, '')), 'bad', status),
    );
  }

  #setStatus(text: string, tone: StatusTone = 'neutral', status: HTMLElement = this.#status): void {
    if (!this.signal.aborted) updateElement(status, { text, className: statusLineClassName(tone) });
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
