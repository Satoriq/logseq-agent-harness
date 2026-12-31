import { JOB_TAG } from '../jobs/task-jobs.ts';
import { PRIVATE_TAG } from '../policy/privacy-policy.ts';
import { LEADING_HASH } from '../shared/text-patterns.ts';

/** The tag on what the Orchestrator writes into the notes. The user can give it another name. */
export const DEFAULT_AI_TAG = 'ai';

/** `known` has the current name and the earlier ones: notes that carry any of them were written by the AI. */
export type AiTagNames = { current: string; known: readonly string[] };

const AI_TAG_NAME = /^[\p{L}\p{N}][\p{L}\p{M}\p{N}_\-/]{0,59}$/u;
/** These already mean something else on every note that has them. */
const RESERVED_NAMES: ReadonlySet<string> = new Set([PRIVATE_TAG, JOB_TAG]);

/** What the settings page and the Orchestrator say about a name that can't be used. */
export const AI_TAG_NAME_PROBLEM =
  'The AI tag needs one word: letters, digits, - _ or /, and not "private" or "job", which already mean something else.';

/** The name without its #, or null if it can't be this tag. */
export function parseAiTagName(value: unknown): string | null {
  if (typeof value !== 'string') return null;

  const name = value.trim().replace(LEADING_HASH, '');
  return AI_TAG_NAME.test(name) && !RESERVED_NAMES.has(name.toLowerCase()) ? name : null;
}

export function aiTagNames(current: string, earlier: readonly string[]): AiTagNames {
  return { current, known: [...new Set([current, ...earlier, DEFAULT_AI_TAG].map((name) => name.toLowerCase()))] };
}

export function hasAiTag(tags: readonly { title: string }[], { known }: Pick<AiTagNames, 'known'>): boolean {
  return tags.some(({ title }) => known.includes(title.toLowerCase()));
}
