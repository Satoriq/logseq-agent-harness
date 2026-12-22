import { MAX_IMPORT_FILES } from '../../../../core/src/contracts/project-import.ts';
import type { ImportResult, PickedImport } from '../../../../core/src/contracts/project-import.ts';
import type { ProjectSummary } from '../../../../core/src/contracts/projects.ts';
import type { ImportKind } from '../../../../core/src/import/import-types.ts';
import { errorMessage } from '../../../../core/src/shared/errors.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, setChildren } from '../../shared/dom/element.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import { ModalDialog } from '../../shared/modal-dialog/index.ts';
import { closeMenu } from '../../shared/popup-menu/index.ts';
import { settingsChoice } from '../settings-field.ts';
import { chooseFiles, readPicked } from './picked-files.ts';
import { IMPORT_CLASS, IMPORT_KEY, IMPORT_KIND, IMPORT_STATE, IMPORT_TEXT } from './project-import-dialog-constants.ts';

/** Both need a running Bridge: it reads the files and writes to the graph. */
export type ProjectImportPort = {
  /** Without `apply` it only says what would happen. */
  importFile: (project: string, file: PickedImport, apply: boolean) => Promise<ImportResult>;
  /** Marks the pages of a part that the user made private, so that cloud models can't read them. */
  markPrivate: (project: string) => Promise<unknown>;
};

export type ProjectImportDialogOptions = {
  doc: Document;
  host: HTMLElement;
  project: ProjectSummary;
  port: ProjectImportPort;
  /** Puts a question into the text box. */
  ask: (text: string) => void;
};

type Row = { file: PickedImport; result: ImportResult; isDone: boolean };

const KINDS = Object.entries(IMPORT_KIND) as [ImportKind, string][];

/** Files the user brings into a project. It shows what each one adds, and writes only after the second click. */
class ProjectImportDialog {
  readonly #options: ProjectImportDialogOptions;
  readonly #modal: ModalDialog;
  #kind: ImportKind = 'meeting';
  #rows: Row[] = [];
  #isWorking = false;

  constructor(options: ProjectImportDialogOptions) {
    const title = IMPORT_TEXT.title(options.project.name);
    this.#options = options;
    this.#modal = new ModalDialog({
      ...{ document: options.doc, host: options.host, label: title, title },
      ...{ closeTitle: IMPORT_TEXT.close, instanceKey: IMPORT_KEY, onClose: closeMenu },
    });
  }

  open(): void {
    this.#render();
    this.#modal.open();
  }

  #render(notice?: HTMLElement): void {
    if (this.#modal.isClosed) return;

    const { doc } = this.#options;
    setChildren(this.#modal.body, [
      this.#hint(IMPORT_TEXT.about),
      this.#hint(IMPORT_TEXT.inert),
      settingsChoice(doc, {
        ...{ label: IMPORT_TEXT.kind, hint: IMPORT_TEXT.kindHint, shown: IMPORT_KIND[this.#kind], value: this.#kind },
        rows: () =>
          KINDS.map(([kind, label]) => ({
            ...{ kind: 'item', label, checked: kind === this.#kind },
            pick: () => this.#chooseKind(kind),
          })),
      }),
      this.#rows.length > 0 &&
        createElement(doc, 'div', {
          className: IMPORT_CLASS.files,
          children: this.#rows.map((row) => this.#fileRow(row)),
        }),
      notice,
    ]);
    setChildren(this.#modal.actions, this.#isWorking ? [] : this.#buttons());
  }

  #chooseKind(kind: ImportKind): void {
    this.#kind = kind;
    // What was read before was read as the other kind.
    this.#rows = [];
    this.#render();
  }

  #fileRow({ result, isDone }: Row): HTMLElement {
    const { doc } = this.#options;
    const isAskable = isDone && result.uuid !== null && this.#kind === 'meeting';
    return createElement(doc, 'div', {
      className: IMPORT_CLASS.file,
      children: [
        createElement(doc, 'strong', { className: IMPORT_CLASS.name, text: result.title }),
        createStatusLine(doc, stateText(result, isDone), result.state === 'failed' ? 'bad' : 'neutral'),
        !isDone && result.sample !== '' && result.state !== 'same'
          ? createElement(doc, 'pre', { className: IMPORT_CLASS.sample, text: result.sample })
          : null,
        isAskable ? this.#askButton(result.uuid as string) : null,
      ],
    });
  }

  #askButton(uuid: string): HTMLButtonElement {
    return createButton(this.#options.doc, {
      ...{ className: IMPORT_CLASS.secondaryButton, label: IMPORT_TEXT.ask, title: IMPORT_TEXT.askTitle },
      signal: this.#modal.lifecycleSignal,
      onClick: () => {
        this.#modal.close();
        this.#options.ask(IMPORT_TEXT.question(uuid));
      },
    });
  }

  get #waiting(): Row[] {
    return this.#rows.filter(({ result, isDone }) => !isDone && (result.state === 'new' || result.state === 'changed'));
  }

  #buttons(): HTMLButtonElement[] {
    const { doc } = this.#options;
    const signal = this.#modal.lifecycleSignal;
    const { length: count } = this.#waiting;
    const choose = createButton(doc, {
      className: count > 0 ? IMPORT_CLASS.secondaryButton : IMPORT_CLASS.primaryButton,
      ...{ label: IMPORT_TEXT.choose, title: IMPORT_TEXT.chooseTitle, signal },
      onClick: () => chooseFiles(doc, (files) => void this.#read(files), signal),
    });
    if (count === 0) return [choose];

    const confirm = createButton(doc, {
      ...{ className: IMPORT_CLASS.primaryButton, label: IMPORT_TEXT.confirm(count), title: IMPORT_TEXT.confirmTitle },
      signal,
      onClick: () => void this.#import(),
    });
    return [choose, confirm];
  }

  async #read(files: readonly File[]): Promise<void> {
    const { doc, port, project } = this.#options;

    if (files.length > MAX_IMPORT_FILES) {
      this.#render(createStatusLine(doc, IMPORT_TEXT.tooMany(MAX_IMPORT_FILES), 'bad'));
      return;
    }

    this.#rows = [];
    await this.#work(files, IMPORT_TEXT.reading, async (picked) => {
      const file = await readPicked(picked, this.#kind);
      this.#rows.push({ file, result: await port.importFile(project.uuid, file, false), isDone: false });
    });
  }

  async #import(): Promise<void> {
    const { port, project } = this.#options;
    await this.#work(this.#waiting, IMPORT_TEXT.importing, async (row) => {
      const result = await port.importFile(project.uuid, row.file, true);
      const done = { ...row, result, isDone: result.state !== 'failed' };
      this.#rows = this.#rows.map((shown) => (shown === row ? done : shown));
    });
  }

  /** One after another, so that the user sees how far it is and closing the window stops the rest. */
  async #work<Item>(
    items: readonly Item[],
    progress: (done: number, total: number) => string,
    run: (item: Item) => Promise<void>,
  ): Promise<void> {
    if (this.#isWorking) return;

    this.#isWorking = true;
    let failure: HTMLElement | undefined;

    try {
      for (const [index, item] of items.entries()) {
        if (this.#modal.isClosed) return;

        this.#render(createStatusLine(this.#options.doc, progress(index, items.length)));
        await run(item);
      }
    } catch (error) {
      failure = createStatusLine(this.#options.doc, errorMessage(error, IMPORT_TEXT.failed), 'bad');
    } finally {
      this.#isWorking = false;
      this.#render(failure);
    }
  }

  #hint(text: string): HTMLElement {
    return createElement(this.#options.doc, 'div', { className: IMPORT_CLASS.hint, text });
  }
}

function stateText({ state, error, page, added, removed }: ImportResult, isDone: boolean): string {
  if (state === 'failed') return error ?? IMPORT_TEXT.failed;
  if (state === 'same') return IMPORT_STATE.same;
  if (isDone) return IMPORT_STATE.done(page);

  return state === 'new' ? IMPORT_STATE.new(page, added) : IMPORT_STATE.changed(page, added, removed);
}

export function openProjectImportDialog(options: ProjectImportDialogOptions): void {
  new ProjectImportDialog(options).open();
}
