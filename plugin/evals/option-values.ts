/** Checks for the options of the eval commands. Each one stops with a sentence that says what is possible. */

const MODEL_NAME = /^[\w.:/-]{1,80}$/u;
const LABEL = /^[\w.-]{1,40}$/u;

/** Returns the value, or stops with a sentence that says what is possible. */
export function checkedValue<Value, Wanted extends Value>(
  value: Value,
  isWanted: (candidate: Value) => candidate is Wanted,
  message: string,
): Wanted {
  if (!isWanted(value)) throw new Error(message);

  return value;
}

export function numberUpTo(text: string, highest: number, message: string): number {
  const number = Number(text);
  if (!Number.isInteger(number) || number < 1 || number > highest) throw new Error(message);

  return number;
}

export const isModelName = (name: string): name is string => MODEL_NAME.test(name);
/** A label becomes part of a file name. */
export const isLabel = (label: string): label is string => LABEL.test(label);
