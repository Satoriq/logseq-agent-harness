import type { ToolDef } from '../../tools/tool-contracts/index.ts';

/** A read that also moves on: each call hands out the next notes of an investigation. */
const NEXT_NOTES = 'next_notes';
/** Claude gets these tools in its prompt and needs no ToolSearch first. The write tools stay out, they are long. */
const ALWAYS_LOAD = { 'anthropic/alwaysLoad': true };

/** `readOnlyHint` lets the model's program run several reads at the same time. */
function readToolHints({ name, kind }: ToolDef) {
  if (kind !== 'read' || name === NEXT_NOTES) return {};

  return { annotations: { readOnlyHint: true }, _meta: ALWAYS_LOAD };
}

/**
 * A tool as `tools/list` shows it. Connected apps get no hints: they may ask the user less often about a tool that
 * says it only reads.
 */
export function listedTool(tool: ToolDef, isOwnTurn: boolean) {
  const { name, description, inputSchema } = tool;
  return { name, description, inputSchema, ...(isOwnTurn ? readToolHints(tool) : {}) };
}
