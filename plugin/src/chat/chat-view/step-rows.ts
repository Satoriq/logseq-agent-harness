import { STEPS_CLASS } from './chat-view-constants.ts';

const QUOTED_PAGES = /^pages? ".*"$/u;
/** What a search looked in, before the words it looked for. */
const SEARCH_PREFIX = /^[^"]+ (?=")/u;
const TASKS_ENDING = ' tasks';

/** One tool action: its row, and what the row says. */
export type Step = {
  row: HTMLElement;
  text: HTMLElement;
  rest: string;
  name: string;
  verb: string;
  outcome: string;
  state: 'running' | 'success' | 'failure';
};

function pagesDetail(details: readonly string[]): string {
  return `pages ${details.map((text) => text.slice(text.indexOf('"'))).join(', ')}`;
}

function tasksDetail(details: readonly string[]): string {
  return `${details.map((text) => text.slice(0, -TASKS_ENDING.length)).join(', ')}${TASKS_ENDING}`;
}

/** The searches of one place, or undefined when they looked in different ones. */
function searchDetail(details: readonly string[]): string | undefined {
  const prefix = details[0]?.match(SEARCH_PREFIX)?.[0];
  if (!prefix || !details.every((text) => text.startsWith(`${prefix}"`) && text.endsWith('"'))) return undefined;

  return `${prefix}${details.map((text) => text.slice(prefix.length)).join(', ')}`;
}

/** What one row says for several steps. */
function groupedDetail({ name, verb }: Step, details: readonly string[]): string {
  const unique = [...new Set(details)];
  if (unique.length === 1) return `${unique[0]} (${details.length})`.trimStart();
  if (name === 'get_pages' && unique.every((text) => QUOTED_PAGES.test(text))) return pagesDetail(unique);
  if (name === 'list_tasks' && unique.every((text) => text.endsWith(TASKS_ENDING))) return tasksDetail(unique);

  return (verb === 'Search' ? searchDetail(unique) : undefined) ?? unique.join(', ');
}

/** A failure stays apart from what went well, and so does a step that says more than what it did. */
function isSameWork(first: Step, step: Step): boolean {
  const isSameTool = first.name === step.name && first.verb === step.verb;
  if (!isSameTool || (first.state === 'failure') !== (step.state === 'failure')) return false;
  if (first.name === 'WebFetch' && first.state === 'failure') return false;
  if (first.outcome === step.outcome) return true;

  const arePlain = [first, step].every(({ outcome, rest }) => rest !== '' && outcome === rest);
  return first.state !== 'failure' && arePlain;
}

function rowGroups(steps: readonly Step[]): Step[][] {
  const groups: Step[][] = [];

  for (const step of steps) {
    const group = groups.at(-1);
    if (group?.[0] && isSameWork(group[0], step)) group.push(step);
    else groups.push([step]);
  }

  return groups;
}

function renderRow(group: readonly Step[]): void {
  const [first] = group;
  if (!first) return;

  const { row, text, verb, outcome, state } = first;
  const details = group.map((step) => step.outcome);
  const value = details.length > 1 ? groupedDetail(first, details) : outcome;
  const isRunning = group.some((step) => step.state === 'running');
  row.title = [verb, value].filter(Boolean).join(' ');
  if (text.textContent !== value) text.textContent = value;

  row.classList.toggle(STEPS_CLASS.running, isRunning);
  row.classList.toggle(STEPS_CLASS.succeeded, !isRunning && state === 'success');
  for (const step of group) step.row.hidden = step !== first;
}

/** Keep each call addressable. A late failure or privacy notice can split a group again. */
export function renderSteps(steps: readonly Step[]): void {
  for (const group of rowGroups(steps)) renderRow(group);
}
