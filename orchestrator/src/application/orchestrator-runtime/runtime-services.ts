import { createHash as searchHash } from 'node:crypto';
import { findProject, openProjectTool } from '../../../../core/src/projects/open-project.ts';
import { ProjectConnections } from '../../projects/project-connections.ts';
import { ChatMemory } from '../../memory/chat-memory/index.ts';
import {
  ownSavedChat,
  pastChatTools,
  projectChatsTool,
  savedChatsByRoot,
  savedChatOwners,
} from '../../memory/past-chats-tools.ts';
import type { ProjectChatAccess } from '../../memory/past-chats-tools.ts';
import { readGoals } from '../../../../core/src/goals/goals-page.ts';
import type { ReadToolDeps } from '../../../../core/src/tools/graph-read-contracts.ts';
import { listSkills, readSkills } from '../../../../core/src/skills/skill-page.ts';
import {
  ORCHESTRATOR_EVENT,
  type OrchestratorEventEmitter,
} from '../../../../core/src/contracts/orchestrator-events.ts';
import { Approvals } from '../../approvals/approval-queue/index.ts';
import { ContentReview } from '../../approvals/content-review/index.ts';
import type { EventLog } from '../../chats/chat-event-log/index.ts';
import { ChatStore, messageFiles, messageImages } from '../../chats/chat-store/index.ts';
import type { TurnRunner } from '../../chats/turn-runner/index.ts';
import { ChatProjects } from '../../chats/turn-runner/chat-project.ts';
import type { SkillReader } from '../../chats/turn-runner/picked-skills.ts';
import { autoApproveFrom, Settings } from '../../configuration/orchestrator-settings/index.ts';
import { PanelStateStore } from '../../configuration/panel-state/index.ts';
import type { InvestigationRunner } from '../../investigations/investigation-runner.ts';
import { memorySaving } from '../../memory/memory-saving/index.ts';
import { APPS_CHAT_ID, readConnections } from '../../mcp/client-connections/index.ts';
import { McpEndpoint } from '../../mcp/mcp-endpoint/index.ts';
import type { ProjectGate } from '../../mcp/mcp-endpoint/types.ts';
import { McpServers } from '../../mcp/server-connections/index.ts';
import { AuditLog } from '../../observability/audit-log/index.ts';
import { TraceLog } from '../../observability/turn-traces/index.ts';
import type { PinnedAnswers } from '../../pinned-answers/index.ts';
import type { PrivacyRules } from '../../policy/privacy-levels/index.ts';
import { keychain } from '../../security/keychain-secrets/index.ts';
import { Instructions } from '../../prompts/custom-instructions.ts';
import { loadSystemPrompts } from '../../prompts/system-prompts.ts';
import { NoteSources } from '../../rag/note-sources.ts';
import type { SavedChatFinder } from '../../rag/past-chat-sources.ts';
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
import type { GraphOptions } from './graph-factory.ts';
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
  #chatMemory: ChatMemory | undefined;
  #turnRunner: TurnRunner | undefined;

  constructor(port: number) {
    this.port = port;
  }

  get turnRunner(): TurnRunner {
    if (!this.#turnRunner) throw new Error('the orchestrator runtime is not complete yet');

    return this.#turnRunner;
  }

  complete({ approvals, investigator, turnRunner, pins }: LinkedParts): void {
    this.approvals = approvals;
    this.investigator = investigator;
    this.pins = pins;
    this.#turnRunner = turnRunner;
  }

  useChatMemory(chatMemory: ChatMemory): void {
    this.#chatMemory = chatMemory;
  }

  /** Without chat memory there are no saved chats to find. */
  readonly savedChats: SavedChatFinder = {
    others: (chatId) => (this.#chatMemory ? savedChatsByRoot(this.#chatMemory, chatId) : Promise.resolve(new Map())),
    own: (chatId) => (this.#chatMemory ? ownSavedChat(this.#chatMemory, chatId) : Promise.resolve(undefined)),
    owners: () => (this.#chatMemory ? savedChatOwners(this.#chatMemory) : Promise.resolve(new Map())),
  };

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
  const settings = new Settings({
    file: paths.settings,
    graph: config.graph,
    fallback: (graphName) => autoApproveFrom(autoApplyMode(config, graphName)),
  });
  return {
    store: new ChatStore(paths.chats),
    settings,
    audit: new AuditLog(paths.audit),
    traces: new TraceLog(paths.traces),
    instructions: new Instructions({
      file: paths.instructions,
      rulesFiles: {
        companion: paths.rules,
        'companion-and-tasks': paths.companionAndTasksRules,
        tasks: paths.tasksRules,
      },
      builtIn: await loadSystemPrompts(),
      chosen: () => settings.systemPrompt.chosen(),
    }),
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
  appEvents: OrchestratorEventEmitter;
};

export async function connectGraph(
  options: RuntimeOptions,
  { store, settings, audit }: RuntimeStorage,
  links: RuntimeLinks,
): Promise<RuntimeGraph> {
  const { config, paths } = options;

  const appEvents: OrchestratorEventEmitter = (type, data) => {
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
      graphRoot: options.graphRoot ?? null,
      mayRead: (place) => options.connectedWindow?.mayRead(place) ?? true,
      ownBlocks: ownBlocksIn(store),
      ...aiTagging(settings, config.aiTag),
      autoApprove: () => settings.saved(),
      appAccess: () => settings.appAccess(),
      onApplied: () => projects.forgetMembers(),
      advancedSettings: () => settings.advancedGraphTools(),
      limits: () => settings.workLimits(),
      editorActions,
      isInvestigating: (uuid) => links.investigator?.isRunning(uuid) ?? false,
      linkConsent: linkConsentFor(store),
      chatImages: async (chatId) => (await store.messages(chatId)).flatMap(messageImages),
      chatFiles: async (chatId) => (await store.messages(chatId)).flatMap(messageFiles),
      savesMemorySilently: memorySaving({ store, settings }),
    });
  const privacy = graph.privacy ?? followPrivacy(graph.guard, privacyRules(config, paths, graph));
  await enableKnownGraphsByDefault(graph, privacy);
  // No note index here: the panel's browser index finds notes, this re-reads them.
  const readDependencies = {
    reader: graph.reader,
    policy: graph.policy,
    ensureGraph: () => graph.guard.ensureGraphOpen(),
  };
  const notes = createNoteSources(readDependencies, options, { links, settings });
  const skills = skillReader(readDependencies);
  const goals: ReadGoals = (request) => readGoals({ ...readDependencies, goalsPage: graph.reader }, request);
  const projects: ChatProjects = new ChatProjects({ graph: readDependencies, audit, savedChats: links.savedChats });
  graph.tools.push(openProjectTool(readDependencies));
  return { graph, privacy, notes, skills, goals, projects, editorActions, appEvents };
}

function linkConsentFor(store: ChatStore): NonNullable<GraphOptions['linkConsent']> {
  return {
    allowed: async (chatId, scope) => (await store.get(chatId))?.linkAdditionScope === scope,
    remember: async (chatId, scope) => {
      await store.update(chatId, { linkAdditionScope: scope });
    },
  };
}

function createNoteSources(
  graph: Pick<ReadToolDeps, 'reader' | 'policy' | 'ensureGraph'>,
  { config }: RuntimeOptions,
  { links, settings }: { links: RuntimeLinks; settings: Settings },
): NoteSources {
  return new NoteSources({
    ...graph,
    panelOnlyPages: panelOnlyPages(config),
    savedChats: links.savedChats,
    maxChatAnswers: async () => (await settings.workLimits()).chatAnswersPerSearch,
  });
}

/** What the write tools need to tag the AI's notes. `fallback` is the tag's name until the user gives one. */
function aiTagging({ aiTag }: Settings, fallback: string): Pick<GraphOptions, 'aiTagEnabled' | 'aiTag'> {
  return {
    aiTagEnabled: () => aiTag.isEnabled(),
    aiTag: { names: () => aiTag.names(fallback), used: (name) => aiTag.addUsed(name) },
  };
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
  if (chatMemory) offerPastChats(chatMemory, { graph, projectConnections, links, settings });

  const approvals = new Approvals({ events: (chatId) => links.eventLog(chatId) });
  // search_knowledge asks the plugin, on the Connected apps channel, to search its index.
  const apps = { chatId: APPS_CHAT_ID, emit: appEvents, app: true };
  const policyDigest = async () =>
    searchHash('sha256')
      .update(graph.policy.lexicalKey(await settings.bannedWords()))
      .digest('hex');
  const noteSearch = new PanelNoteSearch({
    policyDigest,
    panelWatching: (chatId) => approvals.hasUi(chatId),
    graph: () => graph.guard.graph,
    apps,
  });
  graph.lexical = lexicalLookup(graph, noteSearch);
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
    readsChats: (mode) => settings.chatHistory.readsChats(mode),
  });
  const mcp = new McpEndpoint({
    runner,
    clients: () => readConnections(paths.mcpClients),
    runOnlyIn: (only, work) => graph.guard.runOnlyIn(only, work),
    termsAccepted: () => settings.terms.isAccepted(),
    projects: projectGate(graph, projects, projectConnections),
  });
  return { chatMemory, approvals, review, noteSearch, consult, runner, mcp, mcpServers, projectConnections };
}

function lexicalLookup(graph: Graph, noteSearch: PanelNoteSearch): NonNullable<Graph['lexical']> {
  return async ({ query, locality, offset, limit, signal, include }) => {
    const revision = graph.policy.revision;

    try {
      const refs = await noteSearch.searchInLogseq({ query, locality, lexical: { offset, limit, include } }, signal);
      return { uuids: refs.map((ref) => ref.uuid), current: () => graph.policy.revision === revision };
    } catch {
      signal?.throwIfAborted();
      return null;
    }
  };
}

function projectGate(graph: Graph, projects: ChatProjects, connections: ProjectConnections): ProjectGate {
  return {
    projectOf: (token) => connections.projectOf(token),
    openGraph: async () => {
      await graph.guard.ensureGraphOpen();
      return graph.guard.graph;
    },
    limitTo: (uuid) => projects.limitTo(uuid),
    chatsOf: (uuid) => projects.chatsForApp(uuid, async (project) => (await connections.settings(project)).savedChats),
  };
}

/** The tools that read saved chats, and the same chats for a search by meaning. */
function offerPastChats(
  chatMemory: ChatMemory,
  {
    graph,
    projectConnections,
    links,
    settings,
  }: { graph: Graph; projectConnections: ProjectConnections; links: RuntimeLinks; settings: Settings },
): void {
  const memory = graph.actions?.memoryDependencies?.memory;
  if (!memory) return;

  graph.tools.push(
    ...pastChatTools(chatMemory, (mode) => settings.chatHistory.readsChats(mode)),
    projectChatsTool(chatMemory, chatAccess(graph, projectConnections)),
  );
  memory.onChange = () => chatMemory.schedule(true);
  links.useChatMemory(chatMemory);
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
    orchestratorPort: () => links.port,
  });
  graph.tools.push(...mcpServerTools({ servers, audit, bannedWords: () => settings.bannedWords() }));
  return servers;
}

/** Which project's saved chats a connected app gets: the user's setting for that project decides. */
function chatAccess(graph: Graph, connections: ProjectConnections): ProjectChatAccess {
  const { reader, policy, guard } = graph;
  const dependencies = { reader, policy, ensureGraph: () => guard.ensureGraphOpen() };
  return {
    scopeOf: async (project) => (await connections.settings(project)).savedChats,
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
    notice: (chatId, turnId, message) => links.eventLog(chatId).append(ORCHESTRATOR_EVENT.notice, { message }, turnId),
    audit: (entry) => audit.record(entry),
  });
}
