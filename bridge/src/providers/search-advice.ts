import { NORMAL_SEARCH } from '../../../core/src/contracts/search-settings.ts';
import type { SearchSettings } from '../../../core/src/contracts/search-settings.ts';
import { KRAKEN_ALL_LEVELS } from '../../../core/src/contracts/work-limits.ts';

/** The user's search settings in words. The numbers of searches, links and web pages are the least to do. */

const ADVICE_INTRO = 'How the user wants you to search for this message, in place of your usual habits:';

export function countOf(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function passesAdvice(passes: number): string {
  if (passes === 1) return 'Passes: 1.';

  return `Passes: up to ${passes}. After each pass, search again with the names and words you found, for what is still open. Stop early when a pass brings nothing new.`;
}

export function wordingAdvice(rephrasings: number): string {
  if (rephrasings === 0) return 'Wordings: search with one wording only.';

  return `Wordings: search for the question as it is, then in ${countOf(rephrasings, 'other wording')}.`;
}

function leastSearchesAdvice({ searches, wordSearches }: SearchSettings): string | null {
  const least = [
    ...(searches > 0 ? [`${searches} with search_knowledge`] : []),
    ...(wordSearches > 0 ? [`${wordSearches} with search_blocks`] : []),
  ];
  if (least.length === 0) return null;

  return `Fewest searches, when the answer needs the notes: ${least.join(' and ')}. Make more where it helps, and never repeat one.`;
}

/** The levels are the least to do: no tool refuses a page that is further away. */
export function levelAdvice(count: number, what: string): string {
  if (count === 0) return `${what} are yours to follow or leave.`;
  if (count === KRAKEN_ALL_LEVELS) return `follow ${what} with no level limit, until no unread page is left.`;

  return `follow ${what} at least ${countOf(count, 'level')} from the starting pages, and further where it helps.`;
}

/** Told in every chat with settings, because the system prompt names no number of levels. */
function linkAdvice({ levelsUp, levelsDown }: SearchSettings): string | null {
  if (levelsUp === 0 && levelsDown === 0) return null;

  return `Links, when the answer needs the notes. Up: ${levelAdvice(levelsUp, 'backlinks')} Down: ${levelAdvice(levelsDown, 'outgoing links')}`;
}

export function webAdvice({ webSearches, webPages }: SearchSettings): string | null {
  const least = [
    ...(webSearches > 0 ? [countOf(webSearches, 'web search', 'web searches')] : []),
    ...(webPages > 0 ? [countOf(webPages, 'opened page')] : []),
  ];
  if (least.length === 0) return null;

  return `Web, when the answer needs it: at least ${least.join(' and ')}, and more where it helps.`;
}

/** For the search agent, whose number of wordings is the least to do. */
function agentWordingAdvice({ rephrasings }: SearchSettings): string {
  if (rephrasings === 0) return wordingAdvice(rephrasings);

  return `Wordings: search for the question as it is, then in at least ${countOf(rephrasings, 'other wording')}. Search more when parts of the question are still open.`;
}

export function noteSearchAdvice(settings: SearchSettings): (string | null)[] {
  return [passesAdvice(settings.passes), agentWordingAdvice(settings), leastSearchesAdvice(settings)];
}

/** Apart from the links, only what differs from how every chat searches: the system prompt describes that. */
export function searchAdvice(settings: SearchSettings | undefined, searchesWeb: boolean): string {
  if (!settings) return '';

  const { passes, rephrasings } = settings;
  const lines = [
    passes === NORMAL_SEARCH.passes ? null : passesAdvice(passes),
    rephrasings === NORMAL_SEARCH.rephrasings ? null : wordingAdvice(rephrasings),
    leastSearchesAdvice(settings),
    linkAdvice(settings),
    searchesWeb ? webAdvice(settings) : null,
  ].filter((line) => line !== null);
  return lines.length > 0 ? `${ADVICE_INTRO}\n${bullets(lines)}\n\n` : '';
}

export function bullets(lines: readonly (string | null)[]): string {
  return lines
    .filter((line) => line !== null)
    .map((line) => `- ${line}`)
    .join('\n');
}
