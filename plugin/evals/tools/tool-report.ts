import { roundShare } from '../score-sheet.ts';
import type { ScoreSheet, SheetItem } from '../score-sheet.ts';
import { mean } from '../score-sheet.ts';
import { percent, tableRow } from '../sheet-report.ts';
import { TOOL_TEXT } from './tool-constants.ts';
import type { SearchWay } from './tool-constants.ts';
import type { ToolSearch } from './tool-searches.ts';

/** One search done in one way. */
export type SearchResult = {
  search: ToolSearch;
  way: SearchWay;
  /** For each note that the search wants: its place among the notes in the result, from 1. Null when it is not there. */
  places: (number | null)[];
  /** How much the model has to read. */
  chars: number;
};

const NO_VALUE = '-';
const COST_DECIMALS = 1;

/** Where the wanted notes are among all that came back. */
export function placesOf(wanted: readonly string[], sent: readonly string[]): (number | null)[] {
  const order = sent.map((uuid) => uuid.toLowerCase());
  return wanted.map((uuid) => {
    const index = order.indexOf(uuid.toLowerCase());
    return index === -1 ? null : index + 1;
  });
}

const foundPlaces = ({ places }: SearchResult): number[] => places.flatMap((place) => place ?? []);
const isFound = (result: SearchResult): boolean => foundPlaces(result).length > 0;

const rateOf = (results: readonly SearchResult[]): string =>
  results.length === 0 ? NO_VALUE : percent(mean(results.map((result) => Number(isFound(result)))));

const waysIn = (results: readonly SearchResult[]): SearchWay[] => [...new Set(results.map(({ way }) => way))];

/** The searches that at least one way answers. A model can try both. */
function eitherRate(results: readonly SearchResult[]): string {
  const searches = [...Map.groupBy(results, ({ search }) => search.query).values()];
  return percent(mean(searches.map((ways) => Number(ways.some(isFound)))));
}

/** How often each way finds what it should, for each kind of search. */
export function formatRates(results: readonly SearchResult[]): string {
  const ways = waysIn(results);

  const row = (name: string, of: readonly SearchResult[]): string =>
    tableRow(name, [
      String(new Set(of.map(({ search }) => search.query)).size),
      ...ways.map((way) => rateOf(of.filter((result) => result.way === way))),
      eitherRate(of),
    ]);

  const kinds = Map.groupBy(results, ({ search }) => search.kind);
  return [
    tableRow('', [TOOL_TEXT.searches, ...ways, TOOL_TEXT.either]),
    ...[...kinds].map(([kind, of]) => row(kind, of)),
    row('all', results),
  ].join('\n');
}

/** What a model has to read for one search, and how far down the note is that it wants. */
export function formatSizes(results: readonly SearchResult[]): string {
  const rows = waysIn(results).map((way) => {
    const of = results.filter((result) => result.way === way);
    const places = of.filter(isFound).map((result) => Math.min(...foundPlaces(result)));
    return tableRow(way, [
      Math.round(mean(of.map(({ chars }) => chars))).toLocaleString('en'),
      places.length === 0 ? NO_VALUE : mean(places).toFixed(COST_DECIMALS),
    ]);
  });
  return [tableRow(TOOL_TEXT.oneSearch, [TOOL_TEXT.chars, TOOL_TEXT.place]), ...rows].join('\n');
}

/** The searches that found nothing of what they should, for each way. */
export function formatMissed(results: readonly SearchResult[]): string {
  const groups = Map.groupBy(results, ({ way, search }) => `  ${way}, ${search.kind}`);
  const rows = [...groups].flatMap(([name, of]) => {
    const missed = of.filter((result) => !isFound(result)).map(({ search }) => `"${search.query}"`);
    if (missed.length === 0) return [];

    return [`${name}: ${missed.length === of.length ? TOOL_TEXT.allOfThem : missed.join(', ')}`];
  });
  return rows.length === 0 ? '' : [TOOL_TEXT.notFound, ...rows].join('\n');
}

function toItem(result: SearchResult): SheetItem {
  const places = foundPlaces(result);
  return {
    group: `${result.way}, ${result.search.kind}`,
    passes: [Number(isFound(result))],
    shares: [roundShare(places.length / Math.max(1, result.places.length))],
    costs: {
      [TOOL_TEXT.chars]: result.chars,
      ...(places.length === 0 ? {} : { [TOOL_TEXT.place]: Math.min(...places) }),
    },
  };
}

export function toToolSheet(results: readonly SearchResult[], about: Record<string, string>): ScoreSheet {
  return {
    about,
    isExact: true,
    items: Object.fromEntries(results.map((result) => [`${result.way} "${result.search.query}"`, toItem(result)])),
  };
}
