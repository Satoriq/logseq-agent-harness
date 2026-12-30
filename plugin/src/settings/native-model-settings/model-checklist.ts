import { createButton } from '../../shared/dom/buttons.ts';
import { Component } from '../../shared/dom/component.ts';
import { createElement, DOM_ATTRIBUTE, setChildren } from '../../shared/dom/element.ts';
import { listen } from '../../shared/dom/events.ts';
import { LiveStatus } from '../settings-section/live-status.ts';
import { localModelBoxId, NATIVE_MODEL_CLASS, NATIVE_MODEL_TEXT } from './native-model-settings-constants.ts';
import { formatBytes, localModelView } from './native-model-status.ts';
import type { LocalModelActions } from './native-model-status.ts';
import type { LocalModelInfo, LocalModelState, ModelInstaller } from './types.ts';

type LocalModelButtons = Readonly<Record<Exclude<LocalModelActions, 'none'>, readonly HTMLButtonElement[]>>;

type LocalModelRowOptions = {
  model: LocalModelInfo;
  settings: ModelInstaller;
  signal: AbortSignal;
};

/**
 * One model: ticking downloads it (each file checked against its pinned SHA-256); unticking asks first,
 * because deleting means downloading again later.
 */
class LocalModelRow {
  readonly root: HTMLElement;
  readonly #model: LocalModelInfo;
  readonly #box: HTMLInputElement;
  readonly #status: LiveStatus;
  readonly #actions: HTMLElement;
  readonly #buttons: LocalModelButtons;
  #shownActions: LocalModelActions | null = null;
  #current: LocalModelState = { state: 'missing' };
  #isConfirming = false;

  constructor(doc: Document, options: LocalModelRowOptions) {
    const { model, settings, signal } = options;
    this.#model = model;
    const boxId = localModelBoxId(model.id);
    this.#box = createElement(doc, 'input', {
      className: NATIVE_MODEL_CLASS.modelBox,
      id: boxId,
      attributes: { [DOM_ATTRIBUTE.type]: 'checkbox' },
    });
    listen({ target: this.#box, type: 'change', listener: () => this.#handleToggle(settings), signal });
    this.#status = new LiveStatus(doc, { tag: 'span', className: NATIVE_MODEL_CLASS.modelStatus });
    this.#actions = createElement(doc, 'span', { className: NATIVE_MODEL_CLASS.modelActions });
    this.#buttons = this.#createButtons(doc, options);
    this.root = createElement(doc, 'div', {
      className: NATIVE_MODEL_CLASS.model,
      children: [
        this.#box,
        createElement(doc, 'label', {
          className: NATIVE_MODEL_CLASS.modelName,
          text: model.label,
          attributes: { [DOM_ATTRIBUTE.htmlFor]: boxId },
        }),
        createElement(doc, 'span', {
          className: NATIVE_MODEL_CLASS.modelMeta,
          text: NATIVE_MODEL_TEXT.meta(formatBytes(model.bytes), model.note),
        }),
        this.#status.root,
        this.#actions,
      ],
    });
  }

  get modelId(): string {
    return this.#model.id;
  }

  paint(current: LocalModelState): void {
    this.#current = current;
    const view = localModelView(this.#model, current, this.#isConfirming);
    this.#box.checked = view.isChecked;
    this.#box.disabled = view.isDisabled;
    this.#status.show(view.status, current.state);
    if (this.#shownActions === view.actions) return;

    this.#shownActions = view.actions;
    setChildren(this.#actions, view.actions === 'none' ? [] : this.#buttons[view.actions]);
  }

  #createButtons(doc: Document, options: LocalModelRowOptions): LocalModelButtons {
    const { model, settings, signal } = options;
    const button = (label: string, className: string, onClick: () => void): HTMLButtonElement =>
      createButton(doc, { className, label, signal, onClick });
    return {
      cancel: [button(NATIVE_MODEL_TEXT.cancel, NATIVE_MODEL_CLASS.button, () => settings.cancel(model.id))],
      confirmDelete: [
        button(NATIVE_MODEL_TEXT.deleteFiles(formatBytes(model.bytes)), NATIVE_MODEL_CLASS.deleteButton, () => {
          this.#isConfirming = false;
          settings.remove(model.id);
        }),
        button(NATIVE_MODEL_TEXT.keep, NATIVE_MODEL_CLASS.button, () => {
          this.#isConfirming = false;
          this.paint(this.#current);
        }),
      ],
    };
  }

  #handleToggle(settings: ModelInstaller): void {
    if (this.#box.checked) {
      settings.install(this.#model.id);
      return;
    }

    this.#isConfirming = true;
    this.paint(this.#current);
  }
}

/** The models to tick, and what must be said about them below the list, such as their licences. */
export type ModelChecklistContent = { models: readonly LocalModelInfo[]; credits?: string };

/** Models that run on this computer, each with a box that downloads or deletes it. */
export class ModelChecklist extends Component {
  readonly #unsubscribe: () => void;

  constructor(doc: Document, settings: ModelInstaller, { models, credits }: ModelChecklistContent) {
    super(createElement(doc, 'section', { className: NATIVE_MODEL_CLASS.checklist }));
    const rows = models.map((model) => new LocalModelRow(doc, { model, settings, signal: this.signal }));
    setChildren(this.root, [
      ...rows.map((row) => row.root),
      credits !== undefined && createElement(doc, 'p', { className: NATIVE_MODEL_CLASS.credits, text: credits }),
    ]);
    this.#unsubscribe = settings.subscribeModels((states) => {
      for (const row of rows) row.paint(states.get(row.modelId) ?? { state: 'missing' });
    });
  }

  override destroy(): void {
    this.#unsubscribe();
    super.destroy();
  }
}
