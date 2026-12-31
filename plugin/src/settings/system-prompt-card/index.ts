import { SYSTEM_PROMPT_IDS, SYSTEM_PROMPT_NAMES } from '../../../../core/src/contracts/system-prompts.ts';
import type { SystemPromptId } from '../../../../core/src/contracts/system-prompts.ts';
import { errorMessage } from '../../../../core/src/shared/errors.ts';
import { readPrompt } from '../../chat/mode-prompt.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { Component } from '../../shared/dom/component.ts';
import { createElement, DOM_ATTRIBUTE, updateElement } from '../../shared/dom/element.ts';
import { statusLineClassName } from '../../shared/dom/status-line.ts';
import type { StatusTone } from '../../shared/dom/status-line.ts';
import type { OrchestratorClient } from '../../transport/orchestrator-client/index.ts';
import { SYSTEM_PROMPT_KEY } from '../plugin-settings-schema/index.ts';
import { alwaysShown, watchSettingsSection } from '../settings-section/index.ts';
import {
  RETRY_MS,
  SYSTEM_PROMPT_ABOUT,
  SYSTEM_PROMPT_CLASS,
  SYSTEM_PROMPT_RADIO_NAME,
  SYSTEM_PROMPT_TEXT as TEXT,
} from './system-prompt-card-constants.ts';

export type SystemPromptCardOptions = {
  doc: Document;
  /** Null when no Orchestrator is configured. */
  orchestrator: () => Pick<OrchestratorClient, 'settings' | 'saveSystemPrompt' | 'instructions'> | null;
  /** The choice to show until the Orchestrator answers. */
  lastChosen?: SystemPromptId | null;
  /** Hears each choice that the Orchestrator confirmed. */
  onConfirmed?: (chosen: SystemPromptId) => void;
};

/**
 * The system prompts on Logseq's settings page: pick one, and read the whole text of the one in use. The Orchestrator
 * keeps the choice, because it builds what is sent to the models.
 */
export class SystemPromptCard extends Component {
  readonly #options: SystemPromptCardOptions;
  readonly #radios: ReadonlyMap<SystemPromptId, HTMLInputElement>;
  readonly #body: HTMLElement;
  readonly #choices: HTMLFieldSetElement;
  readonly #read: HTMLButtonElement;
  readonly #status: HTMLElement;
  #retryTimer: ReturnType<typeof setTimeout> | undefined;
  /** What the Orchestrator last said is in use. */
  #chosen: SystemPromptId | null;

  constructor(options: SystemPromptCardOptions) {
    const { doc } = options;
    const body = createElement(doc, 'div');
    const status = createElement(doc, 'div', {
      className: statusLineClassName('neutral'),
      attributes: { [DOM_ATTRIBUTE.role]: 'status' },
    });
    super(createElement(doc, 'section', { className: SYSTEM_PROMPT_CLASS.card, children: [body, status] }));
    this.#options = options;
    this.#chosen = options.lastChosen ?? null;
    this.#body = body;
    this.#status = status;
    this.#radios = new Map(SYSTEM_PROMPT_IDS.map((id) => [id, this.#createRadio(id)]));
    this.#choices = createElement(doc, 'fieldset', {
      className: SYSTEM_PROMPT_CLASS.choices,
      attributes: { [DOM_ATTRIBUTE.ariaLabel]: TEXT.group },
      children: [...this.#radios].map(([id, radio]) => createChoice(doc, id, radio)),
    });
    // The whole card shows at once, so the page doesn't move when the Orchestrator answers. Until then it can't be changed.
    this.#choices.disabled = true;
    this.#markChosen();
    this.#read = createButton(doc, {
      className: SYSTEM_PROMPT_CLASS.button,
      label: TEXT.read,
      title: TEXT.readTitle,
      onClick: () => void this.#openPrompt(),
      signal: this.signal,
    });
    body.append(this.#choices, this.#read);
    void this.#load();
  }

  override destroy(): void {
    clearTimeout(this.#retryTimer);
    super.destroy();
  }

  #createRadio(id: SystemPromptId): HTMLInputElement {
    const radio = createElement(this.#options.doc, 'input', {
      className: SYSTEM_PROMPT_CLASS.radio,
      attributes: { [DOM_ATTRIBUTE.type]: 'radio', name: SYSTEM_PROMPT_RADIO_NAME, [DOM_ATTRIBUTE.value]: id },
    });
    radio.addEventListener('change', () => void this.#choose(id), { signal: this.signal });
    return radio;
  }

  async #load(): Promise<void> {
    const orchestrator = this.#options.orchestrator();

    if (!orchestrator) {
      this.#showProblem(TEXT.noOrchestrator);
      return;
    }

    try {
      const { systemPrompt } = await orchestrator.settings();
      if (systemPrompt) this.#confirm(systemPrompt, '');
      else this.#showProblem(TEXT.outdatedOrchestrator);
    } catch {
      this.#showProblem(TEXT.offlineOrchestrator);
    }
  }

  async #choose(id: SystemPromptId): Promise<void> {
    const orchestrator = this.#options.orchestrator();
    if (!orchestrator) return;

    // A locked radio button loses the focus, and the arrow keys with it.
    const hadFocus = this.#choices.contains(this.#options.doc.activeElement);
    this.#setBusy(true);
    this.#setStatus(TEXT.saving);

    try {
      const { systemPrompt } = await orchestrator.saveSystemPrompt(id);
      this.#confirm(systemPrompt ?? id, TEXT.saved);
    } catch (error) {
      this.#show(this.#chosen, TEXT.saveFailed(errorMessage(error, TEXT.noAnswer)), 'bad');
    }

    if (hadFocus && this.#chosen) this.#radios.get(this.#chosen)?.focus();
  }

  /** The text comes from the Orchestrator at the click, so an edit made in the panel shows too. */
  async #openPrompt(): Promise<void> {
    const orchestrator = this.#options.orchestrator();
    if (!orchestrator) return;

    try {
      const { rules, rulesEdited, systemPrompt } = await orchestrator.instructions();
      if (this.signal.aborted || !systemPrompt) return;

      const title = TEXT.dialogTitle(SYSTEM_PROMPT_NAMES[systemPrompt], rulesEdited);
      readPrompt(this.#options.doc, { title, hint: TEXT.editHint, text: rules });
      this.#setStatus('');
    } catch (error) {
      this.#setStatus(TEXT.readFailed(errorMessage(error, TEXT.noAnswer)), 'bad');
    }
  }

  #confirm(chosen: SystemPromptId, status: string): void {
    this.#options.onConfirmed?.(chosen);
    this.#show(chosen, status);
  }

  #markChosen(): void {
    for (const [id, radio] of this.#radios) radio.checked = id === this.#chosen;
  }

  #show(chosen: SystemPromptId | null, status: string, tone: StatusTone = 'neutral'): void {
    if (this.signal.aborted) return;

    this.#chosen = chosen;
    this.#markChosen();
    this.#setBusy(false);
    updateElement(this.#body, { hidden: false });
    this.#setStatus(status, tone);
  }

  /** Without an answer the choices could show one that isn't in use, so they are hidden until the Orchestrator answers. */
  #showProblem(text: string): void {
    if (this.signal.aborted) return;

    updateElement(this.#body, { hidden: true });
    this.#setStatus(text);
    clearTimeout(this.#retryTimer);
    this.#retryTimer = setTimeout(() => void this.#load(), RETRY_MS);
  }

  #setBusy(isBusy: boolean): void {
    this.#choices.disabled = isBusy;
    this.#read.disabled = isBusy;
  }

  #setStatus(text: string, tone: StatusTone = 'neutral'): void {
    updateElement(this.#status, { text, className: statusLineClassName(tone) });
  }
}

function createChoice(doc: Document, id: SystemPromptId, radio: HTMLInputElement): HTMLElement {
  return createElement(doc, 'label', {
    className: SYSTEM_PROMPT_CLASS.choice,
    children: [
      radio,
      createElement(doc, 'span', { className: SYSTEM_PROMPT_CLASS.name, text: SYSTEM_PROMPT_NAMES[id] }),
      createElement(doc, 'span', { className: SYSTEM_PROMPT_CLASS.about, text: SYSTEM_PROMPT_ABOUT[id] }),
    ],
  });
}

/** Mounts the card under the "System prompt" heading whenever the settings page shows. */
export function watchSystemPromptSettings(options: SystemPromptCardOptions): () => void {
  let lastChosen: SystemPromptId | null = null;
  const section = watchSettingsSection({
    doc: options.doc,
    headingKey: SYSTEM_PROMPT_KEY,
    identity: alwaysShown,
    create: () =>
      new SystemPromptCard({
        ...options,
        lastChosen,
        onConfirmed: (chosen) => {
          lastChosen = chosen;
        },
      }),
  });
  return () => section.stop();
}
