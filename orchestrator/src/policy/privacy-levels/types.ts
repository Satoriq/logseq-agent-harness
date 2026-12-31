import type { Policy } from '../privacy-policy/index.ts';
import type { PrivacyPills, PrivacyStaticRules } from '../../../../core/src/policy/privacy-levels.ts';

/** The Local, Cloud and None lists from the plugin settings, as you typed them. */
export type Pills = PrivacyPills;

/** Everything the panel sends for one graph. A graph synced by an older panel has no static rules. */
export type GraphPrivacy = { pills: Pills; staticRules?: PrivacyStaticRules };

export type PrivacyRulesOptions = {
  file: string;
  policy: Policy;
  fixed: number;
  writeGraphs?: string[];
};

/**
 * `rules` are the lists saved before the panel synced its own (used only for a graph the panel
 * hasn't synced yet); `syncedGraphs` are the graphs whose lists came from the panel.
 */
export type PrivacyState = {
  rules: Pills;
  fixed: number;
  writeGraphs: string[];
  syncedGraphs: string[];
  /** This Orchestrator also takes a graph's deny and allow rules; an older one would drop them without a word. */
  acceptsStaticRules: true;
};
export type StoredPrivacy = { pills: Pills; writeGraphs?: string[]; graphs: Map<string, GraphPrivacy> };
