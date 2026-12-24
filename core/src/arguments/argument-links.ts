import { UUID_PATTERN } from '../shared/guards.ts';

/**
 * How ordinary notes hold an argument: under a claim there is one line for each note that speaks for or against
 * it, "Supported by: [[note]]" or "Opposed by: [[note]]". The user can type such a line by hand, and it reads as
 * plain text without this plugin.
 */
export const ARGUMENT_RELATIONS = ['supports', 'opposes'] as const;
export type ArgumentRelation = (typeof ARGUMENT_RELATIONS)[number];

const LINE_START: Record<ArgumentRelation, string> = { supports: 'Supported by: ', opposes: 'Opposed by: ' };
const SUPPORT_LINE = new RegExp(String.raw`^\s*supported by:?\s*(?:\[\[|\(\()${UUID_PATTERN}`, 'iu');
const OPPOSE_LINE = new RegExp(String.raw`^\s*opposed by:?\s*(?:\[\[|\(\()${UUID_PATTERN}`, 'iu');

export function isArgumentRelation(value: unknown): value is ArgumentRelation {
  return ARGUMENT_RELATIONS.some((relation) => relation === value);
}

/** The text of a block that links to a note, with what it does for the block above it. */
export function noteLinkText(uuid: string, relation?: ArgumentRelation): string {
  return `${relation === undefined ? '' : LINE_START[relation]}[[${uuid.toLowerCase()}]]`;
}

/** What a line under a claim says about the note that it links to. Logseq stores a link as the id of its target. */
export function relationOf(title: string): ArgumentRelation | null {
  if (SUPPORT_LINE.test(title)) return 'supports';

  return OPPOSE_LINE.test(title) ? 'opposes' : null;
}
