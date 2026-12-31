import { isRecord } from '../shared/guards.ts';

/**
 * What the chat panel in Logseq and the one in the Logseq AI app share through the Orchestrator: the open tabs
 * (both ways) and the plugin's chat preferences (Logseq to the app only; the app has no settings page and
 * must not change approval rules). What a reply shows is not among them: each panel has a gear for that.
 */

/** The plugin's stored preferences the app follows, under the names Logseq stores them by. */
export const SHARED_PREFERENCE_KEYS = [
  'appearanceFont',
  'appearanceSize',
  'appearanceFloatingFont',
  'appearanceFloatingSize',
  'appearanceFloatingLabelSize',
  'appearanceAppSize',
  'appearanceAppLabelSize',
  'appearanceLightBackground',
  'appearanceLightText',
  'appearanceDarkBackground',
  'appearanceDarkText',
  'defaultEffort',
  'prefDefaultProvider',
  'prefDefaultModel',
  'prefIncludePage',
  'prefContext',
  'prefSearchModes',
  'maxFoundPictures',
  'allowInternetImages',
  'chatAnswersPerSearch',
  'krakenLevelsUp',
  'krakenLevelsDown',
  'krakenReportTokens',
  'krakenWeb',
  'chatAutoWrites',
  'chatAutoEdits',
  'chatAutoDeletes',
  'keyMicrophone',
  'keyPrevTab',
  'keyNextTab',
  'keyCloseTab',
  'keyNewChat',
] as const;

export type SharedPreferenceKey = (typeof SHARED_PREFERENCE_KEYS)[number];
export type SharedPreferences = Partial<Record<SharedPreferenceKey, string | number | boolean>>;

/** Which panel wrote the layout last. */
export type PanelStateWriter = 'plugin' | 'app';

export type SharedLayout = {
  /** The tab layout as the panel saves it (JSON), without browser-local tabs. */
  text: string;
  /** Goes up with every write, so each panel applies only layouts newer than the last it saw. */
  revision: number;
  by: PanelStateWriter;
};

export type PanelState = { layout: SharedLayout | null; preferences: SharedPreferences };

/** A layout is a few kilobytes; this keeps a bad client from filling the Orchestrator's disk. */
export const MAX_SHARED_LAYOUT_CHARS = 200_000;
/** The longest is the list of the user's search modes. */
const MAX_PREFERENCE_CHARS = 16_000;

function preferenceValue(value: unknown): string | number | boolean | undefined {
  if (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) return value;

  return typeof value === 'string' && value.length <= MAX_PREFERENCE_CHARS ? value : undefined;
}

/** Only the known keys with plain values; anything else is dropped. */
export function parseSharedPreferences(value: unknown): SharedPreferences {
  if (!isRecord(value)) return {};

  const preferences: SharedPreferences = {};

  for (const key of SHARED_PREFERENCE_KEYS) {
    const kept = preferenceValue(value[key]);
    if (kept !== undefined) preferences[key] = kept;
  }

  return preferences;
}

export function parseSharedLayout(value: unknown): SharedLayout | null {
  if (!isRecord(value)) return null;

  const { text, revision, by } = value;
  const isValid =
    typeof text === 'string' &&
    text.length <= MAX_SHARED_LAYOUT_CHARS &&
    typeof revision === 'number' &&
    Number.isSafeInteger(revision) &&
    (by === 'plugin' || by === 'app');
  return isValid ? { text, revision, by } : null;
}

export function parsePanelState(value: unknown): PanelState {
  const record = isRecord(value) ? value : {};
  return { layout: parseSharedLayout(record.layout), preferences: parseSharedPreferences(record.preferences) };
}

/** Transient references only. The Orchestrator resolves them through the same privacy checks as chat pins. */
export type PageRefs = { main: string | null; sidebar: { uuid: string; collapsed: boolean }[] };
