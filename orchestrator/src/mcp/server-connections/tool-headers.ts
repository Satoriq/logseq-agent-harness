import { isRecord } from '../../../../core/src/shared/guards.ts';
import { readRecord, readText } from '../../../../core/src/shared/field-readers.ts';
import type { Data } from '../../../../core/src/shared/field-readers.ts';

/** An argument that MCP 2026-07-28 servers want repeated in an `Mcp-Param-*` header. */
export type HeaderParameter = { header: string; path: readonly string[] };

const HEADER_PREFIX = 'Mcp-Param-';
const ANNOTATION = 'x-mcp-header';
const ANNOTATION_IN_JSON = `"${ANNOTATION}":`;
const HEADER_TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/u;
const PRIMITIVE_TYPES: ReadonlySet<unknown> = new Set(['string', 'integer', 'boolean']);
/** Visible ASCII and inner spaces. Anything else travels as Base64, so a value can never start a new header. */
const PLAIN_VALUE = /^[\x21-\x7e](?:[\x20-\x7e]*[\x21-\x7e])?$/u;
const ENCODED = { start: '=?base64?', end: '?=' } as const;

function annotatedProperties(schema: Data, path: readonly string[]): { schema: Data; path: readonly string[] }[] {
  return Object.entries(readRecord(schema.properties)).flatMap(([name, value]) => {
    const property = readRecord(value);
    const propertyPath = [...path, name];
    const own = ANNOTATION in property ? [{ schema: property, path: propertyPath }] : [];
    return [...own, ...annotatedProperties(property, propertyPath)];
  });
}

/** The arguments to repeat as headers. Null when the schema breaks the rules: such a tool must not be used. */
export function readHeaderParameters(inputSchema: Data): HeaderParameter[] | null {
  const annotated = annotatedProperties(inputSchema, []);
  // One in a list, a condition or a reference has no single place in the arguments.
  if (JSON.stringify(inputSchema).split(ANNOTATION_IN_JSON).length - 1 !== annotated.length) return null;

  const parameters: HeaderParameter[] = [];

  for (const { schema, path } of annotated) {
    const name = readText(schema[ANNOTATION]);
    if (name === undefined || !HEADER_TOKEN.test(name) || !PRIMITIVE_TYPES.has(schema.type)) return null;

    parameters.push({ header: `${HEADER_PREFIX}${name}`, path });
  }

  const names = new Set(parameters.map(({ header }) => header.toLowerCase()));
  return names.size === parameters.length ? parameters : null;
}

export function encodeHeaderValue(value: string): string {
  const looksEncoded = value.startsWith(ENCODED.start) && value.endsWith(ENCODED.end);
  if (PLAIN_VALUE.test(value) && !looksEncoded) return value;

  return `${ENCODED.start}${Buffer.from(value, 'utf8').toString('base64')}${ENCODED.end}`;
}

export function argumentHeaders(parameters: readonly HeaderParameter[], toolArguments: Data): Record<string, string> {
  const headers: Record<string, string> = {};

  for (const { header, path } of parameters) {
    const value = path.reduce<unknown>((parent, name) => (isRecord(parent) ? parent[name] : undefined), toolArguments);

    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      headers[header] = encodeHeaderValue(String(value));
    }
  }

  return headers;
}
