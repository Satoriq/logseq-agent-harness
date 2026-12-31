import { log } from '../../observability/orchestrator-logger/index.ts';
import { measurements } from '../../tools/logseq-cli/diagnostics.ts';
import { argumentMapTool } from '../../../../core/src/arguments/argument-map-tool.ts';
import { PANEL_ONLY_PAGES } from '../../../../core/src/contracts/chat-memory.ts';
import { PAUSED_FEATURES } from '../../../../core/src/contracts/paused-features.ts';
import { journalSummariesTool } from '../../../../core/src/journal/journal-summaries-tool.ts';
import { omitUndefined } from '../../../../core/src/shared/objects.ts';
import type { WorkLimits } from '../../../../core/src/contracts/work-limits.ts';
import type {
  AutoApplyMode,
  OrchestratorConfig,
  DataPaths,
} from '../../configuration/orchestrator-configuration/index.ts';
import type { AdvancedGraphTools, AutoApprove } from '../../configuration/orchestrator-settings/index.ts';
import type { ServerDeps } from '../../http/orchestrator-http-server/types.ts';
import type { ConnectedWindow } from '../../configuration/connected-window/index.ts';
import { GraphAssets } from '../../graph/graph-assets/index.ts';
import { graphNamesFromList } from '../../graph/graph-list-utils.ts';
import { GraphReader } from '../../graph/graph-reader/index.ts';
import { InvestigationStore } from '../../investigations/investigation-store.ts';
import { MemoryPage } from '../../memory/memory-page/index.ts';
import { readMemoryTool } from '../../memory/read-memory-tool.ts';
import { AuditLog } from '../../observability/audit-log/index.ts';
import { PrivacyRules } from '../../policy/privacy-levels/index.ts';
import { Policy } from '../../policy/privacy-policy/index.ts';
import { parseRules } from '../../policy/privacy-rules/index.ts';
import { advancedGraphTools } from '../../tools/advanced-graph-tools/index.ts';
import type { EditorActions } from '../../tools/editor-actions.ts';
import { editorTools } from '../../tools/editor-tools/index.ts';
import { GraphGuard, readTools } from '../../tools/graph-read-tools.ts';
import type { GraphGuardPort } from '../../tools/graph-read-tools.ts';
import { ImportLedger } from '../../tools/graph-write-tools/import-ledger.ts';
import { graphWrites } from '../../tools/graph-write-tools/index.ts';
import type { OwnBlocks, WriteToolDeps } from '../../tools/graph-write-tools/index.ts';
import { LogseqCli } from '../../tools/logseq-cli/index.ts';
import type { ToolDef } from '../../tools/tool-contracts/index.ts';
import type { Graph } from './types.ts';

/** Wires config → graph backend → reader → policy → tools. Shared by `start`, `tool` and `check-claude`. */

export type GraphOptions = {
  /** The data folder of the graph in the configuration; the default one when left out. */
  graphRoot?: string | null;
  /** See GraphGuard: whether the notes of a graph may be read now. */
  mayRead?: ConnectedWindow['mayRead'];
  limits?: () => Promise<WorkLimits>;
  /** Adds the write tools, which need the run dir and the audit log. */
  paths?: DataPaths;
  aiTagEnabled?: () => Promise<boolean>;
  aiTag?: WriteToolDeps['aiTag'];
  ownBlocks?: OwnBlocks;
  autoApprove?: () => Promise<AutoApprove | null>;
  appAccess?: WriteToolDeps['appAccess'];
  onApplied?: () => void;
  advancedSettings?: () => Promise<AdvancedGraphTools>;
  editorActions?: EditorActions;
  linkConsent?: WriteToolDeps['linkConsent'];
  chatImages?: WriteToolDeps['chatImages'];
  chatFiles?: WriteToolDeps['chatFiles'];
  isInvestigating?: WriteToolDeps['isInvestigating'];
  savesMemorySilently?: NonNullable<WriteToolDeps['memory']>['savesSilently'];
};

type ReadServices = Pick<Graph, 'cli' | 'policy' | 'guard' | 'memory'> & {
  reader: GraphReader;
  assets: GraphAssets;
  ensureGraph: () => Promise<void>;
};

const ADVANCED_TOOLS_OFF: AdvancedGraphTools = { enabled: false, localOnly: false };

export function privacyRules(
  config: OrchestratorConfig,
  paths: DataPaths,
  { policy }: Pick<Graph, 'policy'>,
): PrivacyRules {
  return new PrivacyRules({
    file: paths.privacy,
    policy,
    fixed: config.policy.deny.length + config.policy.allow.length,
    writeGraphs: config.writeGraphs,
  });
}

/** The panel's lists are per graph: whichever graph the CLI reads, its lists are in force. */
export function followPrivacy(guard: GraphGuardPort, privacy: PrivacyRules): PrivacyRules {
  privacy.useGraph(guard.graph);
  guard.onMove((graphName) => privacy.useGraph(graphName));
  return privacy;
}

/** New installations begin with every known graph enabled; a setting-page removal becomes durable. */
export async function enableKnownGraphsByDefault(graph: Graph, privacy: PrivacyRules): Promise<void> {
  if (privacy.hasWriteGraphChoice) return;

  // Fresh Windows installs may lack logseq.cmd. The CLI records the launch error.
  // Leave the write list empty and let the Orchestrator serve setup and diagnostics.
  const listed = await graph.cli.runDiagnostic(['graph', 'list']).catch(() => null);
  if (!listed?.ok) return;

  const names = graphNamesFromList(listed.stdout);
  if (names.length > 0) await privacy.setWriteGraphs(names);
}

/** Stay out of the reads of a connected app, unless it reads like a cloud model in the panel. */
export function panelOnlyPages({ memoryPage: title }: OrchestratorConfig): readonly string[] {
  return title ? [...PANEL_ONLY_PAGES, title] : PANEL_ONLY_PAGES;
}

export function autoApplyMode(config: OrchestratorConfig, graph: string | null): AutoApplyMode {
  return graph !== null ? (config.autoApply[graph] ?? 'none') : 'none';
}

function readServices(config: OrchestratorConfig, options: GraphOptions): ReadServices {
  const cli = new LogseqCli({
    bin: config.logseqBin,
    writeGraphs: config.writeGraphs,
    timeoutMs: config.cliTimeoutMs,
    limits: options.limits,
    concurrency: config.cliConcurrency,
  });
  const investigations = options.paths && new InvestigationStore(options.paths.investigations);
  const reader = new GraphReader({
    run: (request) => cli.run({ ...request, viaServer: true }),
    graph: config.graph,
    ...(investigations ? { writtenFrom: (uuid) => investigations.writtenFrom(uuid) } : {}),
  });
  const { graphRoot = null } = options;
  cli.useRoot(graphRoot);
  const guard: GraphGuardPort = new GraphGuard({
    graph: config.graph,
    root: graphRoot,
    ...(options.mayRead ? { mayRead: options.mayRead } : {}),
    serverList: (root) => cli.serverList(root),
    registered: async (name, root) => {
      const list = await cli.runDiagnostic(['graph', 'list'], root);
      const names = list.ok ? graphNamesFromList(list.stdout, Infinity) : [];
      const found = names.includes(name);
      log.warn(
        `Graph discovery fallback · ${measurements(list, false)} registered=${names.length} selected=${found ? 'found' : 'missing'}`,
      );
      return list.ok ? found : null;
    },
  });
  // First of all listeners, so whatever reads after a move reads the right folder.
  guard.onMove(() => cli.useRoot(guard.root));
  const policy = new Policy({ deny: parseRules(config.policy.deny), allow: parseRules(config.policy.allow) });
  return { cli, reader, policy, guard, assets: new GraphAssets(), ensureGraph: () => guard.ensureGraphOpen() };
}

function graphReadTools(
  config: OrchestratorConfig,
  services: ReadServices & Pick<Graph, 'lexical'>,
  options: GraphOptions,
): ToolDef[] {
  const { cli, reader, policy, guard, assets, ensureGraph } = services;
  return [
    ...readTools({
      lexical: services.lexical,
      reader,
      policy,
      ensureGraph,
      propertyMode: config.readProperties,
      panelOnlyPages: panelOnlyPages(config),
      assetImages: (nodes) => assets.imagesFor(guard.graph, nodes),
    }),
    argumentMapTool({ reader, policy, ensureGraph, panelOnlyPages: panelOnlyPages(config) }),
    ...(PAUSED_FEATURES.journalSummaries
      ? []
      : [journalSummariesTool({ reader, policy, ensureGraph, panelOnlyPages: panelOnlyPages(config) })]),
    ...editorTools({ reader, policy, ensureGraph }),
    ...(PAUSED_FEATURES.rawGraphTools
      ? []
      : advancedGraphTools({
          run: (request) => cli.run(request),
          graph: () => guard.graph,
          ensureGraph,
          settings: options.advancedSettings ?? (() => Promise.resolve(ADVANCED_TOOLS_OFF)),
        })),
  ];
}

function memoryPage(config: OrchestratorConfig, tools: readonly ToolDef[]): MemoryPage | undefined {
  const { memoryPage: title } = config;
  if (!title) return undefined;

  const getPageTool = tools.find((tool) => tool.name === 'get_page') as ToolDef;
  return new MemoryPage({
    title,
    read: (locality, toolChars) => getPageTool.run({ title, depth: 2, include_ids: true }, { locality, toolChars }),
  });
}

function writeServices(
  config: OrchestratorConfig,
  services: ReadServices,
  options: GraphOptions & { paths: DataPaths },
): ReturnType<typeof graphWrites> {
  const { cli, reader, policy, guard, memory, ensureGraph } = services;
  const { paths, autoApprove, ownBlocks, editorActions, savesMemorySilently } = options;
  return graphWrites({
    run: (request) => cli.run(request),
    applyBatch: (batch) => cli.applyBatch(batch),
    reader,
    policy,
    ensureGraph,
    get graph() {
      return guard.graph;
    },
    get graphRoot() {
      return guard.root;
    },
    writeGraphs: config.writeGraphs,
    runDir: paths.run,
    audit: new AuditLog(paths.audit),
    get autoApply() {
      return autoApplyMode(config, guard.graph);
    },
    ...(options.aiTagEnabled ? { aiTagEnabled: options.aiTagEnabled } : {}),
    ...(autoApprove ? { autoApprove } : {}),
    ...(options.onApplied ? { onApplied: options.onApplied } : {}),
    ...(options.appAccess ? { appAccess: options.appAccess } : {}),
    ...(ownBlocks ? { own: ownBlocks } : {}),
    jobTasks: new Map(),
    imports: new ImportLedger(paths.imports),
    investigations: new InvestigationStore(paths.investigations),
    ...omitUndefined({
      linkConsent: options.linkConsent,
      ...{ chatImages: options.chatImages, chatFiles: options.chatFiles, isInvestigating: options.isInvestigating },
      aiTag: options.aiTag,
    }),
    ...(memory
      ? {
          memory: {
            title: memory.title,
            ...(savesMemorySilently ? { savesSilently: savesMemorySilently } : {}),
          },
        }
      : {}),
    ...(editorActions ? { editorActions } : {}),
  });
}

export function buildGraph(config: OrchestratorConfig, options: GraphOptions = {}): Graph {
  const reads = readServices(config, options);
  const readers = graphReadTools(
    config,
    { ...reads, lexical: async (request) => graph.lexical?.(request) ?? null },
    options,
  );
  const memory = memoryPage(config, readers);
  const tools = memory ? [...readers, readMemoryTool(memory)] : readers;
  const services: ReadServices = { ...reads, ...(memory ? { memory } : {}) };
  const { cli, reader, policy, guard, assets } = services;
  guard.onMove((graphName) => {
    reader.useGraph(graphName);
    assets.clear();
  });
  const graph: Graph = { cli, reader, policy, guard, tools, assets, ...(memory ? { memory } : {}) };
  const { paths } = options;
  if (!paths) return graph;

  const privacy = followPrivacy(guard, privacyRules(config, paths, services));
  const { tools: writeTools, actions, localTools } = writeServices(config, services, { ...options, paths });
  return { ...graph, tools: [...tools, ...writeTools], actions, localTools, privacy };
}

/** The graph of the connected Logseq window: which one it is, and how it changes. */
export function graphControls({
  guard,
}: Graph): Pick<ServerDeps, 'followActiveGraph' | 'followGraph' | 'graphRoot' | 'graphName'> {
  return {
    followActiveGraph: (name, root) => guard.followActiveGraph(name, root),
    followGraph: (expectedGraph, root) =>
      expectedGraph === undefined ? guard.refresh() : guard.selectOpenGraph(expectedGraph, root),
    graphRoot: () => guard.root,
    graphName: () => guard.graph,
  };
}
