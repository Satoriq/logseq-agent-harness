export const MAX_CONDITION_CHARS = 4_000;
/** How deep brackets and functions may stand in each other. */
export const MAX_CONDITION_DEPTH = 40;
/** Work for one answer. A condition that needs more is stopped, so none can hang the Orchestrator. */
export const MAX_CONDITION_STEPS = 200_000;
export const MAX_CONDITION_TEXT_CHARS = 200_000;
export const MAX_SEPARATOR_CHARS = 100;
/** Long texts cost more than one step. */
export const CHARS_PER_STEP = 100;

export const CONDITION_PROBLEM = {
  character: (character: string) => `I don't know the character ${character} here`,
  openText: 'a text has no closing quote',
  unexpected: (found: string) => `I did not expect ${found} here`,
  end: 'it ends too early',
  tooLong: `it is longer than ${MAX_CONDITION_CHARS} characters`,
  tooDeep: 'its brackets are nested too deep',
  name: (name: string) => `there is no “${name}”`,
  noAnswer: 'it has to end with a yes or no, not with a function',
  notAFunction: 'only a known function can be called',
  /** Stands for a name that is not written in the code. */
  workedOut: '…',
  method: (name: string) => `“${name}” cannot be used here`,
  field: (name: string) => `there is no field “${name}” there`,
  tooMuch: 'it does too much work',
  assigned: (name: string) => `“${name}” is there already`,
  at: (problem: string, line: number) => `Line ${line}: ${problem}.`,
} as const;
