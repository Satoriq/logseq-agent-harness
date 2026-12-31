import { mean } from '../score-sheet.ts';
import type { SheetItem } from '../score-sheet.ts';
import { placesOf } from '../tools/tool-report.ts';
import type { Probe } from './cases.ts';

const TOP = 5;
const TEN = 10;

export function score(probe: Probe, sent: string[]): SheetItem {
  const ranks = probe.answers.map((options) => Math.min(...placesOf(options, sent).map((place) => place ?? Infinity)));
  const first = Math.min(...ranks);
  return {
    group: probe.group,
    passes: [Number(first === 1)],
    shares: [mean(ranks.map((rank) => Number(rank <= TOP)))],
    costs: {
      'top 5': Number(first <= TOP),
      'top 10': Number(first <= TEN),
      'recall 10': mean(ranks.map((rank) => Number(rank <= TEN))),
      'reciprocal rank': 1 / first,
      'all found': Number(ranks.every(Number.isFinite)),
    },
  };
}
