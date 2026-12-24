import type { ToolDef } from '../contracts/tool.ts';
import { isRecord } from '../shared/guards.ts';
import { TOOL_EXAMPLES } from './tool-examples-constants.ts';
import type { Example } from './tool-examples-constants.ts';

const MAX_EXAMPLES = 2;
const EXAMPLES_START = '\nExample arguments: ';
/** In a smaller context the tool descriptions would take the room of what the tools return. */
const MIN_CONTEXT_TOKENS = 16_384;

/** Both engines share tool names, not always schemas: an example must use only arguments that this tool has. */
function fits(example: Example, schema: ToolDef['inputSchema']): boolean {
  const { properties, required } = schema as { properties?: unknown; required?: unknown };
  if (!isRecord(properties)) return false;

  const needed: unknown[] = Array.isArray(required) ? required : [];

  return (
    Object.keys(example).every((key) => Object.hasOwn(properties, key)) &&
    needed.every((key) => typeof key === 'string' && Object.hasOwn(example, key))
  );
}

/** The tool with its sample calls at the end of its description. */
export function withExamples(tool: ToolDef): ToolDef {
  if (!Object.hasOwn(TOOL_EXAMPLES, tool.name)) return tool;

  const samples = (TOOL_EXAMPLES[tool.name] ?? [])
    .filter((example) => fits(example, tool.inputSchema))
    .slice(0, MAX_EXAMPLES)
    .map((example) => JSON.stringify(example));
  if (samples.length === 0) return tool;

  return { ...tool, description: `${tool.description}${EXAMPLES_START}${samples.join(' or ')}` };
}

/** The tools as a model with this context should get them: a small one gets no sample calls. */
export function toolsForContext(tools: readonly ToolDef[], contextTokens: number): ToolDef[] {
  if (contextTokens >= MIN_CONTEXT_TOKENS) return [...tools];

  return tools.map((tool) => ({ ...tool, description: tool.description.split(EXAMPLES_START)[0] ?? '' }));
}
