import { normalizePrivacyPills } from '../../../core/src/policy/privacy-levels.ts';
import type { BridgePrivacySync, PrivacyPills } from '../../../core/src/policy/privacy-levels.ts';
import type { PluginPrivacySnapshot, PluginPrivacySnapshotUpdater } from '../engine/privacy-store/index.ts';

const GRAPH_NAME_PREFIX = /^logseq_db_/u;

/**
 * One privacy list for both engines. The panel's per-graph lists (Settings)
 * are the source; the Bridge stores a copy per graph and enforces it on
 * everything it reads, including pages Claude or Codex open themselves.
 *
 * The Bridge also kept an older single list. On a graph's first sync its
 * None and Local rules and its banned words are added to the panel's lists,
 * because those only ever hide more. A Cloud list hides everything it doesn't
 * name, so an empty one never replaces a filled one.
 */

export type BridgePrivacyState = {
  graph?: string | null;
  bannedWords?: string[];
  privacy?: { rules: PrivacyPills; syncedGraphs?: string[]; acceptsStaticRules?: boolean };
};

export type BridgePrivacyPort = {
  settings(): Promise<BridgePrivacyState>;
  syncPrivacy(sync: BridgePrivacySync): Promise<unknown>;
};

export type BridgePrivacySyncOptions = {
  bridge: BridgePrivacyPort;
  /** The graph as the plugin names it (`logseq_db_<name>`). */
  graph: string;
  load: (graph: string) => Promise<PluginPrivacySnapshot>;
  update: (graph: string, update: PluginPrivacySnapshotUpdater) => Promise<PluginPrivacySnapshot>;
};

const key = (rule: string): string => (rule.trim().startsWith('/') ? rule.trim() : rule.trim().toLowerCase());

/** Logseq names a DB graph `logseq_db_<name>` in the app; the CLI, and so the Bridge, use `<name>`. */
export function bridgeGraphName(pluginGraph: string): string {
  return pluginGraph.replace(GRAPH_NAME_PREFIX, '');
}

/**
 * One Cloud list from two. With both filled, a rule counts when both have it; disjoint lists require
 * a decision before the panel can send any notes. An empty list restricts nothing, so the filled one stays.
 */
function mergeCloudRules(own: readonly string[], bridge: readonly string[]): string[] {
  if (own.length === 0) return [...bridge];
  if (bridge.length === 0) return [...own];

  const bridgeKeys = new Set(bridge.map(key));
  const common = own.filter((rule) => bridgeKeys.has(key(rule)));

  if (!common.length) {
    throw new Error(
      'The Cloud lists have no shared rules. Choose matching Cloud rules in the panel and Bridge before syncing.',
    );
  }

  return common;
}

/**
 * Adds the Bridge's None and Local rules to the panel's lists. A rule already
 * in a looser list moves to the stricter one (None, then Local); nothing ever
 * moves the other way.
 */
export function mergeRestrictions(own: PrivacyPills, bridge: PrivacyPills): PrivacyPills {
  const none = [...own.none];
  for (const rule of bridge.none) if (!none.some((existing) => key(existing) === key(rule))) none.push(rule);
  const noneKeys = new Set(none.map(key));
  const local = own.local.filter((rule) => !noneKeys.has(key(rule)));

  for (const rule of bridge.local) {
    if (!noneKeys.has(key(rule)) && !local.some((existing) => key(existing) === key(rule))) local.push(rule);
  }

  const stricter = new Set([...noneKeys, ...local.map(key)]);
  const mergedCloud = mergeCloudRules(own.cloud, bridge.cloud);
  const cloud = mergedCloud.filter((rule) => !stricter.has(key(rule)));
  // Emptying the list would open every note to cloud models. Local and None win over Cloud anyway.
  return normalizePrivacyPills({ local, cloud: cloud.length > 0 ? cloud : mergedCloud, none });
}

function mergeWords(own: readonly string[], bridge: readonly string[]): string[] {
  const words = [...own];

  for (const word of bridge) {
    if (!words.some((existing) => key(existing) === key(word))) words.push(word);
  }

  return words;
}

const samePills = (first: PrivacyPills, second: PrivacyPills): boolean =>
  JSON.stringify(first) === JSON.stringify(second);

/**
 * Sends the graph's lists to the Bridge, after a first-sync merge when the
 * Bridge has never received them. Throws when the Bridge can't take them, so
 * the caller stops before any note reaches a Bridge model.
 */
export async function syncBridgePrivacy(options: BridgePrivacySyncOptions): Promise<PluginPrivacySnapshot> {
  const { bridge, graph } = options;
  const bridgeGraph = bridgeGraphName(graph);
  const state = await bridge.settings();

  // A Bridge that keeps per-graph lists always reports which graphs it has; an older one would refuse them.
  if (!state.privacy || !Array.isArray(state.privacy.syncedGraphs)) {
    throw new Error('this Bridge is too old to receive your privacy lists. Restart it so it runs 0.28.95 or newer');
  }

  const bridgePrivacy = state.privacy;
  let snapshot = await options.load(graph);

  if (!state.privacy.syncedGraphs.includes(bridgeGraph)) {
    const pills = mergeRestrictions(snapshot.pills, state.privacy.rules);
    // The Bridge's banned words are per graph too; they belong to the graph it has open.
    const sameGraph = state.graph === bridgeGraph;
    const bannedWords = sameGraph ? mergeWords(snapshot.bannedWords, state.bannedWords ?? []) : snapshot.bannedWords;

    if (!samePills(pills, snapshot.pills) || bannedWords.length !== snapshot.bannedWords.length) {
      snapshot = await options.update(graph, (current) => ({
        ...current,
        pills: mergeRestrictions(current.pills, bridgePrivacy.rules),
        bannedWords: sameGraph ? mergeWords(current.bannedWords, state.bannedWords ?? []) : current.bannedWords,
      }));
    }
  }

  const { pills, staticRules, bannedWords } = snapshot;

  if (!bridgePrivacy.acceptsStaticRules && staticRules.deny.length + staticRules.allow.length > 0) {
    throw new Error('this Bridge is too old to receive your static privacy rules. Restart it to use the new version');
  }

  await bridge.syncPrivacy({ graph: bridgeGraph, rules: pills, staticRules, bannedWords });
  return snapshot;
}
