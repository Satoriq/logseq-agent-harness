import { chainOf, hasUnreadParent, isPage, pageParentsOf } from '../graph/graph-entities.ts';
import type { GNode } from '../graph/graph-entities.ts';
import type { Rule } from './privacy-rules.ts';

/** Where a model invocation will run. Local models may see local-only data. */
export type Locality = 'cloud' | 'local';
export type Visibility = 'hidden' | 'local' | 'cloud';
/** What a model may do with a tag that privacy settings recognize. */
export type TagWrite = 'normal' | 'add-only' | 'blocked';

export type Subject = {
  node: GNode;
  /** Parents, nearest first, ending with the page. Empty when the node is itself a page. */
  chain: GNode[];
};

export type Verdict = { visibility: Visibility; reason: string };
/** The local/cloud/none lists stored outside this pure policy object. */
export type Levels = { local: readonly Rule[]; cloud: readonly Rule[]; none: readonly Rule[] };
export type PolicyOptions = { deny: readonly Rule[]; allow: readonly Rule[] };

export const PRIVATE_TAG = 'private';
export const ACCESS_PROPERTY = 'ai-access';

/** What an `ai-access` value allows. Any other value hides the note (fail closed). */
const MARK_VISIBILITY: ReadonlyMap<string, Visibility> = new Map([
  ['cloud-ok', 'cloud'],
  ['local-only', 'local'],
]);

const RANK: Record<Visibility, number> = { cloud: 0, local: 1, hidden: 2 };

export function stricterVisibility(firstVisibility: Visibility, secondVisibility: Visibility): Visibility {
  return RANK[firstVisibility] >= RANK[secondVisibility] ? firstVisibility : secondVisibility;
}

/** True when a proposed location is at least as private as the current one. */
export function isNoLessRestrictive(nextVisibility: Visibility, currentVisibility: Visibility): boolean {
  return RANK[nextVisibility] >= RANK[currentVisibility];
}

export function visibleTo(visibility: Visibility, locality: Locality): boolean {
  return locality === 'cloud' ? visibility === 'cloud' : visibility !== 'hidden';
}

/** The evaluated node with its parents, and the page it lives on. */
type RuleTarget = {
  nodes: readonly GNode[];
  page: GNode;
  /** Lower-cased names a rule can use for the page: its title, and "work/salary" for a page under "Work". */
  pageNames: readonly string[];
};

const NAMESPACE_SEPARATOR = '/';
/** Logseq's built-in page that holds every namespace. It isn't part of a page's name. */
const NAMESPACE_ROOT = 'library';

/** The reason of a note that no rule names, but that a Cloud list leaves out. */
export const NOT_IN_CLOUD_LIST = 'not in the Cloud list';
const FROM_PRIVATE_SOURCE = 'taken from a note with less access';
const NOT_IN_ALLOW_LIST = 'not in allow list';

/** True when no rule names the note: it is only missing from a Cloud or allow list. */
export function isUnlisted({ reason }: Verdict): boolean {
  return reason === NOT_IN_CLOUD_LIST || reason === NOT_IN_ALLOW_LIST;
}

/** Two rule lists are the same when their texts are: the compiled rules follow from them. */
function sameRules(first: Readonly<Record<string, readonly Rule[]>>, second: typeof first): boolean {
  const sources = (lists: typeof first): string =>
    JSON.stringify(
      Object.keys(lists)
        .sort()
        .map((name) => [name, lists[name]?.map((rule) => rule.source)]),
    );
  return sources(first) === sources(second);
}

function pageNamesOf(page: GNode, parents: readonly GNode[]): string[] {
  const parts = [page, ...parents].map((item) => item.title.toLowerCase()).reverse();
  const paths = [parts, ...(parts.length > 1 && parts[0] === NAMESPACE_ROOT ? [parts.slice(1)] : [])];
  return [
    ...new Set([page.title.toLowerCase(), page.name, ...paths.map((path) => path.join(NAMESPACE_SEPARATOR))]),
  ].filter((name): name is string => Boolean(name));
}

/** `ai-access` marks on the node or any parent only tighten the verdict. */
function stricterMark(verdict: Verdict, nodes: readonly GNode[]): Verdict {
  let strictest = verdict;

  for (const value of nodes.flatMap((node) => node.props.get(ACCESS_PROPERTY) ?? [])) {
    const visibility = MARK_VISIBILITY.get(value.trim().toLowerCase()) ?? 'hidden';

    if (RANK[visibility] > RANK[strictest.visibility]) {
      strictest = { visibility, reason: `${ACCESS_PROPERTY}:: ${value}` };
    }
  }

  return strictest;
}

/**
 * Privacy filter shared by the Companion and future plugin engine. It decides
 * per normalized graph node; graph adapters and storage stay outside it.
 */
export class Policy {
  readonly deny: readonly Rule[];
  readonly allow: readonly Rule[];
  #levels: Levels = { local: [{ kind: 'tag', tag: PRIVATE_TAG, source: `#${PRIVATE_TAG}` }], cloud: [], none: [] };
  #graphRules: PolicyOptions = { deny: [], allow: [] };
  #revision = 0;

  constructor(options: PolicyOptions) {
    this.deny = options.deny;
    this.allow = options.allow;
  }

  /** Changes with every new set of rules, so a read can tell that the rules moved under it. */
  get revision(): number {
    return this.#revision;
  }

  setLevels(levels: Levels): void {
    if (!sameRules(this.#levels, levels)) this.#revision += 1;

    this.#levels = levels;
  }

  /** Rules a graph brings with it, on top of the ones this policy was made with. Each allow list has to match. */
  setGraphRules(rules: PolicyOptions): void {
    if (!sameRules(this.#graphRules, rules)) this.#revision += 1;

    this.#graphRules = rules;
  }

  #denyRules(): Rule[] {
    return [...this.deny, ...this.#graphRules.deny, ...this.#levels.none];
  }

  #allowLists(): (readonly Rule[])[] {
    return [this.allow, this.#graphRules.allow].filter((rules) => rules.length > 0);
  }

  #allRules(): Rule[] {
    const { local, cloud } = this.#levels;
    return [...this.#denyRules(), ...this.#allowLists().flat(), ...local, ...cloud];
  }

  /** Titles of the properties these rules read, `ai-access` first. A graph read has to know them. */
  ruleProperties(): string[] {
    const named = this.#allRules().flatMap((rule) => (rule.kind === 'property' ? [rule.name] : []));
    return [...new Set([ACCESS_PROPERTY, ...named])];
  }

  /** Privacy tags only tighten; a model can never use one to expose a note. */
  tagWrite(name: string): TagWrite {
    const mayLoosen = [...this.#allowLists().flat(), ...this.#levels.cloud].some((rule) => namesTag(rule, name));
    if (mayLoosen) return 'blocked';
    if (name.toLowerCase() === PRIVATE_TAG) return 'add-only';

    const mayTighten = [...this.#denyRules(), ...this.#levels.local].some((rule) => namesTag(rule, name));
    return mayTighten ? 'add-only' : 'normal';
  }

  isProtectedTag(name: string): boolean {
    return this.tagWrite(name) !== 'normal';
  }

  isProtectedProperty(name: string): boolean {
    const title = name.toLowerCase();
    return (
      title === ACCESS_PROPERTY ||
      this.#allRules().some(
        (rule) => (rule.kind === 'property' && rule.name === title) || (rule.kind === 'regex' && rule.re.test(name)),
      )
    );
  }

  /** What a tag does by itself under the rules as they are now: null if it does nothing. */
  tagLevel(name: string): 'hidden' | 'local' | null {
    if (this.#denyRules().some((rule) => namesTag(rule, name))) return 'hidden';

    return this.#levels.local.some((rule) => namesTag(rule, name)) ? 'local' : null;
  }

  evaluate(subject: Subject): Verdict {
    const chain = isPage(subject.node) ? [] : subject.chain;
    const page = isPage(subject.node) ? subject.node : chain.at(-1);
    if (!page || !isPage(page)) return { visibility: 'hidden', reason: 'page unknown' };

    if (!isPage(subject.node) && page.id !== subject.node.pageId) {
      return { visibility: 'hidden', reason: 'parent chain incomplete' };
    }

    if (hasUnreadParent(page)) return { visibility: 'hidden', reason: 'page parents unknown' };

    const parents = pageParentsOf(page);
    const target: RuleTarget = { nodes: [subject.node, ...chain], page, pageNames: pageNamesOf(page, parents) };
    // Marks and tags of the pages above only tighten: they never put a page on an allow list.
    const strictNodes = [...target.nodes, ...parents];
    const strictTarget = { ...target, nodes: strictNodes };
    const hidden = this.#hiddenVerdict(target, strictTarget);
    if (hidden) return hidden;

    return this.#stricterSource(stricterMark(this.#listVerdict(target, strictTarget), strictNodes), target.nodes);
  }

  /** Copied words are never more open than the note they are from. */
  #stricterSource(verdict: Verdict, nodes: readonly GNode[]): Verdict {
    const visibility = nodes
      .flatMap(({ sources }) => sources ?? [])
      .map((source) =>
        // What a deleted note was marked with is unknown. Models on this Mac could read it when it was quoted.
        source === null ? 'local' : this.evaluate({ node: source, chain: chainOf(source) }).visibility,
      )
      .reduce(stricterVisibility, verdict.visibility);
    return visibility === verdict.visibility ? verdict : { visibility, reason: FROM_PRIVATE_SOURCE };
  }

  #hiddenVerdict(target: RuleTarget, strictTarget: RuleTarget): Verdict | null {
    const denied = this.#denyRules().find((rule) => ruleMatches(rule, strictTarget));
    if (denied) return { visibility: 'hidden', reason: `deny ${denied.source}` };

    if (this.#allowLists().some((rules) => !rules.some((rule) => ruleMatches(rule, target)))) {
      return { visibility: 'hidden', reason: NOT_IN_ALLOW_LIST };
    }

    return null;
  }

  #listVerdict(target: RuleTarget, strictTarget: RuleTarget): Verdict {
    const { local, cloud } = this.#levels;
    const matchingLocalRule = local.find((rule) => ruleMatches(rule, strictTarget));
    if (matchingLocalRule) return { visibility: 'local', reason: matchingLocalRule.source };

    if (cloud.length > 0 && !cloud.some((rule) => ruleMatches(rule, target))) {
      return { visibility: 'local', reason: NOT_IN_CLOUD_LIST };
    }

    return { visibility: 'cloud', reason: 'visible' };
  }
}

function namesTag(rule: Rule, name: string): boolean {
  return (rule.kind === 'tag' && rule.tag === name.toLowerCase()) || (rule.kind === 'regex' && rule.re.test(name));
}

function ruleMatches(rule: Rule, { nodes, page, pageNames }: RuleTarget): boolean {
  switch (rule.kind) {
    case 'page':
      return pageNames.includes(rule.title);
    case 'namespace':
      return pageNames.some((name) => name.startsWith(rule.prefix));
    case 'tag':
      // The tag's own page too: a model that may not read #therapy notes shouldn't learn that a
      // #therapy tag exists either (list_tags, search_tags, page lists).
      return page.title.toLowerCase() === rule.tag || nodes.some((node) => hasTag(node, rule.tag));
    case 'journal':
      return isWithinDays(page.journalDay, rule);
    case 'property':
      return nodes.some((node) => hasPropertyValue(node, rule));
    case 'regex':
      return (
        pageNames.some((name) => rule.re.test(name)) || nodes.some((node) => matchesTagOrPropertyName(node, rule.re))
      );
  }
}

function hasTag(node: GNode, tagName: string): boolean {
  return node.tags.some((tag) => tag.title.toLowerCase() === tagName);
}

function isWithinDays(day: number | null, range: { from: number | null; to: number | null }): boolean {
  if (day === null) return false;

  return (range.from === null || day >= range.from) && (range.to === null || day <= range.to);
}

function hasPropertyValue(node: GNode, rule: { name: string; value: string | null }): boolean {
  const values = node.props.get(rule.name);
  if (!values) return false;

  return rule.value === null || values.some((value) => value.trim().toLowerCase() === rule.value);
}

/** Every page has Logseq's own #Page tag, so a regex must skip that built-in tag. */
function matchesTagOrPropertyName(node: GNode, pattern: RegExp): boolean {
  return (
    node.tags.some((tag) => !tag.ident?.startsWith('logseq.class/') && pattern.test(tag.title)) ||
    [...node.props.keys()].some((propertyName) => pattern.test(propertyName))
  );
}
