import { chainOf, isPage } from '../graph/graph-entities.ts';
import type { GNode } from '../graph/graph-entities.ts';
import { toJournalDay } from '../shared/journal-day.ts';

export type SearchScope = {
  source: 'all' | 'journals' | 'pages' | 'tasks';
  date: 'journal' | 'created' | 'updated';
  from: string;
  to: string;
  /** In a chat of a project: also search outside it. */
  everywhere?: boolean;
  project?: string;
};

export const ALL_NOTES: SearchScope = { source: 'all', date: 'created', from: '', to: '' };
const SCOPE_HEADER =
  /^\[Note search: (all|journals|pages|tasks), (journal|created|updated) (\d{4}-\d\d-\d\d|any) to (\d{4}-\d\d-\d\d|any)(?:(, outside the project too)|, project ([\da-fA-F]{8}-[\da-fA-F]{4}-[\da-fA-F]{4}-[\da-fA-F]{4}-[\da-fA-F]{12}))?\]\n/u;

export function searchProject(scope: SearchScope | undefined, home: string | undefined): string | undefined {
  return scope?.everywhere ? undefined : (scope?.project ?? home);
}

function projectHeader(scope: SearchScope): string {
  if (scope.project) return `, project ${scope.project}`;

  return scope.everywhere ? ', outside the project too' : '';
}

/** A visible request constraint carried with queued messages, never a grant of access. */
export function scopedQuestion(text: string, scope?: SearchScope): string {
  if (!scope || (scope.source === 'all' && !scope.from && !scope.to && !scope.everywhere && !scope.project)) {
    return text;
  }

  const reach = projectHeader(scope);

  return `[Note search: ${scope.source}, ${scope.date} ${scope.from || 'any'} to ${scope.to || 'any'}${reach}]\n${text}`;
}

export function splitQuestion(text: string): { query: string; scope?: SearchScope } {
  const match = SCOPE_HEADER.exec(text);
  if (!match) return { query: text };

  const [header, source, date, from, to, everywhere, project] = match;
  return {
    query: text.slice(header.length),
    scope: {
      source: source as SearchScope['source'],
      date: date as SearchScope['date'],
      from: from === 'any' ? '' : (from ?? ''),
      to: to === 'any' ? '' : (to ?? ''),
      ...(project ? { project } : {}),
      ...(everywhere ? { everywhere: true } : {}),
    },
  };
}

function localDay(timestamp: number | null): number | null {
  if (timestamp === null) return null;

  const date = new Date(timestamp);
  return toJournalDay({ year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() });
}

function matchesSource(node: GNode, source: SearchScope['source'], journal: number | null): boolean {
  switch (source) {
    case 'journals':
      return Boolean(journal);
    case 'pages':
      return !journal;
    case 'tasks':
      return Boolean(node.status);
    case 'all':
      return true;
  }
}

function matchesDate(day: number | null, scope: SearchScope): boolean {
  if (!scope.from && !scope.to) return true;

  return (
    day !== null &&
    (!scope.from || day >= Number(scope.from.replaceAll('-', ''))) &&
    (!scope.to || day <= Number(scope.to.replaceAll('-', '')))
  );
}

function needsPage(scope: SearchScope): boolean {
  return (
    scope.source === 'pages' ||
    scope.source === 'journals' ||
    (scope.date === 'journal' && Boolean(scope.from || scope.to))
  );
}

export function inSearchScope(
  node: GNode,
  scope: SearchScope | undefined,
  canReadPage: (page: GNode) => boolean,
): boolean {
  if (!scope) return true;

  // A tag can permit just one block. Do not let date probes identify its withheld journal.
  let journal: number | null = null;

  if (needsPage(scope)) {
    const page = isPage(node) ? node : chainOf(node).at(-1);
    if (!page || !isPage(page) || !canReadPage(page)) return false;

    journal = page.journalDay;
  }

  if (!matchesSource(node, scope.source, journal)) return false;

  const day = scope.date === 'journal' ? journal : localDay(scope.date === 'created' ? node.createdAt : node.updatedAt);
  return matchesDate(day, scope);
}
