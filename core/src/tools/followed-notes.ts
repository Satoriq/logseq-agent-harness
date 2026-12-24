import { isGoalsPage } from '../contracts/goals.ts';
import { isProjectHeading, isProjectsPage, PROJECT_HEADING } from '../contracts/projects.ts';
import { isSkillsPage } from '../contracts/skills.ts';
import { isPage } from '../graph/graph-entities.ts';
import type { GNode } from '../graph/graph-entities.ts';
import { LINE_BREAK, WHITESPACE_RUN } from '../shared/text-patterns.ts';
import { blockName, NOTHING_HIDDEN } from './block-text.ts';

/** Everything that Logseq may take off the start of a line when it makes a block of it. */
const LINE_MARKS =
  /^\s*(?:(?:[-*+>]|\d+[.)]|#{1,6}|\[[ x]\]|todo|doing|done|now|later|wait(?:ing)?|cancell?ed|backlog|in-(?:progress|review))\s+)*/iu;

/**
 * Notes that are more than data: they steer the AI. Goals are on "AI Goals", skills on "AI skills", and a project's
 * instructions are under a heading on its page, which "AI Projects" makes a project.
 */

export function isInstructionsHeading(block: GNode): boolean {
  return isProjectHeading(blockName(block, NOTHING_HIDDEN), PROJECT_HEADING.instructions);
}

/** Headings whose links decide which notes belong to a project, and so what Claude Code may read. */
const MEMBER_HEADINGS = [
  PROJECT_HEADING.pages,
  PROJECT_HEADING.subprojects,
  PROJECT_HEADING.meetings,
  PROJECT_HEADING.documents,
].map((heading) => heading.toLowerCase());

export function isMemberHeading(block: GNode): boolean {
  const name = blockName(block, NOTHING_HIDDEN);
  return MEMBER_HEADINGS.some((heading) => isProjectHeading(name, heading));
}

/** True when a line of this text is one of those headings by itself. */
export function writesMemberHeading(text: string): boolean {
  return text.split(LINE_BREAK).some((line) => {
    const name = line.replace(LINE_MARKS, '');
    return MEMBER_HEADINGS.some((heading) => isProjectHeading(name, heading));
  });
}

/** True for text that names the heading anywhere, however it is spaced: writing it can start new instructions. */
export function namesInstructions(text: string): boolean {
  return text.replace(WHITESPACE_RUN, ' ').toLowerCase().includes(PROJECT_HEADING.instructions.toLowerCase());
}

function isFollowedPage(title: string): boolean {
  return isGoalsPage(title) || isSkillsPage(title) || isProjectsPage(title);
}

/** True when what is written under these parents would be followed. */
export function isFollowedPlace(chain: readonly GNode[]): boolean {
  return chain.some((node) => (isPage(node) ? isFollowedPage(node.title) : isInstructionsHeading(node)));
}
