import { isRecord } from '../shared/guards.ts';
import { conditionProblem } from './condition/index.ts';
import { MAX_TRIGGER_ABOUT_CHARS, MAX_TRIGGER_NAME_CHARS, TRIGGER_TEXT } from './trigger-constants.ts';

/**
 * When a job starts because of a note. For what the simple rules can't say, a model writes a condition as code from the
 * user's own sentence. The user can read and change it, and it runs in the small interpreter of `condition/`.
 */

/** What a condition is asked about: each changed note, or each page on which something changed. */
export const CONDITION_SCOPES = ['note', 'page'] as const;
export type ConditionScope = (typeof CONDITION_SCOPES)[number];
export type CodeRule = {
  on: 'code';
  per: ConditionScope;
  code: string;
  /** The condition in one sentence, by whoever wrote the code. Empty after the user changed the code. */
  about: string;
};

export type TriggerRule =
  /** A note gets this tag. */
  | { on: 'tag'; tag: string }
  /** A task becomes this status, optionally only a task with this tag. */
  | { on: 'status'; status: string; tag?: string }
  /** Something changes on this page. */
  | { on: 'page'; page: string }
  /** The first writing in today's journal. */
  | { on: 'journal' }
  /** The assignee of a task is this page. */
  | { on: 'assigned'; to: string }
  | CodeRule;
/** Rules that compare a note with a name. */
export type SimpleRule = Exclude<TriggerRule, CodeRule>;

/** What a rule looks at, as the note is now. */
export type TriggerNote = {
  title: string;
  tags: readonly string[];
  status: string | null;
  page: string;
  journalDay: number | null;
  assignees: readonly string[];
};

type RawRule = Readonly<Record<string, unknown>>;
type RuleKind = TriggerRule['on'];

const LINE_BREAKS = /[\r\n\u2028\u2029\0]/u;
const TAG_MARK = /^#/u;

function nameFrom(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > MAX_TRIGGER_NAME_CHARS || LINE_BREAKS.test(value)) return null;

  return value.trim() || null;
}

function tagFrom(value: unknown): string | null {
  return nameFrom(nameFrom(value)?.replace(TAG_MARK, ''));
}

function hasOnlyKeys(raw: RawRule, keys: readonly string[]): boolean {
  return Object.keys(raw).every((key) => keys.includes(key));
}

function codeRule({ per, code, about }: RawRule): TriggerRule | null {
  const scope = CONDITION_SCOPES.find((candidate) => candidate === per);
  if (!scope || typeof code !== 'string' || typeof about !== 'string') return null;
  if (about.length > MAX_TRIGGER_ABOUT_CHARS || LINE_BREAKS.test(about) || conditionProblem(code) !== null) return null;

  return { on: 'code', per: scope, code: code.trim(), about: about.trim() };
}

function statusRule({ status: rawStatus, tag: rawTag }: RawRule): TriggerRule | null {
  const status = nameFrom(rawStatus);
  if (status === null) return null;
  if (rawTag === undefined) return { on: 'status', status };

  const tag = tagFrom(rawTag);
  return tag === null ? null : { on: 'status', status, tag };
}

type RuleReader = { keys: readonly string[]; read: (raw: RawRule) => TriggerRule | null };

const RULE_READERS: Readonly<Record<RuleKind, RuleReader>> = {
  tag: {
    keys: ['tag'],
    read: (raw) => {
      const tag = tagFrom(raw['tag']);
      return tag === null ? null : { on: 'tag', tag };
    },
  },
  status: { keys: ['status', 'tag'], read: statusRule },
  page: {
    keys: ['page'],
    read: (raw) => {
      const page = nameFrom(raw['page']);
      return page === null ? null : { on: 'page', page };
    },
  },
  journal: { keys: [], read: () => ({ on: 'journal' }) },
  assigned: {
    keys: ['to'],
    read: (raw) => {
      const to = nameFrom(raw['to']);
      return to === null ? null : { on: 'assigned', to };
    },
  },
  code: { keys: ['per', 'code', 'about'], read: codeRule },
};

function isRuleKind(value: unknown): value is RuleKind {
  return typeof value === 'string' && Object.hasOwn(RULE_READERS, value);
}

/** Strict, because the value can come from a model or from HTTP. Null for anything that is not exactly a rule. */
export function parseTriggerRule(value: unknown): TriggerRule | null {
  if (!isRecord(value) || !isRuleKind(value['on'])) return null;

  const { keys, read } = RULE_READERS[value['on']];
  return hasOnlyKeys(value, ['on', ...keys]) ? read(value) : null;
}

function isSame(first: string | null, second: string): boolean {
  return first?.trim().toLowerCase() === second.toLowerCase();
}

function includesName(names: readonly string[], name: string): boolean {
  return names.some((candidate) => isSame(candidate, name));
}

/** These start once when they become true, such as a tag that a note gets. */
export function isStateRule({ on }: TriggerRule): boolean {
  return on === 'tag' || on === 'status' || on === 'assigned';
}

/** Every change on such a page counts, so a wait begins anew with each one. */
export function startsAgainWithEachChange({ on }: TriggerRule): boolean {
  return on === 'page';
}

/** `today` is a journal day such as 20261224. Whether the rule only now became true is for the caller to know. */
export function matchesTrigger(rule: SimpleRule, note: TriggerNote, today: number): boolean {
  switch (rule.on) {
    case 'tag':
      return includesName(note.tags, rule.tag);
    case 'status':
      return isSame(note.status, rule.status) && (rule.tag === undefined || includesName(note.tags, rule.tag));
    case 'page':
      return isSame(note.page, rule.page);
    case 'journal':
      return note.journalDay === today;
    case 'assigned':
      return includesName(note.assignees, rule.to);
  }
}

/** The rule as one plain sentence, which the user checks before the job is saved. */
export function describeTrigger(rule: TriggerRule): string {
  switch (rule.on) {
    case 'tag':
      return TRIGGER_TEXT.tag(rule.tag);
    case 'status':
      return TRIGGER_TEXT.status(rule.status, rule.tag);
    case 'page':
      return TRIGGER_TEXT.page(rule.page);
    case 'journal':
      return TRIGGER_TEXT.journal;
    case 'assigned':
      return TRIGGER_TEXT.assigned(rule.to);
    case 'code':
      return rule.about || TRIGGER_TEXT.code[rule.per];
  }
}
