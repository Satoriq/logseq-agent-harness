import { ToolInputError } from './tool-contracts.ts';

/** Words in any language, because users can add statuses of their own. */
const STATUS_NAME = /^[\p{L}\p{N}]+(?:[ _-]+[\p{L}\p{N}]+)*$/u;
const SEPARATORS = /[ _-]+/gu;
/** Asks for every task that still needs something. */
const OPEN = 'open';
const CLOSED: ReadonlySet<string> = new Set(['done', 'canceled']);
/** What people and models also call Logseq's own statuses. */
const OTHER_NAMES: ReadonlyMap<string, string> = new Map([
  ['to do', 'todo'],
  ['in progress', 'doing'],
  ['cancelled', 'canceled'],
]);

export const STATUS_ARG = {
  type: 'string',
  description:
    'backlog, todo, doing, in-review, done, canceled, one that the user added, or "open" for all that are not done ' +
    'or canceled. Default: all',
} as const;

/** "In Review", "in-review" and "in_review" are one status. */
const plainName = (status: string): string => status.trim().toLowerCase().replace(SEPARATORS, ' ');

/** Which tasks a status asks for. Without one, all of them. */
export function statusFilter(wanted: string | undefined): (status: string | null) => boolean {
  if (wanted === undefined) return () => true;

  if (!STATUS_NAME.test(wanted.trim())) throw new ToolInputError('"status" must be a word such as todo or in-review');

  const name = plainName(wanted);
  const names = new Set([name, OTHER_NAMES.get(name)]);

  return (status) => {
    if (status === null) return false;

    const own = plainName(status);
    return names.has(own) || (name === OPEN && !CLOSED.has(own));
  };
}
