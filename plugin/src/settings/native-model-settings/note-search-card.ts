import { pieceSizeField } from './piece-size.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { Component } from '../../shared/dom/component.ts';
import { createElement, setChildren, updateElement } from '../../shared/dom/element.ts';
import { LiveStatus } from '../settings-section/live-status.ts';
import { NATIVE_MODEL_CLASS, NATIVE_MODEL_TEXT, NOTE_SEARCH_STEPS } from './native-model-settings-constants.ts';
import { noteSearchButtonLabel, noteSearchStepClassName } from './native-model-status.ts';
import type { NativeModelTaskStatus, NoteSearchOptions } from './types.ts';

/** The note-search (RAG) index: its build steps, live status, and Build/Reinstall buttons. */
export class NoteSearchCard extends Component {
  readonly #steps: readonly HTMLSpanElement[];
  readonly #status: LiveStatus;
  readonly #size: HTMLSelectElement;
  readonly #build: HTMLButtonElement;
  readonly #reinstall: HTMLButtonElement;
  readonly #unsubscribe: () => void;
  #previous: NativeModelTaskStatus | null = null;

  constructor(doc: Document, options: NoteSearchOptions) {
    super(createElement(doc, 'section', { className: NATIVE_MODEL_CLASS.card }));
    this.#steps = NOTE_SEARCH_STEPS.map((step, index) =>
      createElement(doc, 'span', { className: NATIVE_MODEL_CLASS.step, text: NATIVE_MODEL_TEXT.step(index + 1, step) }),
    );
    this.#status = new LiveStatus(doc, { tag: 'div', className: NATIVE_MODEL_CLASS.status });
    this.#build = createButton(doc, {
      className: NATIVE_MODEL_CLASS.primaryButton,
      label: NATIVE_MODEL_TEXT.build,
      signal: this.signal,
      onClick: () => void options.buildRag(),
    });
    this.#reinstall = createButton(doc, {
      className: NATIVE_MODEL_CLASS.button,
      label: NATIVE_MODEL_TEXT.reinstall,
      title: NATIVE_MODEL_TEXT.reinstallTitle,
      signal: this.signal,
      onClick: () => void options.reinstallRag(),
    });
    const field = pieceSizeField(doc, options, this.signal);
    this.#size = field.select;
    setChildren(this.root, [
      createElement(doc, 'p', { className: NATIVE_MODEL_CLASS.hint, text: NATIVE_MODEL_TEXT.noteSearchAbout }),
      field.root,
      createElement(doc, 'div', { className: NATIVE_MODEL_CLASS.steps, children: this.#steps }),
      this.#status.root,
      createElement(doc, 'div', { className: NATIVE_MODEL_CLASS.actions, children: [this.#build, this.#reinstall] }),
    ]);
    this.#unsubscribe = options.subscribe((status) => this.#render(status.rag));
  }

  override destroy(): void {
    this.#unsubscribe();
    super.destroy();
  }

  #render(task: NativeModelTaskStatus): void {
    const previous = this.#previous;
    this.#previous = task;
    this.#status.show(task.detail, task.state);
    if (previous?.state !== task.state || previous.phase !== task.phase) this.#renderSteps(task);

    const label = noteSearchButtonLabel(task);
    if (this.#build.textContent !== label) updateElement(this.#build, { text: label });

    const isWorking = task.state === 'working';
    this.#size.disabled = isWorking;
    if (this.#build.disabled !== isWorking) this.#build.disabled = isWorking;
    if (this.#reinstall.disabled !== isWorking) this.#reinstall.disabled = isWorking;
  }

  #renderSteps(task: NativeModelTaskStatus): void {
    NOTE_SEARCH_STEPS.forEach((step, index) => {
      const element = this.#steps[index];
      if (element) updateElement(element, { className: noteSearchStepClassName(task, step) });
    });
  }
}
