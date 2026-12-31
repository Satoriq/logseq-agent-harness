import { isRecord } from '../../../../core/src/shared/guards.ts';

/**
 * Logseq's local graph server takes and returns Transit, a form of JSON that also has keywords, symbols and ids.
 * This covers what the Orchestrator's fixed queries use. Anything else throws, and the `logseq` command does that read.
 */

export class GraphServerFormatError extends Error {}

const EDN_TOKEN = /[\s,]*(?<token>"(?:\\.|[^"\\])*"|#\{|#uuid(?=[\s"])|[()[\]{}]|[^\s,()[\]{}"#\\;@^`~]+)/y;
const ONLY_SPACE = /^[\s,]*$/;
const EDN_NUMBER = /^[+-]?\d+$/;
const NEEDS_ESCAPE = /^[~^`]/;
const EDN_CONSTANTS: ReadonlyMap<string, unknown> = new Map<string, unknown>([
  ['nil', null],
  ['true', true],
  ['false', false],
]);
const LIST_TAG = '~#list';
const SET_TAG = '~#set';
const MAP_MARK = '^ ';
const CLOSING: ReadonlySet<string> = new Set([']', ')', '}']);
const COLLECTIONS: ReadonlyMap<string, { end: string; wrap: (items: unknown[]) => unknown[] }> = new Map([
  ['[', { end: ']', wrap: (items: unknown[]) => items }],
  ['(', { end: ')', wrap: (items: unknown[]) => [LIST_TAG, items] }],
  ['{', { end: '}', wrap: (items: unknown[]) => [MAP_MARK, ...items] }],
  ['#{', { end: '}', wrap: (items: unknown[]) => [SET_TAG, items] }],
]);

function ednTokens(text: string): string[] {
  const pattern = new RegExp(EDN_TOKEN);
  const tokens: string[] = [];
  let end = 0;

  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    tokens.push(match.groups?.token ?? '');
    end = pattern.lastIndex;
  }

  if (!ONLY_SPACE.test(text.slice(end))) throw new GraphServerFormatError('unsupported query text');

  return tokens;
}

function ednText(token: string | undefined): string {
  if (!token?.startsWith('"')) throw new GraphServerFormatError('expected a text');

  return JSON.parse(token) as string;
}

function atomToTransit(token: string): unknown {
  if (CLOSING.has(token)) throw new GraphServerFormatError('unexpected end of a list');
  if (EDN_CONSTANTS.has(token)) return EDN_CONSTANTS.get(token);
  if (token.startsWith(':')) return `~${token}`;
  if (!EDN_NUMBER.test(token)) return `~$${token}`;

  const value = Number(token);
  if (!Number.isSafeInteger(value)) throw new GraphServerFormatError('number out of range');

  return value;
}

/** One EDN value, such as a query or its inputs, as a Transit value. */
export function ednToTransit(text: string): unknown {
  const tokens = ednTokens(text);
  let position = 0;

  const readValue = (): unknown => {
    const token = tokens[position++];
    if (token === undefined) throw new GraphServerFormatError('query text ends too early');
    if (token === '#uuid') return `~u${ednText(tokens[position++])}`;

    if (token.startsWith('"')) {
      const value = ednText(token);
      return NEEDS_ESCAPE.test(value) ? `~${value}` : value;
    }

    const collection = COLLECTIONS.get(token);
    if (!collection) return atomToTransit(token);

    const items: unknown[] = [];
    while (tokens[position] !== collection.end) items.push(readValue());
    position += 1;
    return collection.wrap(items);
  };

  const value = readValue();
  if (position !== tokens.length) throw new GraphServerFormatError('more than one value');

  return value;
}

/** Transit writes a repeated name once and then refers to it by its number, in this base. */
const CACHE_BASE = 44;
const CACHE_SIZE = CACHE_BASE * CACHE_BASE;
const CACHE_FIRST_CODE = 48;
const MIN_CACHED_LENGTH = 4;
const CACHED_KIND = /^~[:$#]/;
/** A keyword or an id. */
const PLAIN_KIND = /^~[:u]/;
const ESCAPED = /^~[~^`]/;
const CACHE_REFERENCE = /^\^[0-[](?:[0-[])?$/;
const UNWRAPPED_TAGS: ReadonlySet<string> = new Set([LIST_TAG, SET_TAG, "~#'"]);

class TransitReader {
  #names: string[] = [];

  read(value: unknown): unknown {
    if (typeof value === 'string') return plainText(this.#name(value, false));
    if (Array.isArray(value)) return this.#readArray(value);
    if (isRecord(value)) throw new GraphServerFormatError('unexpected object');

    return value;
  }

  #readArray(items: readonly unknown[]): unknown {
    const [first, ...others] = items;
    if (first === MAP_MARK) return this.#readMap(others);
    if (typeof first !== 'string') return items.map((item) => this.read(item));

    const name = this.#name(first, false);
    if (!name.startsWith('~#')) return [plainText(name), ...others.map((item) => this.read(item))];
    if (!UNWRAPPED_TAGS.has(name) || others.length !== 1) throw new GraphServerFormatError('unknown kind of value');

    return this.read(others[0]);
  }

  #readMap(items: readonly unknown[]): Record<string, unknown> {
    const entries: [string, unknown][] = [];

    for (let index = 0; index < items.length; index += 2) {
      const key = items[index];
      if (typeof key !== 'string') throw new GraphServerFormatError('unexpected key');

      // The key comes first in the text, so it also gets its number first.
      const name = plainText(this.#name(key, true));
      entries.push([name, this.read(items[index + 1])]);
    }

    return Object.fromEntries(entries);
  }

  #name(text: string, isKey: boolean): string {
    if (text.startsWith('^')) return this.#referredName(text);

    if (text.length >= MIN_CACHED_LENGTH && (isKey || CACHED_KIND.test(text))) {
      if (this.#names.length === CACHE_SIZE) this.#names = [];

      this.#names.push(text);
    }

    return text;
  }

  #referredName(reference: string): string {
    if (!CACHE_REFERENCE.test(reference)) throw new GraphServerFormatError('unknown reference');

    const index = [...reference.slice(1)].reduce(
      (sum, character) => sum * CACHE_BASE + character.charCodeAt(0) - CACHE_FIRST_CODE,
      0,
    );
    const name = this.#names[index];
    if (name === undefined) throw new GraphServerFormatError('unknown reference');

    return name;
  }
}

/** Keywords and ids as the plain text that `logseq --output=json` prints. */
function plainText(text: string): string {
  if (!text.startsWith('~')) return text;

  const value = text.slice(2);
  if (PLAIN_KIND.test(text)) return value;
  if (ESCAPED.test(text)) return text.slice(1);

  throw new GraphServerFormatError('unknown kind of text');
}

/** A Transit answer in the same shape as the JSON output of the `logseq` command. */
export function transitToJson(value: unknown): unknown {
  return new TransitReader().read(value);
}
