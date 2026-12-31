import type { MeetingRequest } from '../../../core/src/contracts/project-import.ts';
import type { ChatStore } from '../chats/chat-store/index.ts';
import type { Provider } from '../providers/provider-types.ts';
import { generateMeeting } from './meeting-notes.ts';
import type { ImportResult, PickedImport } from '../../../core/src/contracts/project-import.ts';
import { PROJECT_ERROR } from '../../../core/src/projects/project-constants.ts';
import { ProjectError } from '../../../core/src/projects/project-page.ts';
import { ImportError } from '../../../core/src/import/import-types.ts';
import type { ImportedItem } from '../../../core/src/import/import-types.ts';
import { readImport } from '../../../core/src/import/read-import.ts';
import { errorMessage } from '../../../core/src/shared/errors.ts';
import { applyImport, planImport, planSummary } from '../tools/graph-write-tools/import-item.ts';
import type { ImportPlan } from '../tools/graph-write-tools/import-item.ts';
import { attachedText, importSample } from '../tools/graph-write-tools/import-tool.ts';
import type { ImportLedger } from '../tools/graph-write-tools/import-ledger.ts';
import type { WriteCall } from '../tools/graph-write-tools/approval-flow.ts';
import type { WriteToolDeps } from '../tools/graph-write-tools/index.ts';
import { userCall } from '../tools/graph-write-tools/user-call.ts';
import { markPrivatePages } from '../tools/graph-write-tools/import-pages.ts';
import { ToolInputError } from '../tools/tool-contracts/index.ts';

const PANEL_CHAT_ID = 'orchestrator';
const TOOL = 'import_files';
const FAILED = 'This file could not be imported.';

/** File imports run without a model. Only a separate Generate request sends meeting text to one. */
export class ProjectImporter {
  readonly #dependencies: WriteToolDeps;
  readonly #ledger: ImportLedger;
  /** One at a time, so that two imports don't both make the first page. */
  #queue: Promise<unknown> = Promise.resolve();

  constructor(dependencies: WriteToolDeps, ledger: ImportLedger) {
    this.#dependencies = dependencies;
    this.#ledger = ledger;
  }

  readonly #generating = new Set<string>();

  async generate(
    project: string,
    request: MeetingRequest,
    { providers, store, guidance }: { providers: Provider[]; store: ChatStore; guidance?: string },
  ) {
    const provider = providers.find(({ id }) => id === request.choice.provider);
    if (!provider) throw new ToolInputError('Choose an available Orchestrator model.');
    if (this.#generating.has(request.uuid)) throw new ToolInputError('Already generating notes for this meeting.');

    this.#generating.add(request.uuid);

    try {
      return await generateMeeting({
        guidance,
        writes: this.#dependencies,
        ledger: this.#ledger,
        project,
        request,
        provider,
        store,
      });
    } finally {
      this.#generating.delete(request.uuid);
    }
  }

  preview(project: string, file: PickedImport): Promise<ImportResult> {
    return this.#report(file, async (item) => {
      const plan = await planImport(await this.#callFor(project), item, this.#ledger);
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
    const call = await this.#callFor(project);
    for (const kind of ['meeting', 'document'] as const) await markPrivatePages(call, kind);
  }

  /** The panel can show a graph that the Orchestrator doesn't have open, even one with the same name. */
  async #callFor(project: string): Promise<WriteCall> {
    const call = await userCall(this.#dependencies, { project });
    const [page] = await call.notes.reader.byUuids([project]);
    if (!page) throw new ProjectError(PROJECT_ERROR.notOpen);

    return call;
  }

  async #write(project: string, file: PickedImport, item: ImportedItem): Promise<ImportResult> {
    const call = await this.#callFor(project);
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
      const isKnown = [ImportError, ToolInputError, ProjectError].some((known) => error instanceof known);
      const reason = isKnown ? errorMessage(error, FAILED) : `${FAILED} ${(error as Error).message}`;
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
