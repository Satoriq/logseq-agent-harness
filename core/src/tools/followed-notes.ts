import { isGoalsPage } from '../contracts/goals.ts';
import { isProjectHeading, isProjectsPage, PROJECT_HEADING } from '../contracts/projects.ts';
import { isSkillsPage } from '../contracts/skills.ts';
import { isPage } from '../graph/graph-entities.ts';
import type { GNode } from '../graph/graph-entities.ts';
import { isAgentInstruction, isInsideAgentInstruction } from '../projects/agent-instruction.ts';
import { LINE_BREAK } from '../shared/text-patterns.ts';
import { blockName, NOTHING_HIDDEN } from './block-text.ts';

/** Between the name of a property and its value. */
const PROPERTY_MARK = '::';
/** Everything that Logseq may take off the start of a line when it makes a block of it. */
const LINE_MARKS =
  /^\s*(?:(?:[-*+>]|\d+[.)]|#{1,6}|\[[ x]\]|todo|doing|done|now|later|wait(?:ing)?|cancell?ed|backlog|in-(?:progress|review))\s+)*/iu;

/**
 * Notes that are more than data: they steer the AI. Goals are on "AI Goals", skills on "AI skills", and a project's
 * instructions are in properties of its page and of its fields. "AI Projects" makes a page a project.
 */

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

/**
 * True for a change that sets or makes one of the properties. Text can't become a property, so only a line that is one
 * counts: "agent instructions" is a common phrase.
 */
export function namesInstructions(change: string): boolean {
  return change.split(LINE_BREAK).some((line) => {
    const [name = ''] = line.split(PROPERTY_MARK);
    return isAgentInstruction({ title: name });
  });
}

function isFollowedPage(title: string): boolean {
  return isGoalsPage(title) || isSkillsPage(title) || isProjectsPage(title);
}

/** True when what is written under these parents would be followed. */
export function isFollowedPlace(chain: readonly GNode[]): boolean {
  return chain.some((node) => isPage(node) && isFollowedPage(node.title)) || isInsideAgentInstruction(chain);
}
