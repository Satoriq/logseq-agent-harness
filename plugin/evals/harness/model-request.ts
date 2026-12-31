import { readList, readRecord, readText } from '../../../core/src/shared/field-readers.ts';
import type { Data } from '../../../core/src/shared/field-readers.ts';

/** Reads what the `claude` program sends to the model, as far as the checks need it. */

export type OfferedTool = { name: string; size: number };

export type ModelRequest = {
  /** The whole system prompt. */
  system: string;
  /** Every message as the text that the model gets. */
  messages: { role: string; text: string }[];
  /** What the tools gave back that the model called last. */
  results: string[];
  tools: OfferedTool[];
  model: string;
  /** The length of the whole request. */
  size: number;
  /** The tools, the system prompt and then each message, in the order in which the server reads them. */
  parts: string[];
};

const TOOL_RESULT = 'tool_result';
const ASSISTANT = 'assistant';
/** Who speaks when a local model gets back what a tool found. */
const TOOL_ROLE = 'tool';
/**
 * Claude Code adds this to an error when the tool was called before it was looked up. A real model looks it up first,
 * so for the checks only the words of the Orchestrator count.
 */
const SCHEMA_NOTE = /\s*This tool's input schema was not in your prompt[\s\S]*$/u;
/** Says up to where the server should keep a request. It moves with every request and is no text. */
const CACHE_MARK = 'cache_control';

function contentText(content: unknown): string {
  if (typeof content === 'string') return content;

  return readList(content)
    .map(readRecord)
    .map((block) => readText(block.text) ?? contentText(block.content ?? JSON.stringify(block.input ?? '')))
    .join('\n');
}

const plainJson = (value: unknown): string =>
  JSON.stringify(value, (name, entry: unknown) => (name === CACHE_MARK ? undefined : entry));

/** A message can be one text or a list with one text. For the model that is the same. */
const messagePart = ({ role, content }: Data): string =>
  plainJson({ role, content: typeof content === 'string' ? [{ type: 'text', text: content }] : content });

/** What came in since the model spoke last, in the order of its calls: the fastest tool may have answered first. */
function newResults(messages: readonly Data[]): string[] {
  const spoken = messages.findLastIndex(({ role }) => role === ASSISTANT);
  const calls = readList(messages[spoken]?.content).map((block) => readRecord(block).id);
  return messages
    .slice(spoken + 1)
    .flatMap(({ content }) => readList(content))
    .map(readRecord)
    .filter(({ type }) => type === TOOL_RESULT)
    .sort((one, other) => calls.indexOf(one.tool_use_id) - calls.indexOf(other.tool_use_id))
    .map(({ content }) => contentText(content).replace(SCHEMA_NOTE, ''));
}

export function readModelRequest(text: string): ModelRequest {
  const body = readRecord(JSON.parse(text));
  const messages = readList(body.messages).map(readRecord);
  const tools = readList(body.tools);
  return {
    system: contentText(body.system),
    messages: messages.map(({ role, content }) => ({ role: String(role), text: contentText(content) })),
    results: newResults(messages),
    tools: tools.map((tool) => ({ name: String(readRecord(tool).name), size: JSON.stringify(tool).length })),
    model: String(body.model),
    size: text.length,
    parts: [plainJson(tools), plainJson(body.system ?? ''), ...messages.map(messagePart)],
  };
}

/** The same for a local model, as the Orchestrator asks Ollama for it. */
export function readLocalRequest(text: string): ModelRequest {
  const body = readRecord(JSON.parse(text));
  const [system = {}, ...messages] = readList(body.messages).map(readRecord);
  const tools = readList(body.tools);
  const spoken = messages.findLastIndex(({ role }) => role === ASSISTANT);
  return {
    system: contentText(system.content),
    messages: messages.map(({ role, content }) => ({ role: String(role), text: contentText(content) })),
    results: messages
      .slice(spoken + 1)
      .flatMap(({ role, content }) => (role === TOOL_ROLE ? [contentText(content)] : [])),
    tools: tools.map((tool) => ({
      name: String(readRecord(readRecord(tool).function).name),
      size: JSON.stringify(tool).length,
    })),
    model: String(body.model),
    size: text.length,
    parts: [plainJson(tools), plainJson(system), ...messages.map(messagePart)],
  };
}

/** Everything that the model reads in a request, as one text. */
export const wholeText = ({ system, messages }: ModelRequest): string =>
  [system, ...messages.map(({ text }) => text)].join('\n');

/**
 * How much of an earlier request stands unchanged at the start of a later one, from 0 to 1. The server can only
 * reuse what is the same from the very start; the rest is read, and paid for, again.
 */
export function sameStart(earlier: ModelRequest, later: ModelRequest): number {
  const [old, now] = [earlier.parts.join('\n'), later.parts.join('\n')];
  let same = 0;
  while (same < old.length && old[same] === now[same]) same += 1;

  return same / Math.max(1, old.length);
}

/** Where a later request begins to differ from an earlier one, for the report. */
export function firstDifference(earlier: ModelRequest, later: ModelRequest): string {
  const index = earlier.parts.findIndex((part, place) => part !== later.parts[place]);
  if (index === -1) return 'nothing';
  if (index === 0) return 'the list of tools';

  return index === 1 ? 'the system prompt' : `message ${index - 1}`;
}
