import { scopedQuestion, type SearchScope } from '../../../../core/src/tools/search-scope.ts';
import { omitKeys, omitUndefined } from '../../../../core/src/shared/objects.ts';
import { isSkillOnlyText } from '../../../../core/src/contracts/skills.ts';
import type { ChatAttachment, ContextItem, QueuedTurn } from '../../contracts/plugin-contracts.ts';
import type { SendInput } from '../../transport/bridge-client/index.ts';
import { optionsForProvider } from '../chat-view-utils.ts';
import type { ModelControls } from '../model-controls/index.ts';
import { CHAT_VIEW_TEXT } from './chat-view-constants.ts';
import type { Draft } from './composer.ts';

const MAX_CHAT_TITLE_CHARS = 60;

export function hasImage(attachments: readonly ChatAttachment[]): boolean {
  return attachments.some((attachment) => attachment.type === 'image');
}

/**
 * What a chat is called until you rename it: its first message, or the files it came with. Never a skill's name:
 * it may be hidden from cloud models, and they can read the title once you save the chat as a page.
 */
export function newChatTitle({ text, attachments }: Draft): string {
  const words = isSkillOnlyText(text) ? '' : text;
  const title = words || attachments.map(({ name }) => name).join(', ') || CHAT_VIEW_TEXT.newChat;
  return title.slice(0, MAX_CHAT_TITLE_CHARS);
}

/** Searching outside the project means nothing in a chat that has none. */
function scopeOf({ scope, project }: Draft & { scope?: SearchScope | undefined }): SearchScope | undefined {
  return scope?.everywhere && !project ? omitKeys(scope, ['everywhere']) : scope;
}

export function sendInput(
  draft: Draft & { scope?: SearchScope | undefined; earlier?: string[] },
  controls: ModelControls,
  items: ContextItem[],
): SendInput {
  const { providerId, modelId, effortLevel, chatOptions, searchesWeb, sendsKraken, plansFirst } = controls;
  // Resolve inheritance only for this request so a tab never stores a snapshot of the defaults.
  const options = optionsForProvider({ ...chatOptions, auto: chatOptions.auto ?? controls.globalAuto }, providerId);
  return {
    text: scopedQuestion(draft.text, scopeOf(draft)),
    ...(draft.attachments.length > 0 ? { attachments: [...draft.attachments] } : {}),
    provider: providerId,
    model: modelId,
    effort: effortLevel,
    context: { items },
    ...(draft.skills?.length ? { skills: draft.skills.map(({ uuid }) => uuid) } : {}),
    // "Use the skill I picked" is no question to search the notes for.
    ...(isSkillOnlyText(draft.text) ? { retrieved: [] } : {}),
    ...(searchesWeb ? { web: true } : {}),
    ...(sendsKraken ? { kraken: true } : {}),
    ...omitUndefined({
      earlier: draft.earlier,
      project: draft.project,
      planner: plansFirst ? modelId : undefined,
      options: options ?? undefined,
    }),
  };
}

/** An accepted message as the queue shows it, until the bridge starts it. */
export function queuedTurn(id: string, { text, attachments, provider, model, effort }: SendInput): QueuedTurn {
  const files = (attachments ?? []).map(({ type, name }) => `[${type === 'image' ? 'image' : 'file'}: ${name}]`);
  return {
    id,
    queuedAt: Date.now(),
    text: text || files.join(' '),
    ...(attachments ? { attachments } : {}),
    providerId: provider,
    model,
    effort,
    contextUuids: [],
  };
}
