import { readList, readRecord, readText } from '../../../core/src/shared/field-readers.ts';
import type { Data } from '../../../core/src/shared/field-readers.ts';

/** Reads the full record of a chat that Claude Code wrote, as far as a person needs it to follow the chat. */

export type ChatEntry = {
  who: 'user' | 'model' | 'call' | 'result';
  text: string;
};

const OUR_TOOL = /^mcp__lsq__/u;
const TOOL_USE = 'tool_use';
const TOOL_RESULT = 'tool_result';
const CUT_MARK = '…';

/** What a person sees of each kind of entry. The whole text is in the file of the record. */
const SHOWN_CHARS: Readonly<Record<ChatEntry['who'], number>> = { user: 1200, model: 4000, call: 800, result: 600 };

function resultText(content: unknown): string {
  if (typeof content === 'string') return content;

  return readList(content)
    .map((part) => readText(readRecord(part).text) ?? '')
    .join('\n');
}

function toEntry(block: Data, role: unknown): ChatEntry | null {
  if (block.type === TOOL_RESULT) return { who: 'result', text: resultText(block.content) };

  if (block.type === TOOL_USE) {
    const name = String(block.name).replace(OUR_TOOL, '');
    return { who: 'call', text: `${name} ${JSON.stringify(block.input)}` };
  }

  const text = readText(block.text);
  return text === undefined ? null : { who: role === 'user' ? 'user' : 'model', text };
}

function entriesOf(line: string): ChatEntry[] {
  const { type, message } = readRecord(JSON.parse(line));
  if (type !== 'user' && type !== 'assistant') return [];

  const { role, content } = readRecord(message);
  const blocks = typeof content === 'string' ? [{ text: content }] : readList(content).map(readRecord);
  return blocks.flatMap((block) => toEntry(block, role) ?? []);
}

export function readChatRecord(text: string): ChatEntry[] {
  return text
    .split('\n')
    .filter((line) => line !== '')
    .flatMap(entriesOf);
}

/** The chat as a person would read it. With `isFull`, nothing is cut off. */
export function formatChatRecord(entries: readonly ChatEntry[], isFull = false): string {
  return entries
    .map(({ who, text }) => {
      const limit = isFull ? Infinity : SHOWN_CHARS[who];
      const shown = text.length > limit ? `${text.slice(0, limit)}${CUT_MARK} (${text.length} characters)` : text;
      return `${who.toUpperCase()}\n${shown}`;
    })
    .join('\n\n');
}
