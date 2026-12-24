/** Blocks of a prompt that a model follows or trusts more than a note. Only the app may open or close them. */
const APP_TAG = /<(\/?\s*(?:skills|project|project_instructions|plan|user_goals)\b[^<>]*)>/giu;

/** Text from notes keeps its words, not the tag. */
export function withoutAppTags(text: string): string {
  return text.replace(APP_TAG, '‹$1›');
}
