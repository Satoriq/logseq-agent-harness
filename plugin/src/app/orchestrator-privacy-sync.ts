import { normalizePrivacyPills } from '../../../core/src/policy/privacy-levels.ts';
import type { OrchestratorPrivacySync, PrivacyPills } from '../../../core/src/policy/privacy-levels.ts';
import type { PluginPrivacySnapshot, PluginPrivacySnapshotUpdater } from '../engine/privacy-store/index.ts';

const GRAPH_NAME_PREFIX = /^logseq_db_/u;

/**
 * One privacy list for both engines. The panel's per-graph lists (Settings)
 * are the source; the Orchestrator stores a copy per graph and enforces it on
 * everything it reads, including pages Claude or Codex open themselves.
 *
 * The Orchestrator also kept an older single list. On a graph's first sync its
 * None and Local rules and its banned words are added to the panel's lists,
 * because those only ever hide more. A Cloud list hides everything it doesn't
 * name, so an empty one never replaces a filled one.
 */

export type OrchestratorPrivacyState = {
  graph?: string | null;
  bannedWords?: string[];
  privacy?: { rules: PrivacyPills; syncedGraphs?: string[]; acceptsStaticRules?: boolean };
};

export type OrchestratorPrivacyPort = {
  settings(): Promise<OrchestratorPrivacyState>;
  syncPrivacy(sync: OrchestratorPrivacySync): Promise<unknown>;
};

export type OrchestratorPrivacySyncOptions = {
  orchestrator: OrchestratorPrivacyPort;
  /** Tells the Orchestrator that the window shows this graph. It reads no note there until the lists arrive. */
  openGraph: () => Promise<unknown>;
  /** The graph as the plugin names it (`logseq_db_<name>`). */
  graph: string;
  load: (graph: string) => Promise<PluginPrivacySnapshot>;
  update: (graph: string, update: PluginPrivacySnapshotUpdater) => Promise<PluginPrivacySnapshot>;
};

const key = (rule: string): string => (rule.trim().startsWith('/') ? rule.trim() : rule.trim().toLowerCase());

/** Logseq names a DB graph `logseq_db_<name>` in the app; the CLI, and so the Orchestrator, use `<name>`. */
export function orchestratorGraphName(pluginGraph: string): string {
  return pluginGraph.replace(GRAPH_NAME_PREFIX, '');
}

/**
 * One Cloud list from two. With both filled, a rule counts when both have it; disjoint lists require
 * a decision before the panel can send any notes. An empty list restricts nothing, so the filled one stays.
 */
function mergeCloudRules(own: readonly string[], orchestrator: readonly string[]): string[] {
  if (own.length === 0) return [...orchestrator];
  if (orchestrator.length === 0) return [...own];

  const orchestratorKeys = new Set(orchestrator.map(key));
  const common = own.filter((rule) => orchestratorKeys.has(key(rule)));

  if (!common.length) {
    throw new Error(
      'The Cloud lists have no shared rules. Choose matching Cloud rules in the panel and Orchestrator before syncing.',
    );
  }

  return common;
}

/**
 * Adds the Orchestrator's None and Local rules to the panel's lists. A rule already
 * in a looser list moves to the stricter one (None, then Local); nothing ever
 * moves the other way.
 */
export function mergeRestrictions(own: PrivacyPills, orchestrator: PrivacyPills): PrivacyPills {
  const none = [...own.none];
  for (const rule of orchestrator.none) if (!none.some((existing) => key(existing) === key(rule))) none.push(rule);
  const noneKeys = new Set(none.map(key));
  const local = own.local.filter((rule) => !noneKeys.has(key(rule)));

  for (const rule of orchestrator.local) {
    if (!noneKeys.has(key(rule)) && !local.some((existing) => key(existing) === key(rule))) local.push(rule);
  }

  const stricter = new Set([...noneKeys, ...local.map(key)]);
  const mergedCloud = mergeCloudRules(own.cloud, orchestrator.cloud);
  const cloud = mergedCloud.filter((rule) => !stricter.has(key(rule)));
  // Emptying the list would open every note to cloud models. Local and None win over Cloud anyway.
  return normalizePrivacyPills({ local, cloud: cloud.length > 0 ? cloud : mergedCloud, none });
}

function mergeWords(own: readonly string[], orchestrator: readonly string[]): string[] {
  const words = [...own];

  for (const word of orchestrator) {
    if (!words.some((existing) => key(existing) === key(word))) words.push(word);
  }

  return words;
}

const samePills = (first: PrivacyPills, second: PrivacyPills): boolean =>
  JSON.stringify(first) === JSON.stringify(second);

type OrchestratorLists = NonNullable<OrchestratorPrivacyState['privacy']>;

/** An Orchestrator that keeps per-graph lists always reports which graphs it has; an older one would refuse them. */
function requireLists({ privacy }: OrchestratorPrivacyState): OrchestratorLists {
  if (privacy && Array.isArray(privacy.syncedGraphs)) return privacy;

  throw new Error('this Orchestrator is too old to receive your privacy lists. Restart it so it runs 0.28.95 or newer');
}

/** The first sync of a graph: what the Orchestrator has so far is added to the panel's lists and saved there. */
async function mergeFirstSync(
  { graph, load, update }: OrchestratorPrivacySyncOptions,
  state: OrchestratorPrivacyState,
): Promise<PluginPrivacySnapshot> {
  const { rules } = requireLists(state);
  const words = state.graph === orchestratorGraphName(graph) ? (state.bannedWords ?? []) : [];

  const snapshot = await load(graph);
  const pills = mergeRestrictions(snapshot.pills, rules);
  const bannedWords = mergeWords(snapshot.bannedWords, words);
  if (samePills(pills, snapshot.pills) && bannedWords.length === snapshot.bannedWords.length) return snapshot;

  return update(graph, (current) => ({
    ...current,
    pills: mergeRestrictions(current.pills, rules),
    bannedWords: mergeWords(current.bannedWords, words),
  }));
}

/**
 * Opens the graph on the Orchestrator, then sends its lists. The Orchestrator itself reads nothing in between, because the lists
 * it still has can be old or belong to another graph of the same name. Throws when it can't take them, so the caller
 * stops before any note reaches an Orchestrator model.
 */
export async function syncOrchestratorPrivacy(options: OrchestratorPrivacySyncOptions): Promise<PluginPrivacySnapshot> {
  const { orchestrator, graph, openGraph, load } = options;
  const orchestratorGraph = orchestratorGraphName(graph);
  await openGraph();
  // Only the open graph shows its older banned words, and a first sync has to keep them.
  const state = await orchestrator.settings();
  const { syncedGraphs = [], acceptsStaticRules } = requireLists(state);
  const snapshot = syncedGraphs.includes(orchestratorGraph) ? await load(graph) : await mergeFirstSync(options, state);
  const { pills, staticRules, bannedWords } = snapshot;

  if (!acceptsStaticRules && staticRules.deny.length + staticRules.allow.length > 0) {
    throw new Error(
      'this Orchestrator is too old to receive your static privacy rules. Restart it to use the new version',
    );
  }

  await orchestrator.syncPrivacy({ graph: orchestratorGraph, rules: pills, staticRules, bannedWords });
  return snapshot;
}
