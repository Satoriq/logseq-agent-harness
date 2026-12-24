import { MAX_CONDITION_TEXT_CHARS, MAX_SEPARATOR_CHARS } from './condition-constants.ts';

/** What a condition can call on a text or a list. Nothing else of JavaScript can be reached. */

/** A function written in the condition, ready to be called with one item and its place in the list. */
export type Callback = (item: unknown, index: number) => unknown;
export type MethodInputs = { values: readonly unknown[]; callback: Callback };

function asText(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

function asIndex(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}

const TEXT_METHODS: ReadonlyMap<string, (text: string, inputs: MethodInputs) => unknown> = new Map<
  string,
  (text: string, inputs: MethodInputs) => unknown
>([
  ['includes', (text, { values: [part] }) => text.includes(asText(part))],
  ['startsWith', (text, { values: [part] }) => text.startsWith(asText(part))],
  ['endsWith', (text, { values: [part] }) => text.endsWith(asText(part))],
  ['indexOf', (text, { values: [part] }) => text.indexOf(asText(part))],
  ['toLowerCase', (text) => text.toLowerCase()],
  ['toUpperCase', (text) => text.toUpperCase()],
  ['trim', (text) => text.trim()],
  ['split', (text, { values: [separator] }) => text.split(asText(separator))],
  ['slice', (text, { values: [from, to] }) => text.slice(asIndex(from), asIndex(to))],
]);

const LIST_METHODS: ReadonlyMap<string, (list: readonly unknown[], inputs: MethodInputs) => unknown> = new Map<
  string,
  (list: readonly unknown[], inputs: MethodInputs) => unknown
>([
  ['some', (list, { callback }) => list.some((item, index) => Boolean(callback(item, index)))],
  ['every', (list, { callback }) => list.every((item, index) => Boolean(callback(item, index)))],
  ['filter', (list, { callback }) => list.filter((item, index) => Boolean(callback(item, index)))],
  ['find', (list, { callback }) => list.find((item, index) => Boolean(callback(item, index)))],
  ['map', (list, { callback }) => list.map(callback)],
  ['includes', (list, { values: [item] }) => list.includes(item)],
  ['slice', (list, { values: [from, to] }) => list.slice(asIndex(from), asIndex(to))],
  ['join', (list, { values: [separator] }) => joined(list, asText(separator))],
]);

function joined(list: readonly unknown[], separator: string): string {
  return list.map(asText).join(separator.slice(0, MAX_SEPARATOR_CHARS)).slice(0, MAX_CONDITION_TEXT_CHARS);
}

/** Undefined when the value has no such method. */
export function methodOf(value: unknown, name: string): ((inputs: MethodInputs) => unknown) | undefined {
  if (typeof value === 'string') {
    const method = TEXT_METHODS.get(name);
    return method && ((inputs) => method(value, inputs));
  }

  const method = Array.isArray(value) ? LIST_METHODS.get(name) : undefined;
  return method && ((inputs) => method(value as unknown[], inputs));
}
