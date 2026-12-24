import type { ApprovalPreviewBody } from '../../../../core/src/contracts/approval.ts';
import { isGoalsPage } from '../../../../core/src/contracts/goals.ts';
import { isProjectsPage } from '../../../../core/src/contracts/projects.ts';
import { isSkillsPage } from '../../../../core/src/contracts/skills.ts';
import {
  isInstructionsHeading,
  isMemberHeading,
  namesInstructions,
  writesMemberHeading,
} from '../../../../core/src/tools/followed-notes.ts';
import { FOLLOWED_NOTE_WARNING, FORGET_TOOL, REMEMBER_TOOL } from './graph-write-tools-constants.ts';
import type { Prepared } from './types.ts';
import type { VisibleNotes } from './visible-notes.ts';

/** A memory is on its own page, which can't be a project. */
const MEMORY_TOOLS: ReadonlySet<string> = new Set([REMEMBER_TOOL, FORGET_TOOL]);
const PAGE_PATH_SEPARATOR = '/';

type GuardOptions = { isApp: boolean };

function bodyText(body: ApprovalPreviewBody): string {
  if (body.kind === 'banned') return '';
  if (body.kind === 'diff') return `${body.before}\n${body.after}`;
  if (body.kind === 'diffs') return body.items.map(({ before, after }) => `${before}\n${after}`).join('\n');

  return body.text;
}

/**
 * New text is checked on every page, not only on a project's: a page can become a project later, and then
 * the AI would follow what an earlier change put there.
 */
function changesInstructions({ approval }: Prepared, notes: VisibleNotes): boolean {
  if (MEMORY_TOOLS.has(approval.tool)) return false;

  return notes.namedBlocks.some(isInstructionsHeading) || namesInstructions(bodyText(approval.body));
}

/** An app must not widen its own limit: a link under "Pages" makes that page readable for it. */
function changesMembers({ approval }: Prepared, notes: VisibleNotes): boolean {
  return notes.namedBlocks.some(isMemberHeading) || writesMemberHeading(bodyText(approval.body));
}

function warningsFor(prepared: Prepared, notes: VisibleNotes, { isApp }: GuardOptions): string[] {
  // Logseq keeps "Garden/AI Projects" as a page "AI Projects" inside "Garden".
  const titles = notes.pageTitles.map((title) => title.slice(title.lastIndexOf(PAGE_PATH_SEPARATOR) + 1).trim());
  return [
    ...(titles.some(isGoalsPage) ? [FOLLOWED_NOTE_WARNING.goals] : []),
    ...(titles.some(isSkillsPage) ? [FOLLOWED_NOTE_WARNING.skills] : []),
    ...(titles.some(isProjectsPage) ? [FOLLOWED_NOTE_WARNING.projects] : []),
    ...(isApp && changesMembers(prepared, notes) ? [FOLLOWED_NOTE_WARNING.members] : []),
    ...(changesInstructions(prepared, notes) ? [FOLLOWED_NOTE_WARNING.instructions] : []),
  ];
}

/** The AI does what these notes say, so the user approves every change to them, whatever the settings say. */
export function guardFollowedNotes(prepared: Prepared, notes: VisibleNotes, options: GuardOptions): Prepared {
  const warnings = warningsFor(prepared, notes, options);
  if (warnings.length === 0) return prepared;

  const { approval } = prepared;
  return { ...prepared, approval: { ...approval, alwaysAsk: true, warnings: [...warnings, ...approval.warnings] } };
}
