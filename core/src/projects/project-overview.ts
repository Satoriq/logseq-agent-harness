import { isProjectHeading, PROJECT_HEADING } from '../contracts/projects.ts';
import { wholePages } from '../graph/whole-pages.ts';
import type { SdkGraphPort } from '../graph/sdk-graph-port.ts';
import type { Policy } from '../policy/privacy-policy.ts';
import { truncate } from '../shared/text-format.ts';
import { blockName, NOTHING_HIDDEN } from '../tools/block-text.ts';
import { GraphReadCollector } from '../tools/graph-read-rendering.ts';
import type { ProjectSection } from './project-brief.ts';
import { FINISHED_STATUSES } from './project-constants.ts';
import { recordsOn, startOf } from './project-decisions.ts';
import { entriesOf, recordsOf, today } from './project-entries.ts';
import { unmarkedPages } from './private-pages.ts';
import { listedProjects, projectIn, readFullSections } from './project-page.ts';
import type { Day, ProjectRecord } from './project-records.ts';

/** What the panel shows the user about a project. It goes to no model, and nothing in it is made up. */
export type DecisionSummary = { uuid: string; text: string; why: string | null; since: Day; assumes: string | null };
export type ProjectOverview = {
  /** In force and confirmed, newest first. */
  decisions: DecisionSummary[];
  /** The top open question, else the top open experiment without a result. */
  question: { uuid: string; text: string } | null;
  /** Pages with meetings or documents that cloud models can read, though their heading is private. */
  unmarkedPages: string[];
};

const MAX_SHOWN_CHARACTERS = 200;

function shorten(text: string): string {
  return truncate(text, MAX_SHOWN_CHARACTERS);
}

function recordsUnder(sections: readonly ProjectSection[], heading: string): ProjectRecord[] {
  return sections
    .filter(({ block }) => isProjectHeading(blockName(block, NOTHING_HIDDEN), heading))
    .flatMap(({ items }) => recordsOf(entriesOf(items)));
}

function summaryOf({ node, text, facts, ...record }: ProjectRecord): DecisionSummary {
  return {
    uuid: node.uuid as string,
    text: shorten(text),
    why: facts.why?.[0] ? shorten(facts.why[0]) : null,
    assumes: facts.assumes?.[0] ?? null,
    since: startOf({ node, text, facts, ...record }),
  };
}

function isOpen({ node, facts }: ProjectRecord): boolean {
  return !FINISHED_STATUSES.has(node.status?.toLowerCase() ?? '') && facts.result === undefined;
}

function overviewOf(sections: readonly ProjectSection[]): Omit<ProjectOverview, 'unmarkedPages'> {
  const day = today();
  const { inForce } = recordsOn(recordsUnder(sections, PROJECT_HEADING.decisions), { on: day, knownBy: day });
  const open = [PROJECT_HEADING.openQuestions, PROJECT_HEADING.experiments].flatMap((heading) =>
    recordsUnder(sections, heading).filter(isOpen),
  )[0];
  return {
    decisions: inForce
      .filter(({ isConfirmed }) => isConfirmed)
      .sort((first, second) => startOf(second).localeCompare(startOf(first)))
      .map(summaryOf),
    question: open?.node.uuid ? { uuid: open.node.uuid, text: shorten(open.text) } : null,
  };
}

/** Read as a local model would: what the user keeps from every model stays off the card too. */
export async function projectOverview(
  { reader, policy }: { reader: SdkGraphPort; policy: Policy },
  uuid: string,
): Promise<ProjectOverview> {
  const pages = wholePages(reader);
  const collector = new GraphReadCollector(policy, 'local');
  const projects = (await listedProjects(pages)) ?? [];
  const { page } = projectIn(projects, uuid, collector);
  const dependencies = { reader, policy, pages, ensureGraph: async () => {} };
  const sections = await readFullSections(dependencies, { page, projects, collector });
  return {
    ...overviewOf(sections),
    unmarkedPages: await unmarkedPages({ reader: pages, policy }, { page, sections }),
  };
}
