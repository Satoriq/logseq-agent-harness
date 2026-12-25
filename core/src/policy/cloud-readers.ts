import type { ApprovalRequest } from '../contracts/approval.ts';
import { chainOf } from '../graph/graph-entities.ts';
import type { GNode } from '../graph/graph-entities.ts';
import { visibleTo } from './privacy-policy.ts';
import type { Policy } from './privacy-policy.ts';

export const CLOUD_READERS_WARNING =
  'Cloud models can read this place. A local model wrote this and may have used private notes. Check that nothing private is in it.';

/** Whether a cloud model could read something new in one of these places. */
export function isOpenToCloud(policy: Pick<Policy, 'evaluate'>, places: readonly GNode[]): boolean {
  return places.some((node) => visibleTo(policy.evaluate({ node, chain: chainOf(node) }).visibility, 'cloud'));
}

/** Always a card, so "Apply all" and automatic approval can't skip the warning. The user may switch it off for the chat. */
export function withCloudReadersWarning<Card extends Pick<ApprovalRequest, 'warnings'>>(
  card: Card,
): Card & Pick<ApprovalRequest, 'warnings' | 'alwaysAsk' | 'offersChat'> {
  return { ...card, warnings: [CLOUD_READERS_WARNING, ...card.warnings], alwaysAsk: true, offersChat: true };
}

/** The card for a chat in which the user has allowed the warning. Its other warnings stay. */
export function withoutCloudReadersWarning({ offersChat, ...card }: ApprovalRequest): ApprovalRequest {
  return offersChat ? { ...card, warnings: card.warnings.filter((text) => text !== CLOUD_READERS_WARNING) } : card;
}
