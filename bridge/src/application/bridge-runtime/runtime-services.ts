import { findProject, openProjectTool } from '../../../../core/src/projects/open-project.ts';
import { ProjectConnections } from '../../projects/project-connections.ts';
import { ChatMemory } from '../../memory/chat-memory/index.ts';
import { pastChatTools, projectChatsTool } from '../../memory/past-chats-tools.ts';
import type { ProjectChatAccess } from '../../memory/past-chats-tools.ts';
import { readFile } from 'node:fs/promises';
import { readGoals } from '../../../../core/src/goals/goals-page.ts';
import type { ReadToolDeps } from '../../../../core/src/tools/graph-read-contracts.ts';
import { listSkills, readSkills } from '../../../../core/src/skills/skill-page.ts';
import { BRIDGE_EVENT, type BridgeEventEmitter } from '../../../../core/src/contracts/bridge-events.ts';
import { Approvals } from '../../approvals/approval-queue/index.ts';
import { ContentReview } from '../../approvals/content-review/index.ts';
import type { EventLog } from '../../chats/chat-event-log/index.ts';
import { ChatStore, messageFiles, messageImages } from '../../chats/chat-store/index.ts';
import type { TurnRunner } from '../../chats/turn-runner/index.ts';
import { ChatProjects } from '../../chats/turn-runner/chat-project.ts';
import type { SkillReader } from '../../chats/turn-runner/picked-skills.ts';
import { autoApproveFrom, Settings } from '../../configuration/bridge-settings/index.ts';
import { PanelStateStore } from '../../configuration/panel-state/index.ts';
import type { InvestigationRunner } from '../../investigations/investigation-runner.ts';
import { memorySaving } from '../../memory/memory-saving/index.ts';
import { APPS_CHAT_ID, readClientTokens } from '../../mcp/client-connections/index.ts';
import { McpEndpoint } from '../../mcp/mcp-endpoint/index.ts';
import { McpServers } from '../../mcp/server-connections/index.ts';
import { AuditLog } from '../../observability/audit-log/index.ts';
import { TraceLog } from '../../observability/turn-traces/index.ts';
import type { PinnedAnswers } from '../../pinned-answers/index.ts';
import type { PrivacyRules } from '../../policy/privacy-levels/index.ts';
import { keychain } from '../../security/keychain-secrets/index.ts';
import { Instructions } from '../../prompts/custom-instructions.ts';
import { NoteSources } from '../../rag/note-sources.ts';
import { PanelNoteSearch, searchKnowledgeTool } from '../../rag/panel-note-search.ts';
import { Consult, consultTool } from '../../tools/cloud-consultation/index.ts';
import { EditorActions } from '../../tools/editor-actions.ts';
import type { OwnBlocks } from '../../tools/graph-write-tools/index.ts';
import { mcpServerTools } from '../../tools/mcp-server-tools/index.ts';
import { ToolRunner } from '../../tools/tool-runner/index.ts';
import {
  autoApplyMode,
  buildGraph,
  enableKnownGraphsByDefault,
  followPrivacy,
  panelOnlyPages,
  privacyRules,
} from './graph-factory.ts';
import type { ReadGoals } from './turn-goals.ts';
import type { Graph, RuntimeOptions } from './types.ts';

/** The stages of the composition root, in the order `createRuntime` runs them. */

const MAX_REMEMBERED_AI_BLOCKS = 5_000;

type LinkedParts = {
  approvals: Approvals;
  investigator: Pick<InvestigationRunner, 'isRunning'> | undefined;
  turnRunner: TurnRunner;
  pins: Pick<PinnedAnswers, 'forgetChat'>;
};

/** Parts created last but used in callbacks of earlier ones; nothing calls them before the runtime is complete. */
export class RuntimeLinks {
  port: number;
  investigator: Pick<InvestigationRunner, 'isRunning'> | undefined;
  approvals: Approvals | undefined;
  pins: Pick<PinnedAnswers, 'forgetChat'> | undefined;
  #turnRunner: TurnRunner | undefined;

  constructor(port: number) {
    this.port = port;
  }

  get turnRunner(): TurnRunner {
    if (!this.#turnRunner) throw new Error('the bridge runtime is not complete yet');

    return this.#turnRunner;
  }

  complete({ approvals, investigator, turnRunner, pins }: LinkedParts): void {
    this.approvals = approvals;
    this.investigator = investigator;
    this.pins = pins;
    this.#turnRunner = turnRunner;
  }

  /** Whether a panel or the plugin follows this chat now. */
  isWatched(chatId: string): boolean {
    return this.approvals?.hasUi(chatId) ?? false;
  }

  eventLog(chatId: string): EventLog {
    return this.turnRunner.eventLog(chatId);
  }
}

export type RuntimeStorage = {
  store: ChatStore;
  settings: Settings;
  audit: AuditLog;
  traces: TraceLog;
  instructions: Instructions;
  /** What the panel shares: its tabs, and its preferences with the default model. */
  panelState: PanelStateStore;
};

export async function openStorage({ config, paths }: RuntimeOptions): Promise<RuntimeStorage> {
  const builtIn = await readFile(new URL('../../../prompts/bridge-system-prompt.md', import.meta.url), 'utf8');
  return {
    store: new ChatStore(paths.chats),
    settings: new Settings({
      file: paths.settings,
      graph: config.graph,
      fallback: (graphName) => autoApproveFrom(autoApplyMode(config, graphName)),
    }),
    audit: new AuditLog(paths.audit),
    traces: new TraceLog(paths.traces),
    instructions: new Instructions({ file: paths.instructions, rulesFile: paths.rules, builtIn }),
    panelState: new PanelStateStore(paths.panelState),
  };
}

/** Blocks the AI created per chat, kept in the chat's metadata (UUIDs only). */
function ownBlocksIn(store: ChatStore): OwnBlocks {
  return {
    list: async (chatId) => new Set((await store.get(chatId))?.aiCreated ?? []),
    add: async (chatId, uuids) => {
      const meta = await store.get(chatId);
      if (!meta) return;

      const createdBlockUuids = new Set(meta.aiCreated ?? []);
      for (const uuid of uuids) createdBlockUuids.add(uuid.toLowerCase());
      await store.update(chatId, { aiCreated: [...createdBlockUuids].slice(-MAX_REMEMBERED_AI_BLOCKS) });
    },
  };
}

export type RuntimeGraph = {
  graph: Graph;
  privacy: PrivacyRules;
  notes: NoteSources;
  skills: SkillReader;
  goals: ReadGoals;
  projects: ChatProjects;
  editorActions: EditorActions;
  /** A connected app's request reaches the plugin on the Connected apps channel. */
  appEvents: BridgeEventEmitter;
};

export async function connectGraph(
  options: RuntimeOptions,
  { store, settings, audit }: RuntimeStorage,
  links: RuntimeLinks,
): Promise<RuntimeGraph> {
  const { config, paths } = options;

  const appEvents: BridgeEventEmitter = (type, data) => {
    links.eventLog(APPS_CHAT_ID).append(type, data);
  };

  const editorActions = new EditorActions({
    appEvents,
    isWatched: () => links.isWatched(APPS_CHAT_ID),
    graph: (): string | null => graph.guard.graph,
  });
  const graph: Graph =
    options.graph ??
    buildGraph(config, {
      paths,
      ownBlocks: ownBlocksIn(store),
      aiTagEnabled: () => settings.aiTagEnabled(),
      autoApprove: () => settings.saved(),
      appAccess: () => settings.appAccess(),
      onApplied: () => projects.forgetMembers(),
      advancedSettings: () => settings.advancedGraphTools(),
      limits: () => settings.workLimits(),
      editorActions,
      isInvestigating: (uuid) => links.investigator?.isRunning(uuid) ?? false,
      chatImages: async (chatId) => (await store.messages(chatId)).flatMap(messageImages),
      chatFiles: async (chatId) => (await store.messages(chatId)).flatMap(messageFiles),
      savesMemorySilently: memorySaving({
        store,
        settings,
      }),
    });
  const privacy = graph.privacy ?? followPrivacy(graph.guard, privacyRules(config, paths, graph));
  await enableKnownGraphsByDefault(graph, privacy);
  // No note index here: the panel's browser index finds notes, this re-reads them.
  const readDependencies = {
    reader: graph.reader,
    policy: graph.policy,
    ensureGraph: () => graph.guard.ensureGraphOpen(),
  };
  const notes = new NoteSources({ ...readDependencies, panelOnlyPages: panelOnlyPages(config) });
  const skills = skillReader(readDependencies);
  const goals: ReadGoals = (request) => readGoals({ ...readDependencies, goalsPage: graph.reader }, request);
  const projects: ChatProjects = new ChatProjects({ graph: readDependencies, audit });
  graph.tools.push(openProjectTool(readDependencies));
  return { graph, privacy, notes, skills, goals, projects, editorActions, appEvents };
}

function skillReader(graph: ReadToolDeps): SkillReader {
  return {
    read: (request) => readSkills(graph, request),
    list: async () => {
      await graph.ensureGraph();
      return listSkills(graph.reader);
    },
  };
}

export type RuntimeTools = {
  chatMemory?: ChatMemory;
  approvals: Approvals;
  review: ContentReview;
  noteSearch: PanelNoteSearch;
  consult: Consult;
  runner: ToolRunner;
  projectConnections: ProjectConnections;
  mcpServers: McpServers;
  mcp: McpEndpoint;
};

export function createToolServices(
  options: RuntimeOptions,
  storage: RuntimeStorage & RuntimeGraph,
  links: RuntimeLinks,
): RuntimeTools {
  const { paths } = options;
  const { settings, audit, graph, notes, appEvents, projects } = storage;
  const dependencies = graph.actions?.memoryDependencies;
  const projectConnections = new ProjectConnections(paths.projectConnections);
  const chatMemory = dependencies && graph.memory ? new ChatMemory({ paths, storage, links, dependencies }) : undefined;

  if (chatMemory && dependencies?.memory) {
    graph.tools.push(...pastChatTools(chatMemory), projectChatsTool(chatMemory, chatAccess(graph, projectConnections)));
    dependencies.memory.onChange = () => chatMemory.schedule(true);
  }

  const approvals = new Approvals({ events: (chatId) => links.eventLog(chatId) });
  // search_knowledge asks the plugin, on the Connected apps channel, to search its index.
  const apps = { chatId: APPS_CHAT_ID, emit: appEvents, app: true };
  const noteSearch = new PanelNoteSearch({
    panelWatching: (chatId) => approvals.hasUi(chatId),
    graph: () => graph.guard.graph,
    apps,
  });
  graph.tools.push(searchKnowledgeTool(noteSearch, notes, apps));
  const mcpServers = connectMcpServers(options, storage, links);
  const consult = new Consult({ settings, providers: () => links.turnRunner.providers() });
  const review = createContentReview({ settings, audit, approvals }, links, graph);
  const runner = new ToolRunner({
    readLimits: (chatId, turnId) => links.turnRunner.readLimits(chatId, turnId),
    tools: graph.tools,
    localOnly: [consultTool(consult, audit), ...(graph.localTools ?? [])],
    audit,
    events: (chatId) => links.eventLog(chatId),
    approvals,
    review,
  });
  const mcp = new McpEndpoint({
    runner,
    clients: () => readClientTokens(paths.mcpClients),
    projects: {
      projectOf: (token) => projectConnections.projectOf(token),
      openGraph: async () => {
        await graph.guard.ensureGraphOpen();
        return graph.guard.graph;
      },
      limitTo: (uuid) => projects.limitTo(uuid),
    },
  });
  return { chatMemory, approvals, review, noteSearch, consult, runner, mcp, mcpServers, projectConnections };
}

/** Other services' tools for chats. Every call is shown on a card first (tools/mcp-server-tools). */
function connectMcpServers(
  { paths, secrets }: RuntimeOptions,
  { graph, audit, settings }: RuntimeStorage & RuntimeGraph,
  links: RuntimeLinks,
): McpServers {
  const servers = new McpServers({
    file: paths.mcpServers,
    secrets: secrets ?? keychain,
    bridgePort: () => links.port,
  });
  graph.tools.push(...mcpServerTools({ servers, audit, bannedWords: () => settings.bannedWords() }));
  return servers;
}

/** Which project's saved chats a connected app gets: the user's switch for that project decides. */
function chatAccess(graph: Graph, connections: ProjectConnections): ProjectChatAccess {
  const { reader, policy, guard } = graph;
  const dependencies = { reader, policy, ensureGraph: () => guard.ensureGraphOpen() };
  return {
    readsChats: async (project) => (await connections.settings(project)).readsChats,
    find: (name, context) => findProject(dependencies, name, context),
  };
}

/** Global banned words: every note-bearing text a model gets passes this first (see content-review). */
function createContentReview(
  { settings, audit, approvals }: Pick<RuntimeStorage, 'settings' | 'audit'> & Pick<RuntimeTools, 'approvals'>,
  links: RuntimeLinks,
  graph: Graph,
): ContentReview {
  return new ContentReview({
    scope: () => JSON.stringify([settings.graph, graph.reader.graphRevision, graph.policy.revision]),
    words: () => settings.bannedWords(),
    request: (chatId, turnId, request) => approvals.request(chatId, turnId, request),
    resolved: (view, outcome, detail) => approvals.resolved(view, outcome, detail),
    cancel: (chatId) => void links.turnRunner.cancel(chatId),
    notice: (chatId, turnId, message) => links.eventLog(chatId).append(BRIDGE_EVENT.notice, { message }, turnId),
    audit: (entry) => audit.record(entry),
  });
}
