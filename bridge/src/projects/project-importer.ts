import type { ImportResult, PickedImport } from '../../../core/src/contracts/project-import.ts';
import { ImportError } from '../../../core/src/import/import-types.ts';
import type { ImportedItem } from '../../../core/src/import/import-types.ts';
import { readImport } from '../../../core/src/import/read-import.ts';
import { applyImport, planImport, planSummary } from '../tools/graph-write-tools/import-item.ts';
import type { ImportPlan } from '../tools/graph-write-tools/import-item.ts';
import { attachedText, importSample } from '../tools/graph-write-tools/import-tool.ts';
import type { ImportLedger } from '../tools/graph-write-tools/import-ledger.ts';
import type { WriteToolDeps } from '../tools/graph-write-tools/index.ts';
import { userCall } from '../tools/graph-write-tools/user-call.ts';
import { markPrivatePages } from '../tools/graph-write-tools/import-pages.ts';
import { ToolInputError } from '../tools/tool-contracts/index.ts';

const PANEL_CHAT_ID = 'bridge';
const TOOL = 'import_files';
const FAILED = 'This file could not be imported.';

/** Files that the user picks in the panel. No model is involved, so the dialog is the only question. */
export class ProjectImporter {
  readonly #dependencies: WriteToolDeps;
  readonly #ledger: ImportLedger;
  /** One at a time, so that two imports don't both make the first page. */
  #queue: Promise<unknown> = Promise.resolve();

  constructor(dependencies: WriteToolDeps, ledger: ImportLedger) {
    this.#dependencies = dependencies;
    this.#ledger = ledger;
  }

  preview(project: string, file: PickedImport): Promise<ImportResult> {
    return this.#report(file, async (item) => {
      const plan = await planImport(await userCall(this.#dependencies, { project }), item, this.#ledger);
      return resultOf(file, plan);
    });
  }

  import(project: string, file: PickedImport): Promise<ImportResult> {
    const work = (): Promise<ImportResult> => this.#report(file, (item) => this.#write(project, file, item));
    const pending = this.#queue.then(work, work);
    this.#queue = pending;
    return pending;
  }

  /** The user marked "Meetings" or "Documents" #private, and wants the same for the pages linked there. */
  async markPrivate(project: string): Promise<void> {
    const call = await userCall(this.#dependencies, { project });
    for (const kind of ['meeting', 'document'] as const) await markPrivatePages(call, kind);
  }

  async #write(project: string, file: PickedImport, item: ImportedItem): Promise<ImportResult> {
    const call = await userCall(this.#dependencies, { project });
    const plan = await planImport(call, item, this.#ledger);
    const result = resultOf(file, plan);
    if (result.state === 'same') return result;

    const { targetUuids } = await applyImport(call, plan, { ledger: this.#ledger, options: {}, isByUser: true });
    this.#dependencies.onApplied?.();
    void this.#dependencies.audit?.record({
      ...{ kind: 'write', chatId: PANEL_CHAT_ID, tool: TOOL, outcome: 'applied', targetUuids },
    });
    return { ...result, uuid: targetUuids[0] ?? null };
  }

  /** One bad file says why and doesn't stop the others. */
  async #report(file: PickedImport, run: (item: ImportedItem) => Promise<ImportResult>): Promise<ImportResult> {
    try {
      const { name, kind, text, data } = file;
      const words = data === undefined ? (text ?? '') : await attachedText({ type: 'pdf', name, data });
      return await run(readImport({ name, kind, text: words }));
    } catch (error) {
      const isKnown = error instanceof ImportError || error instanceof ToolInputError;
      const reason = isKnown ? error.message : `${FAILED} ${(error as Error).message}`;
      return {
        ...{ name: file.name, title: file.name, page: '', uuid: null, added: 0, removed: 0, sample: '' },
        ...{ state: 'failed', error: reason },
      };
    }
  }
}

function resultOf({ name }: PickedImport, plan: ImportPlan): ImportResult {
  const { added, removed, isSame } = planSummary(plan);
  const changed = plan.stored ? 'changed' : 'new';
  return {
    ...{ name, title: plan.item.title, page: plan.pageTitle, uuid: plan.stored?.uuid ?? null, added, removed },
    state: isSame ? 'same' : changed,
    sample: importSample(plan),
  };
}
