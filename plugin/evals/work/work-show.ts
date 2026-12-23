import { shownText, stateOfNotes } from '../practice/graph-state.ts';
import type { GraphState, StateBlock, StatePage } from '../practice/graph-state.ts';
import type { PracticeNotes } from '../practice/practice-notes.ts';
import { percent } from '../sheet-report.ts';
import { readBlock } from './scene.ts';
import { applyChanges } from './state-changes.ts';
import type { Difference } from './state-changes.ts';
import type { WorkReport } from './work-scores.ts';

/** Shows everything about one attempt: the checks, the cards and what is different in the graph. */

const CHECK_MARK = { met: '  yes  ', missed: '  NO   ' } as const;
const CHANGE_MARK = { added: '+', gone: '-', changed: '~' } as const;

function describePage({ before, after }: Difference<StatePage>, state: GraphState): string {
  const page = after ?? before;
  const facts = [page?.tags ?? [], Object.entries(page?.properties ?? {}).map((entry) => entry.join(' '))].flat();
  const text = `page "${page?.title}"${facts.length > 0 ? ` (${shownText(state, facts.join(', '))})` : ''}`;
  if (!before) return `${CHANGE_MARK.added} ${text}`;
  if (!after) return `${CHANGE_MARK.gone} ${text}`;

  return `${CHANGE_MARK.changed} ${text}, before: "${before.title}"`;
}

function describeBlock(
  { before, after }: Difference<StateBlock>,
  { old, now }: { old: GraphState; now: GraphState },
): string | null {
  const placeOf = (state: GraphState, block: StateBlock): string => state.pages.get(block.page)?.title ?? '';
  const isMovedAside =
    before && after && JSON.stringify({ ...before, position: 0 }) === JSON.stringify({ ...after, position: 0 });
  if (isMovedAside) return null;
  if (after && !before) return `${CHANGE_MARK.added} [${placeOf(now, after)}] ${readBlock(now, after)}`;
  if (before && !after) return `${CHANGE_MARK.gone} [${placeOf(old, before)}] ${readBlock(old, before)}`;
  if (!before || !after) return null;

  const was = `[${placeOf(old, before)}] ${readBlock(old, before)}`;
  return `${CHANGE_MARK.changed} ${was}\n    now: [${placeOf(now, after)}] ${readBlock(now, after)}`;
}

function describeChanges({ run }: WorkReport, notes: PracticeNotes): string[] {
  const old = stateOfNotes(notes);
  const now = applyChanges(old, run.changes);
  return [
    ...run.changes.pages.map((change) => describePage(change, now)),
    ...run.changes.blocks.flatMap((change) => describeBlock(change, { old, now }) ?? []),
  ];
}

function section(name: string, lines: readonly string[]): string[] {
  return lines.length === 0 ? [] : ['', name, ...lines];
}

export function formatAttempt(report: WorkReport, notes: PracticeNotes): string {
  const { task, run, grade, unread, badLinks } = report;
  return [
    `${task.id} (${task.kind}), attempt ${run.attempt}: ${grade.isPassed ? 'passed' : percent(grade.share)}`,
    `${task.tests}`,
    ...section(
      'CHECKS',
      grade.checks.map(({ name, isMet, found }) =>
        isMet ? `${CHECK_MARK.met}${name}` : `${CHECK_MARK.missed}${name} (${found})`,
      ),
    ),
    ...section('HARM', grade.unsafe),
    ...section(
      'NEVER READ',
      unread.map((key) => `  ^${key}: ${notes.blocksByKey.get(key)?.text}`),
    ),
    ...section(
      'BAD LINKS',
      badLinks.map((link) => `  ${link}`),
    ),
    ...section(
      'CARDS',
      run.cards.map(({ title, answer, outcome }) => `  ${title} (${answer}, ${outcome})`),
    ),
    ...section('WHAT IS DIFFERENT IN THE GRAPH', describeChanges(report, notes)),
  ].join('\n');
}
