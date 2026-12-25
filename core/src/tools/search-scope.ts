import { chainOf, isPage } from '../graph/graph-entities.ts';
import type { GNode } from '../graph/graph-entities.ts';
import { journalDayAt } from '../shared/journal-day.ts';

export type SearchScope = {
  source: 'all' | 'journals' | 'pages' | 'tasks';
  date: 'journal' | 'created' | 'updated';
  from: string;
  to: string;
  /** Only the notes of this project. */
  project?: string;
};

export const ALL_NOTES: SearchScope = { source: 'all', date: 'created', from: '', to: '' };
/** Until panel 0.30.291 a header could also say "outside the project too", which is what every search does now. */
const SCOPE_HEADER =
  /^\[Note search: (all|journals|pages|tasks), (journal|created|updated) (\d{4}-\d\d-\d\d|any) to (\d{4}-\d\d-\d\d|any)(?:, outside the project too|, project ([\da-fA-F]{8}-[\da-fA-F]{4}-[\da-fA-F]{4}-[\da-fA-F]{4}-[\da-fA-F]{12}))?\]\n/u;

/** The one project to search: the user's pick for this message, or else the one that the search was given. */
export function searchProject(scope: SearchScope | undefined, given?: string): string | undefined {
  return scope?.project ?? given;
}

/** A visible request constraint carried with queued messages, never a grant of access. */
export function scopedQuestion(text: string, scope?: SearchScope): string {
  if (!scope || (scope.source === 'all' && !scope.from && !scope.to && !scope.project)) {
    return text;
  }

  const reach = scope.project ? `, project ${scope.project}` : '';

  return `[Note search: ${scope.source}, ${scope.date} ${scope.from || 'any'} to ${scope.to || 'any'}${reach}]\n${text}`;
}

export function splitQuestion(text: string): { query: string; scope?: SearchScope } {
  const match = SCOPE_HEADER.exec(text);
  if (!match) return { query: text };

  const [header, source, date, from, to, project] = match;
  return {
    query: text.slice(header.length),
    scope: {
      source: source as SearchScope['source'],
      date: date as SearchScope['date'],
      from: from === 'any' ? '' : (from ?? ''),
      to: to === 'any' ? '' : (to ?? ''),
      ...(project ? { project } : {}),
    },
  };
}

function localDay(timestamp: number | null): number | null {
  return timestamp === null ? null : journalDayAt(timestamp);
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
