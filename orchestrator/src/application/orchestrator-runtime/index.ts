import { BackgroundQuestions } from '../../providers/background-questions.ts';
import { ChatSchedules } from '../../providers/claude-cli-provider/chat-schedules.ts';
import { HELPER_ORIGIN } from '../../../../core/src/contracts/helper-app.ts';
import { claudePrograms, claudeStatus } from '../../providers/claude-cli-provider/claude-source.ts';
import { codexPlan } from '../../providers/codex-cli-provider/codex-login.ts';
import { codexLogin } from '../../providers/codex-cli-provider/codex-process.ts';
import { randomUUID } from 'node:crypto';
import { ProjectImporter } from '../../projects/project-importer.ts';
import { findingsOf } from '../../investigations/investigation-records.ts';
import { InvestigationRunner, RUNNER_ERROR } from '../../investigations/investigation-runner.ts';
import { NoteForgetter } from '../../memory/forget-note.ts';
import { ORCHESTRATOR_EVENT } from '../../../../core/src/contracts/orchestrator-events.ts';
import { MS_PER_MINUTE } from '../../../../core/src/shared/units.ts';
import { INBOX_CHAT_ID, Worker } from '../../automation/graph-request-worker/index.ts';
import type { ChatMeta } from '../../chats/chat-store/index.ts';
import { saveChat } from '../../chats/save-chat.ts';
import { reviewMemory } from '../../memory/review-memory.ts';
import { TurnRunner } from '../../chats/turn-runner/index.ts';
import { createOrchestratorServer, listen } from '../../http/orchestrator-http-server/index.ts';
import { APPS_CHAT_ID } from '../../mcp/client-connections/index.ts';
import { log } from '../../observability/orchestrator-logger/index.ts';
import type { PinnedAnswers } from '../../pinned-answers/index.ts';
import type { ApiProvider } from '../../providers/api-provider/index.ts';
import type { CodexStatus } from '../../providers/codex-locator/index.ts';
import type { Provider } from '../../providers/provider-types.ts';
import { removeStaleRunArtifacts } from '../../runtime/turn-artifacts.ts';
import { keychain } from '../../security/keychain-secrets/index.ts';
import type { ToolContext } from '../../tools/tool-contracts/index.ts';
import { createApiKeys } from './api-key-store.ts';
import { createAttachedContext } from './attached-context.ts';
import { BackgroundWork } from './background-work.ts';
import { createJobs, isGraphWritable } from './runtime-jobs.ts';
import type { RuntimeJobs } from './runtime-jobs.ts';
import {
  createApiProviders,
  createCodexFinder,
  createEchoProvider,
  createLocalProviders,
} from './runtime-providers.ts';
import type { ProviderDependencies } from './runtime-providers.ts';
import { connectGraph, createToolServices, openStorage, RuntimeLinks } from './runtime-services.ts';
import type { RuntimeGraph, RuntimeStorage, RuntimeTools } from './runtime-services.ts';
import { createSystemPrompt } from './turn-prompts.ts';
import { graphControls } from './graph-factory.ts';
import type { Runtime, RuntimeOptions, SystemControls } from './types.ts';

export type { Graph, Runtime, RuntimeOptions } from './types.ts';
export { graphNamesFromList } from '../../graph/graph-list-utils.ts';
export { buildGraph, enableKnownGraphsByDefault } from './graph-factory.ts';

type RuntimeServices = RuntimeStorage & RuntimeGraph & RuntimeTools;
type ModelProviders = {
  turnRunner: TurnRunner;
  apiProviders: ApiProvider[];
  schedules: ChatSchedules;
  investigator: InvestigationRunner | undefined;
  findCodex: () => Promise<CodexStatus>;
};

type ServerParts = ModelProviders & { jobs: RuntimeJobs; background: BackgroundWork };
/** Where words of a forgotten note can be too. */
type ForgetWork = { turnRunner: TurnRunner; pins: PinnedAnswers };

/** The composition root: storage, then the graph, then the tools over it, then models, then HTTP. */
export async function createRuntime(options: RuntimeOptions): Promise<Runtime> {
  // A crash bypasses provider cleanup. This directory is orchestrator-owned and contains only
  // deliberately named short-lived artifacts, so clear them before any new turn starts.
  await removeStaleRunArtifacts(options.paths.run);
  const links = new RuntimeLinks(options.config.port);
  const storage = await openStorage(options);
  const graphServices = await connectGraph(options, storage, links);
  const tools = createToolServices(options, { ...storage, ...graphServices }, links);
  const services: RuntimeServices = { ...storage, ...graphServices, ...tools };
  await ensureOwnChats(services);

  const models = createModels(options, services, links);
  const { turnRunner, investigator } = models;
  const background = new BackgroundWork(options, services, () => turnRunner.providers());
  links.complete({ approvals: tools.approvals, investigator, turnRunner, pins: background.pins });
  endTurnsWhenGraphMoves(services, turnRunner);
  const jobs = createJobs(options, services, turnRunner);
  const server = createServer(options, services, { ...models, jobs, background });
  server.once('close', () => {
    for (const provider of turnRunner.providers()) provider.closeWorker?.();
    jobs.stop();
    services.chatMemory?.stop();
    models.schedules.clear();
    void investigator?.stop();
    void background.stop();
    options.helperSupervisor?.dispose();
  });
  return {
    server,
    chatMemory: services.chatMemory,
    busy: () =>
      !!services.chatMemory?.busy ||
      turnRunner.running().length > 0 ||
      models.schedules.size > 0 ||
      investigator?.isBusy === true ||
      background.isBusy ||
      services.mcp.sessions.size > 0,
    turns: turnRunner,
    ...{ store: services.store, mcp: services.mcp, approvals: services.approvals },
    listen: async (requestedPort: number) => {
      links.port = await listen(server, requestedPort);
      services.chatMemory?.start();
      jobs.start();
      background.start();
      // Queued requests are durable. Only resume them once the orchestrator can receive tool calls.
      void turnRunner.resumeQueues().catch(() => log.error('could not resume queued turns'));
      return links.port;
    },
  };
}

/** The chats that belong to no tab. */
async function ensureOwnChats({ store }: RuntimeServices): Promise<void> {
  await store.ensure(APPS_CHAT_ID, 'Connected apps');
  await store.ensure(INBOX_CHAT_ID, 'Inbox');
}

/** Prompts Claude scheduled in a chat run there as an ordinary message, without web search. */
function createSchedules({ store }: RuntimeServices, links: RuntimeLinks): ChatSchedules {
  return new ChatSchedules(async ({ chatId, sessionId, prompt, model, effort }) => {
    if (links.turnRunner.running().includes(chatId)) return 'busy';

    const chat = await store.get(chatId);
    if (chat?.claudeSessionId !== sessionId) return false;

    await links.turnRunner.start(chatId, {
      text: prompt,
      model,
      effort,
      providerId: 'claude',
      web: false,
      contextUuids: [],
      options: chat.options?.instructions ? { instructions: chat.options.instructions } : {},
      ...(chat.project ? { project: chat.project } : {}),
    });
    return true;
  });
}

function createModels(options: RuntimeOptions, services: RuntimeServices, links: RuntimeLinks): ModelProviders {
  const { config, paths } = options;
  const { store, settings, audit, review, graph, mcp, runner, instructions } = services;
  const attachedContext = createAttachedContext(options, services);
  const findCodex = createCodexFinder(config, settings);
  const schedules = createSchedules(services, links);
  graph.guard.onMove(() => schedules.clear());
  const dependencies: ProviderDependencies = {
    approvals: services.approvals,
    schedules,
    config,
    paths,
    settings,
    secrets: options.secrets ?? keychain,
    store,
    mcp,
    runner,
    orchestratorUrl: () => `http://127.0.0.1:${links.port}`,
    findCodex,
    // Quick @ai gets the user's rules and adaptation without reading goals, memory or other notes.
    mentionPrompt: async () =>
      [
        await instructions.systemPrompt(),
        await settings.modePrompt('mention'),
        'No tools or web access are available in this reply.',
      ].join('\n\n'),
    systemPrompt: createSystemPrompt({
      chatMemory: services.chatMemory,
      instructions,
      settings,
      audit,
      review,
      memory: graph.memory,
      goals: services.goals,
    }),
    renderContext: (items, turn) => attachedContext.render(items, turn),
    contextLost: (...session) => [attachedContext, services.projects].forEach((sent) => sent.forget(...session)),
  };
  const apiProviders = createApiProviders(dependencies);
  const providers = [...createLocalProviders(dependencies), ...apiProviders, createEchoProvider()];
  return {
    ...{ schedules, apiProviders, findCodex, investigator: createInvestigator(services, providers) },
    turnRunner: createTurnRunner(options, services, { providers, links }),
  };
}

function createInvestigator(
  { graph, settings, review, audit }: RuntimeServices,
  providers: readonly Provider[],
): InvestigationRunner | undefined {
  const { investigations, memoryDependencies: writes } = graph.actions ?? {};
  if (!investigations || !writes) return undefined;

  const investigator = new InvestigationRunner({
    prompt: () => settings.modePrompt('investigation'),
    ...{ investigations, writes, review, audit, providers: () => providers, limits: () => settings.workLimits() },
  });
  graph.guard.onMove(() => void investigator.stop(RUNNER_ERROR.stopped));
  return investigator;
}

function createTurnRunner(
  options: RuntimeOptions,
  services: RuntimeServices,
  { providers, links }: { providers: Provider[]; links: RuntimeLinks },
): TurnRunner {
  const { store, settings, audit, traces, notes, skills, projects, review, approvals } = services;
  return new TurnRunner({
    searchReviewer: new BackgroundQuestions({
      tool: 'filter_search_results',
      providers: () => providers,
      limits: () => settings.workLimits(),
      policy: services.graph.policy,
      review,
      audit,
    }),
    currentGraph: () => services.graph.guard.graph,
    chatMemory: services.chatMemory,
    reviewMemory: (turn, messages) => reviewMemory(services, turn, messages),
    approvals,
    store,
    providers,
    audit,
    traces,
    epoch: randomUUID(),
    runDir: options.paths.run,
    limits: () => settings.workLimits(),
    modePrompt: (key) => settings.modePrompt(key),
    claudeGoal: () => settings.claudeGoal(),
    apiTimeoutMs: async () => (await settings.apiTimeoutMinutes()) * MS_PER_MINUTE,
    notes,
    skills,
    projects,
    readsChats: (mode) => settings.chatHistory.readsChats(mode),
    review,
    // A cancelled or finished turn can't apply anything any more.
    onSettled: (chatId) => approvals.rejectAll(chatId, 'cancelled'),
    onDeleted: async (chatId) => links.pins?.forgetChat(chatId),
  });
}

/** One graph at a time: what was running belongs to the graph you left, so it ends here. */
function endTurnsWhenGraphMoves(services: RuntimeServices, turnRunner: TurnRunner): void {
  const { graph, settings, approvals } = services;
  graph.guard.onMove((graphName) => {
    settings.graph = graphName;

    for (const chatId of turnRunner.running()) {
      turnRunner.eventLog(chatId).append(ORCHESTRATOR_EVENT.notice, {
        message: `Logseq moved to "${graphName}", so this reply was stopped.`,
      });
    }

    turnRunner.prompts.clear();
    turnRunner.cancelAll();
    approvals.rejectAll(APPS_CHAT_ID, 'cancelled');
  });
}

function createWorker(options: RuntimeOptions, services: RuntimeServices, turnRunner: TurnRunner): Worker | undefined {
  const { store, settings, approvals, audit, graph } = services;
  const { actions } = graph;
  const getBlockTool = graph.tools.find((tool) => tool.name === 'get_block');
  if (!actions || !getBlockTool) return undefined;

  return new Worker({
    file: options.paths.jobs,
    store,
    turns: turnRunner,
    settings,
    approvals,
    audit,
    reader: graph.reader,
    policy: graph.policy,
    ensureGraph: () => graph.guard.ensureGraphOpen(),
    read: (uuid, locality) => getBlockTool.run({ uuid, depth: 2 }, { locality }),
    actions,
    get writable() {
      return isGraphWritable(options, services);
    },
    aiTagNames: () => settings.aiTag.names(options.config.aiTag),
  });
}

/** Saving a chat is the user's own action, so its card belongs to the chat rather than to a model turn. */
function createSaveChat(
  { store, approvals, graph }: RuntimeServices,
  turnRunner: TurnRunner,
): ((chat: ChatMeta) => Promise<number>) | undefined {
  const { actions } = graph;
  if (!actions) return undefined;

  return (chat) => {
    const turnId = randomUUID();
    const toolContext: ToolContext = {
      locality: 'local',
      chatId: chat.id,
      turnId,
      approve: (request) => approvals.request(chat.id, turnId, request),
      resolved: (view, outcome, detail) => approvals.resolved(view, outcome, detail),
      progress: (view, completed, total) => approvals.progress(view, completed, total),
    };

    const onDone = (error?: unknown): void => {
      if (!error) return;

      const message = `This chat wasn't saved: ${(error as Error).message}`;
      turnRunner.eventLog(chat.id).append(ORCHESTRATOR_EVENT.notice, { message });
    };

    return saveChat(chat, { store, actions, toolContext, onDone });
  };
}

/** What only the normal Orchestrator CLI passes in; without them their routes answer "not found" or refuse. */
function systemControls({
  agentControl,
  connectedApps,
  connectedWindow,
  microphoneLauncher,
  helperApp,
  helperSupervisor,
  pairing,
}: SystemControls): SystemControls {
  return {
    ...(agentControl ? { agentControl } : {}),
    ...(connectedApps ? { connectedApps } : {}),
    ...(connectedWindow ? { connectedWindow } : {}),
    ...(microphoneLauncher ? { microphoneLauncher } : {}),
    ...(helperApp ? { helperApp } : {}),
    ...(helperSupervisor ? { helperSupervisor } : {}),
    ...(pairing ? { pairing } : {}),
  };
}

/** For the menus of the Logseq AI app. The panel in Logseq reads its own lists. */
function userLists(
  { skills, projects, projectConnections, mcpServers, ...services }: RuntimeServices,
  work: ForgetWork,
) {
  return {
    ...{ skills, projects, projectConnections, mcpServers },
    forgetter: createForgetter(services, work),
    importer: createImporter(services),
  };
}

function createImporter({ graph }: Pick<RuntimeServices, 'graph'>): ProjectImporter | undefined {
  const dependencies = graph.actions?.memoryDependencies;
  return dependencies?.imports && new ProjectImporter(dependencies, dependencies.imports);
}

function createForgetter(
  { chatMemory, store, graph }: Pick<RuntimeServices, 'chatMemory' | 'store' | 'graph'>,
  { turnRunner, pins }: ForgetWork,
): NoteForgetter | undefined {
  if (!chatMemory) return undefined;

  const { memoryDependencies: writes } = graph.actions ?? {};
  return new NoteForgetter({
    ...(writes?.investigations ? { findings: findingsOf(writes, writes.investigations) } : {}),
    archive: () => chatMemory.archive(),
    store,
    deleteChat: (id) => turnRunner.deleteChat(id),
    dropPinned: (uuids) => pins.forgetNotes(uuids),
    onChange: () => chatMemory.notify(),
  });
}

function createKeyStore({ secrets = keychain, checkApiKey }: RuntimeOptions, apiProviders: readonly ApiProvider[]) {
  return createApiKeys({
    secrets,
    checkKey: checkApiKey,
    forgetCached: (providerId) => apiProviders.find((provider) => provider.id === providerId)?.forgetKeyCache(),
  });
}

function createServer(
  options: RuntimeOptions,
  services: RuntimeServices,
  { turnRunner, apiProviders, findCodex, investigator, jobs, background }: ServerParts,
): ReturnType<typeof createOrchestratorServer> {
  const { config, paths, tokens } = options;
  const { store, mcp, approvals, instructions, settings, consult, noteSearch, privacy, graph, audit } = services;
  const worker = createWorker(options, services, turnRunner);
  const saveChatAction = createSaveChat(services, turnRunner);
  const server = createOrchestratorServer({
    chatMemory: services.chatMemory,
    ...(options.beginRequest ? { beginRequest: options.beginRequest } : {}),
    port: config.port,
    // The helper app's window, besides Logseq: only an Orchestrator that manages the helper lets it in.
    allowedOrigins: options.helperApp ? [...config.allowedOrigins, HELPER_ORIGIN] : config.allowedOrigins,
    tokens,
    store,
    turns: turnRunner,
    mcp,
    approvals,
    instructions,
    settings,
    consult,
    claudeStatus: async () =>
      claudeStatus(await claudePrograms(config.claudeBin), await settings.claudeSource(), paths.claudeCwd),
    codex: { status: findCodex, plan: () => codexPlan(process.env), login: (path) => codexLogin(path, paths.codexCwd) },
    apiKeys: createKeyStore(options, apiProviders),
    ...userLists(services, { turnRunner, pins: background.pins }),
    ...{ investigator, noteSearch, privacy, pins: background.pins, summaries: background.summaries },
    ...(worker ? { worker } : {}),
    ...{ jobs: jobs.scheduled, taskJobs: jobs.tagged, panelState: services.panelState },
    ...(saveChatAction ? { saveChat: saveChatAction } : {}),
    ...(graph.actions ? { undoChange: graph.actions.undoChange } : {}),
    ...graphControls(graph),
    ...(graph.assets ? { graphAssets: graph.assets } : {}),
    get writable() {
      return isGraphWritable(options, services);
    },
    audit,
    editorActions: services.editorActions,
    logsDir: paths.logs,
    memoryPage: graph.memory?.title ?? null,
    ...systemControls(options),
  });
  server.once('listening', () => worker?.warm());
  return server;
}
