import { chmod, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildGraph } from '../../../orchestrator/src/application/orchestrator-runtime/graph-factory.ts';
import {
  defaultConfig,
  mergeConfig,
} from '../../../orchestrator/src/configuration/orchestrator-configuration/index.ts';
import { toolBudget } from '../../../orchestrator/src/providers/cli-budget.ts';
import { PanelNoteSearch, searchKnowledgeTool } from '../../../orchestrator/src/rag/panel-note-search.ts';
import type { PanelChannel } from '../../../orchestrator/src/rag/panel-note-search.ts';
import { NoteSources } from '../../../orchestrator/src/rag/note-sources.ts';
import { ORCHESTRATOR_EVENT } from '../../../core/src/contracts/orchestrator-events.ts';
import type { OrchestratorEventEmitter } from '../../../core/src/contracts/orchestrator-events.ts';
import { APPS_CHAT_ID } from '../../../core/src/contracts/fixed-chats.ts';
import type { ToolDef, ToolOutput } from '../../../core/src/contracts/tool.ts';
import { WORK_DEFAULTS } from '../../../core/src/contracts/work-limits.ts';
import type { NativeRag } from '../../src/engine/native-rag.ts';
import { readOnlyLogseq } from '../agent/eval-orchestrator.ts';
import { LOCALITY } from '../eval-search.ts';
import type { LogseqRoot } from '../practice/logseq-root.ts';
import { logseqProgram } from '../practice/logseq-root.ts';
import { PRACTICE_GRAPH } from '../practice/practice-constants.ts';
import { copyPractice } from '../practice/practice-graph.ts';
import { LOG_LEVEL, READER, SEARCH_TOOL, TOOL_ERROR } from './tool-constants.ts';
import type { SearchWay } from './tool-constants.ts';

const TOOLS_FOLDER = join(tmpdir(), 'logseq-ai-practice-tools');
const LOGSEQ_SCRIPT = 'logseq.sh';
const EXECUTABLE_MODE = 0o700;

type OrchestratorTools = ReturnType<typeof buildGraph>;

/** The tool that searches by meaning. In a chat the panel does the search; here the same code of the plugin does. */
function meaningTool({ reader, policy, guard }: OrchestratorTools, rag: NativeRag): ToolDef {
  const emit: OrchestratorEventEmitter = (type, data) => {
    if (type !== ORCHESTRATOR_EVENT.notesSearch) return;

    const { id, query, locality } = data as { id: string; query: string; locality: typeof LOCALITY };
    void rag
      .searchRefs(query, { locality, purpose: 'requested' })
      .then((refs) => search.complete(id, { refs }))
      .catch((error: unknown) => search.complete(id, { error: String(error) }));
  };

  const apps: PanelChannel = { chatId: APPS_CHAT_ID, emit, app: true };
  const search = new PanelNoteSearch({ panelWatching: () => true, graph: () => PRACTICE_GRAPH, apps });
  const sources = new NoteSources({ reader, policy, ensureGraph: () => guard.ensureGraphOpen() });
  return searchKnowledgeTool(search, sources, apps);
}

/** The Orchestrator's own tools on a copy of the practice graph that they can only read. No Orchestrator and no model runs. */
export class PracticeTools {
  readonly #root: LogseqRoot;
  readonly #tools: readonly ToolDef[];

  private constructor(root: LogseqRoot, tools: readonly ToolDef[]) {
    this.#root = root;
    this.#tools = tools;
  }

  static async open(template: string, rag: NativeRag | null): Promise<PracticeTools> {
    await mkdir(TOOLS_FOLDER).catch(() => {
      throw new Error(TOOL_ERROR.busy(TOOLS_FOLDER));
    });
    process.env[LOG_LEVEL.variable] = LOG_LEVEL.quiet;
    const root = await copyPractice(template, join(TOOLS_FOLDER, 'graph'));
    const logseqBin = join(TOOLS_FOLDER, LOGSEQ_SCRIPT);
    await writeFile(logseqBin, readOnlyLogseq(logseqProgram(), root.folder));
    await chmod(logseqBin, EXECUTABLE_MODE);
    const graph = buildGraph(mergeConfig(defaultConfig(), { graph: PRACTICE_GRAPH, logseqBin }));
    return new PracticeTools(root, [...graph.tools, ...(rag ? [meaningTool(graph, rag)] : [])]);
  }

  /** What Claude would get back. */
  search(way: SearchWay, query: string): Promise<ToolOutput> {
    const tool = this.#tools.find(({ name }) => name === SEARCH_TOOL[way]);
    if (!tool) throw new Error(TOOL_ERROR.noTool(SEARCH_TOOL[way]));

    const toolChars = toolBudget({ provider: READER, limits: WORK_DEFAULTS });
    return tool.run({ query }, { locality: LOCALITY, ...(toolChars === undefined ? {} : { toolChars }) });
  }

  async close(): Promise<void> {
    await this.#root.stopServer(PRACTICE_GRAPH);
    await rm(TOOLS_FOLDER, { recursive: true, force: true });
  }
}
