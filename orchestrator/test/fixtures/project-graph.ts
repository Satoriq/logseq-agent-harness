import { PROJECTS_PAGE } from '../../../core/src/contracts/projects.ts';
import { GraphReader } from '../../src/graph/graph-reader/index.ts';
import type { GraphReaderOptions } from '../../src/graph/graph-reader/types.ts';
import { Policy } from '../../src/policy/privacy-policy/index.ts';
import { FakeLogseq } from './fake-graph.ts';

export const LIST = 600;
export const GARDEN = 610;
export const CAR = 611;
export const GOALS = 620;
export const STATE = 630;
export const DECISIONS = 640;
export const QUESTIONS = 650;
export const TASKS = 660;
export const PROJECT_RULES = 670;
export const RULE = 671;
export const SHED = 680;
export const PRIVATE_TAG = 195;
export const JOURNAL = 210;
export const SECRET_PAGE = 236;
export const uuid = (id: number): string => `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`;
export const day = (month: number, date: number): number => new Date(2026, month - 1, date, 10).getTime();

const ownIdent = (name: string): string => `plugin.property.logseq-agent-harness/${name}`;
export const PROJECT_RULES_IDENT = ownIdent('Projectinstructions');

/** The sample graph with two projects. "Garden" has every main heading, an own block and instructions. */
export function projectGraph(writtenFrom?: GraphReaderOptions['writtenFrom']) {
  const logseq = new FakeLogseq();
  const put = (id: number, title: string, place: Record<string, unknown>): void => {
    logseq.byId.set(id, { id, uuid: uuid(id), title, ...place } as never);
  };
  const page = (id: number, title: string, more: Record<string, unknown> = {}): void =>
    put(id, title, { name: title.toLowerCase(), ...more });
  const line = (id: number, order: string, more: Record<string, unknown> = {}): void =>
    put(id, `[[${uuid(more.to as number)}]]`, { page: LIST, parent: LIST, order, refs: [more.to], ...more });
  const garden = (id: number, title: string, place: Record<string, unknown>): void =>
    put(id, title, { page: GARDEN, ...place });
  page(LIST, PROJECTS_PAGE);
  page(PROJECT_RULES, 'Project instructions', { ident: PROJECT_RULES_IDENT, ptype: 'default' });
  page(GARDEN, 'Garden', { props: { [PROJECT_RULES_IDENT]: RULE } });
  page(CAR, 'Car');
  line(601, 'a0', { to: GARDEN });
  line(602, 'a1', { to: CAR });
  garden(GOALS, '## Goals', { parent: GARDEN, order: 'a0' });
  garden(621, 'Tomatoes by July', { parent: GOALS, order: 'a0' });
  garden(STATE, 'Current state', { parent: GARDEN, order: 'a1' });
  garden(631, 'Beds are empty', { parent: STATE, order: 'a0', created: day(3, 1), updated: day(3, 1) });
  garden(632, 'Seeds are in', { parent: STATE, order: 'a1', created: day(4, 2), updated: day(4, 5) });
  garden(633, 'Two rows of tomatoes', { parent: 632, order: 'a0', created: day(4, 2) });
  garden(DECISIONS, 'decisions:', { parent: GARDEN, order: 'a2' });
  garden(641, 'No peat', { parent: DECISIONS, order: 'a0', created: day(2, 1) });
  garden(QUESTIONS, 'Open questions', { parent: GARDEN, order: 'a3' });
  garden(651, 'Which compost?', { parent: QUESTIONS, order: 'a0' });
  garden(652, 'Where to buy seeds?', { parent: QUESTIONS, order: 'a1', status: 'Done' });
  garden(TASKS, 'Tasks', { parent: GARDEN, order: 'a4' });
  garden(661, 'Order compost', { parent: TASKS, order: 'a0', status: 'Todo' });
  garden(RULE, 'Answer in two sentences.\nUse metric units.', {
    ...{ parent: GARDEN, order: 'a5', createdFromProperty: PROJECT_RULES },
  });
  garden(SHED, 'The shed', { parent: GARDEN, order: 'a6' });
  garden(681, 'Needs a new roof', { parent: SHED, order: 'a0' });
  garden(690, '', { parent: GARDEN, order: 'a7' });
  const reader = new GraphReader({ run: logseq.run, graph: 'AI Sandbox', writtenFrom });
  const policy = new Policy({ deny: [], allow: [] });
  const dependencies = { reader, policy, ensureGraph: async () => {} };
  return { logseq, put, page, line, garden, dependencies, reader };
}

export type ProjectGraph = ReturnType<typeof projectGraph>;

export const AGENT_INSTRUCTION_IDENT = ownIdent('Agentinstruction');
const AGENT_INSTRUCTION_ID = 790;

/** The property as the plugin makes it, with a rule on one field. Logseq keeps the text as a block `id` of its own. */
export function putRule(
  { logseq, garden, put }: ProjectGraph,
  field: number,
  rule: { id: number; text: string },
): void {
  put(AGENT_INSTRUCTION_ID, 'Agent instruction', {
    ...{ name: 'agent instruction', ident: AGENT_INSTRUCTION_IDENT, ptype: 'default' },
  });
  garden(rule.id, rule.text, { parent: field, order: 'a0V', createdFromProperty: AGENT_INSTRUCTION_ID });
  const block = logseq.byId.get(field);
  if (block) block.props = { ...block.props, [AGENT_INSTRUCTION_IDENT]: rule.id };
}

export const PEOPLE = 700;
export const SOIL = 701;
export const MEETINGS = 702;
export const DAY_LINE = 720;

/** Garden with every way in: an inner page, a listed page, a journal line and a sub-project. */
export function fullGraph(writtenFrom?: GraphReaderOptions['writtenFrom']): ProjectGraph {
  const graph = projectGraph(writtenFrom);
  graph.page(PEOPLE, 'People');
  graph.page(SOIL, 'Soil test');
  graph.page(MEETINGS, 'Garden meetings', { parent: GARDEN });
  graph.put(710, 'compost with Ann', { page: MEETINGS, parent: MEETINGS, order: 'a0' });
  graph.put(711, 'compost is acid', { page: SOIL, parent: SOIL, order: 'a0' });
  graph.put(712, 'compost at work', { page: PEOPLE, parent: PEOPLE, order: 'a0' });
  graph.garden(730, 'Pages', { parent: GARDEN, order: 'b0' });
  graph.garden(731, `[[${uuid(SOIL)}]] and [[Nov 3rd, 2026]]`, { parent: 730, order: 'a0', refs: [SOIL, JOURNAL] });
  graph.garden(732, `Ask [[${uuid(PEOPLE)}]] on [[Nov 3rd, 2026]]`, {
    ...{ parent: GARDEN, order: 'b1', refs: [PEOPLE, JOURNAL] },
  });
  graph.put(DAY_LINE, `Visited [[${uuid(GARDEN)}]]`, { page: JOURNAL, parent: JOURNAL, order: 'z0', refs: [GARDEN] });
  graph.put(721, 'compost arrived', { page: JOURNAL, parent: DAY_LINE, order: 'a0' });
  graph.put(722, 'compost price', { page: JOURNAL, parent: JOURNAL, order: 'z1' });
  return graph;
}
