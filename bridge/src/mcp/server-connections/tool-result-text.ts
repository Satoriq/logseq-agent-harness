import { readList, readRecord, readText } from '../../../../core/src/shared/field-readers.ts';
import type { Data } from '../../../../core/src/shared/field-readers.ts';
import type { McpToolAnswer } from './types.ts';

const LEFT_OUT = (type: string): string => `[${type} left out]`;

/** Text only: pictures, sound and files of a server are named, never fetched or passed on. */
function contentText(value: unknown): string {
  const item = readRecord(value);
  const text = readText(item.text) ?? readText(readRecord(item.resource).text);
  if (text !== undefined) return text;

  const address = readText(item.uri);
  if (address === undefined) return LEFT_OUT(readText(item.type) ?? 'content');

  return `${readText(item.title) ?? readText(item.name) ?? 'link'}: ${address}`;
}

export function readToolAnswer(result: Data): McpToolAnswer {
  const parts = readList(result.content).map(contentText);
  const structured = result.structuredContent;
  const text = parts.length === 0 && structured !== undefined ? JSON.stringify(structured) : parts.join('\n');
  return { text, isError: result.isError === true };
}
