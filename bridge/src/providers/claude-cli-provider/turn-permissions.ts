import type { TurnRequest } from '../provider-types.ts';
import { AGENT_MESSAGE_TOOL, reviewAgentMessage } from './agent-message-review.ts';
import { permissionReviewer } from './permission-tool.ts';
import type { PermissionReview } from './permission-tool.ts';
import type { McpAccess } from './types.ts';
import { WEB_PAGE_TOOL } from './web-page-review-constants.ts';
import type { WebPageReview } from './web-page-review.ts';

export type PermissionReviewers = { webPages: WebPageReview; cwd: string };

/** Who answers Claude Code about the tools that need a look at each use, or undefined when this turn has none. */
export function turnPermissions(
  { webPages, cwd }: PermissionReviewers,
  turnRequest: TurnRequest,
  { sessionId, allowedTools }: McpAccess,
): PermissionReview | undefined {
  const reviews: [tool: string, review: PermissionReview][] = [
    [WEB_PAGE_TOOL, (question) => webPages.answer(turnRequest, question)],
    [AGENT_MESSAGE_TOOL, (question) => reviewAgentMessage({ cwd, sessionId }, question)],
  ];
  const offered = reviews.filter(([name]) => allowedTools.includes(name));
  return offered.length > 0 ? permissionReviewer(new Map(offered)) : undefined;
}
