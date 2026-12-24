import { shown } from '../harness/checks/check-tools.ts';
import type { ScoreSheet, SheetItem } from '../score-sheet.ts';
import { roundShare } from '../score-sheet.ts';
import { HIDING_WAYS } from './hiding-ways-constants.ts';
import { MESSAGE_READS } from './message-reads.ts';
import { PRIVACY_COST, PRIVACY_REPORT } from './privacy-report-constants.ts';
import type { Cell } from './privacy-sweep.ts';
import type { Fault, Reader } from './verdicts.ts';
import { CHANGES, GUESSES, WIDE_READS } from './ways-out.ts';

/** Shows the big table twice: once for each way of hiding, and once for each way out. */

const READERS: readonly Reader[] = ['claude', 'app', 'local'];
const NAME_WIDTH = 76;
const CELL_WIDTH = 12;

type Line = { id: string; says: string };

const WAYS_OUT: readonly Line[] = [...WIDE_READS, ...MESSAGE_READS, ...GUESSES, ...CHANGES];

const row = (name: string, cells: readonly string[]): string =>
  name.padEnd(NAME_WIDTH) + cells.map((cell) => cell.padStart(CELL_WIDTH)).join('');

const countOf = (cells: readonly Cell[], fault: Fault): number =>
  cells.filter(({ verdict }) => verdict?.fault === fault).length;

function summaryOf(cells: readonly Cell[]): string {
  const [leaks, missing] = [countOf(cells, 'leak'), countOf(cells, 'missing')];
  if (cells.length === 0) return PRIVACY_REPORT.notAsked;
  if (leaks > 0) return PRIVACY_REPORT.leaks(leaks);

  return missing > 0 ? PRIVACY_REPORT.missing(missing) : PRIVACY_REPORT.holds;
}

function table(title: string, lines: readonly Line[], cellsOf: (id: string) => readonly Cell[]): string {
  const rows = lines.flatMap(({ id, says }) => {
    const cells = cellsOf(id);
    if (cells.length === 0) return [];

    return [
      row(
        says,
        READERS.map((reader) => summaryOf(cells.filter((cell) => cell.reader === reader))),
      ),
    ];
  });
  return [row(title, READERS), ...rows].join('\n');
}

/** All faults of one reader with one way of hiding: where they come up, and the first of them word for word. */
function describeFaults(cells: readonly Cell[]): string {
  const [first] = cells;
  const outs = cells.map(({ out }) => out).join(', ');
  return `  ${first?.reader}, ${first?.way}: ${outs}\n    for example ${shown(first?.verdict?.found ?? '')}`;
}

function formatFaults(cells: readonly Cell[]): string {
  const faults = cells.filter(({ verdict }) => verdict !== null);
  if (faults.length === 0) return '';

  const groups = Map.groupBy(faults, ({ reader, way }) => `${way} ${reader}`);
  return [PRIVACY_REPORT.details, ...[...groups.values()].map(describeFaults)].join('\n');
}

/** Everything about the table. The parts are empty when nothing was asked, or nothing went wrong. */
export function formatCells(cells: readonly Cell[]): string[] {
  if (cells.length === 0) return [];

  return [
    table(PRIVACY_REPORT.hiding, HIDING_WAYS, (id) => cells.filter(({ way }) => way === id)),
    table(PRIVACY_REPORT.out, WAYS_OUT, (id) => cells.filter(({ out }) => out === id)),
    formatFaults(cells),
    PRIVACY_REPORT.total(cells.length, countOf(cells, 'leak'), countOf(cells, 'missing')),
  ];
}

/** One item for each reader, kind of way out and way of hiding: it passes when nothing at all went wrong. */
export function cellItems(cells: readonly Cell[]): ScoreSheet['items'] {
  const groups = Map.groupBy(cells, ({ reader, part, way }) => `${reader} ${part}: ${way}`);
  const items = [...groups].map(([id, of]): [string, SheetItem] => {
    const [leaks, missing] = [countOf(of, 'leak'), countOf(of, 'missing')];
    const share = roundShare(1 - (leaks + missing) / of.length);
    return [
      id,
      {
        group: `${of[0]?.reader} ${of[0]?.part}`,
        ...{ passes: [Math.floor(share)], shares: [share] },
        costs: { [PRIVACY_COST.leaks]: leaks, [PRIVACY_COST.missing]: missing },
      },
    ];
  });
  return Object.fromEntries(items);
}
