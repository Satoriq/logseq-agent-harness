import { updateElement } from '../../shared/dom/element.ts';
import { InstructionsEditor } from './instructions-editor.ts';
import type { PanelDeps } from './types.ts';

type InstructionsPageOptions = {
  workspaceRoot: HTMLElement;
  /** Marks the sidebar's entry while the page is open. */
  markOpen: (isOpen: boolean) => void;
  onClosed: () => void;
};

/** Your instructions, shown in place of the chat. */
export class InstructionsPage {
  readonly #dependencies: Pick<PanelDeps, 'doc' | 'bridge' | 'editor'>;
  readonly #options: InstructionsPageOptions;
  #editor: InstructionsEditor | null = null;

  constructor(dependencies: Pick<PanelDeps, 'doc' | 'bridge' | 'editor'>, options: InstructionsPageOptions) {
    this.#dependencies = dependencies;
    this.#options = options;
  }

  get isOpen(): boolean {
    return this.#editor !== null;
  }

  destroy(): void {
    this.#editor?.destroy();
  }

  async openRules(): Promise<void> {
    if (!this.#editor) await this.toggle();

    this.#editor?.showRules();
  }

  async toggle(): Promise<void> {
    if (this.#editor) {
      this.#editor.close();
      return;
    }

    const { doc, bridge, editor } = this.#dependencies;
    const page = new InstructionsEditor({ doc, bridge, editor, onClosed: () => this.#closed() });
    this.#editor = page;
    this.#options.markOpen(true);
    updateElement(this.#options.workspaceRoot, { hidden: true });
    this.#options.workspaceRoot.after(page.root);
    await page.load();
  }

  #closed(): void {
    this.#editor = null;
    this.#options.markOpen(false);
    updateElement(this.#options.workspaceRoot, { hidden: false });
    this.#options.onClosed();
  }
}
