import { MAX_PROJECT_NAME_CHARACTERS } from '../../../core/src/contracts/projects.ts';

/** Logseq puts "a/b" inside the page "a" and refuses "#". Brackets would break the links to the page. */
const REFUSED_IN_NAME = /[/#[\]]/u;

const NAME_ERROR = {
  empty: 'Type a name first.',
  long: `The name can have at most ${MAX_PROJECT_NAME_CHARACTERS} characters.`,
  characters: 'The name can’t have / # [ or ] in it.',
} as const;

/** The page name for a new project. Throws the reason, for the user, when Logseq would not keep it as it is. */
export function newProjectName(typed: string): string {
  const name = typed.trim();
  if (name === '') throw new Error(NAME_ERROR.empty);
  if (name.length > MAX_PROJECT_NAME_CHARACTERS) throw new Error(NAME_ERROR.long);
  if (REFUSED_IN_NAME.test(name)) throw new Error(NAME_ERROR.characters);

  return name;
}
