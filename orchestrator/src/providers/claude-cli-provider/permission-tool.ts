import { readText } from '../../../../core/src/shared/field-readers.ts';
import { objectInput } from '../../../../core/src/tools/input-schema.ts';
import type { McpSession } from '../../mcp/mcp-endpoint/index.ts';

/** Claude Code calls this before it uses a tool that the turn offers but does not approve. It hides it from the model. */
export const PERMISSION_TOOL = {
  name: 'tool_permission',
  description: 'Decides whether Claude Code may use a tool.',
  inputSchema: objectInput({
    tool_name: { type: 'string' },
    input: { type: 'object' },
    tool_use_id: { type: 'string' },
  }),
};

const NOT_AVAILABLE = 'Not available in this chat.';

export type PermissionQuestion = Record<string, unknown>;
/** The answer is in the form `--permission-prompt-tool` expects. */
export type PermissionReview = (question: PermissionQuestion) => Promise<string>;

/** `refusal` is what Claude is told instead, or null when the tool may run. */
export function permissionAnswer(input: Record<string, unknown>, refusal: string | null): string {
  return JSON.stringify(
    refusal === null ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: refusal },
  );
}

/** Each question goes to the review of its tool. A tool without one is refused. */
export function permissionReviewer(reviews: ReadonlyMap<string, PermissionReview>): PermissionReview {
  return async (question) => {
    const review = reviews.get(readText(question.tool_name) ?? '');
    return review ? review(question) : permissionAnswer({}, NOT_AVAILABLE);
  };
}

/** All that an agent beside the chat gets of the chat's own actions: Claude Code's questions. */
export function permissionActions(review: PermissionReview): NonNullable<McpSession['chatActions']> {
  return {
    definitions: [PERMISSION_TOOL],
    planning: () => false,
    run: (_name, question) => review(question),
  };
}
