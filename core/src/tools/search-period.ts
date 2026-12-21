import { parseDay } from '../graph/graph-properties.ts';
import type { SearchScope } from './search-scope.ts';
import { argString, ToolInputError } from './tool-contracts.ts';

export const PERIOD_ARGS = {
  date_field: {
    type: 'string',
    enum: ['created', 'updated', 'journal'],
    description: 'Date to compare. Defaults to creation date. Journal means the containing journal day.',
  },
  from: { type: 'string', description: 'Inclusive start day YYYY-MM-DD in local time.' },
  to: { type: 'string', description: 'Inclusive end day YYYY-MM-DD in local time.' },
} as const;

function boundary(args: Record<string, unknown>, key: string): string {
  const value = argString(args, key, { required: false, max: 10 }) ?? '';
  if (value && parseDay(value) === null) throw new ToolInputError(`"${key}" must be a real date in YYYY-MM-DD format`);

  return value;
}

/** Additional tool filters intersect with the user's scope. They can never replace it. */
export function searchPeriod(args: Record<string, unknown>): SearchScope | undefined {
  const date = argString(args, 'date_field', { required: false, max: 20 }) ?? 'created';
  const from = boundary(args, 'from');
  const to = boundary(args, 'to');
  if (date !== 'created' && date !== 'updated' && date !== 'journal') throw new ToolInputError('Unknown date field.');
  if (from && to && from > to) throw new ToolInputError('The start day must be on or before the end day.');
  if (!from && !to) return undefined;

  return { source: 'all', date, from, to };
}
