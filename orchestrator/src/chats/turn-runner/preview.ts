import { randomUUID } from 'node:crypto';
import { transcriptFor } from '../chat-store/index.ts';
import type { ChatMeta, ChatStore } from '../chat-store/index.ts';
import type { PreparedTurn, StartTurnInput } from './types.ts';
import type { PdfTexts } from '../../pdf/pdf-texts.ts';
import { reviewGoal, reviewMessages, reviewOptions } from './message-review.ts';
import type { MessageReview } from './message-review.ts';
import type { FoundNotesDependencies } from './found-notes.ts';
import { searchLimitsOf } from './read-limits.ts';
import { loadFollowedNotes } from './turn-context.ts';
import type { FollowedDependencies } from './turn-context.ts';
import { SKILL_PARTLY_HIDDEN } from '../../../../core/src/skills/skill-constants.ts';
import type { Provider } from '../../providers/provider-types.ts';
import { KRAKEN_TEXT } from '../kraken/kraken-constants.ts';
import { PLANNER_TEXT } from '../planner/planner-constants.ts';

type Preview = FoundNotesDependencies &
  FollowedDependencies & {
    chat: ChatMeta | null;
    chatId: string;
    store: ChatStore;
    input: StartTurnInput;
    prepared: PreparedTurn;
    pdfTexts: PdfTexts;
  };
const PREVIEW_TIMEOUT_MS = 60_000;

async function previewMessages({ chat, chatId, input, store, prepared: { provider } }: Preview, turnId: string) {
  const messages = chat ? transcriptFor(await store.messages(chatId), provider, chat.shares?.[provider.id]?.upTo) : [];
  messages.push({
    id: turnId,
    ts: Date.now(),
    role: 'user',
    parts: [{ type: 'text', text: input.text }, ...(input.attachments ?? [])],
    meta: {
      contextUuids: input.contextUuids,
      ...(input.contextItems ? { contextItems: input.contextItems } : {}),
    },
  });

  return messages;
}

async function checkedMessages(
  options: Preview,
  turnId: string,
  { signal, notice }: Pick<MessageReview, 'signal' | 'notice'>,
) {
  const { chatId, review, pdfTexts, prepared } = options;
  const messages = await previewMessages(options, turnId);
  if (!review) return messages;

  const place = { chatId, turnId, recipient: prepared.provider.id, preview: true };
  return reviewMessages({ review, pdfTexts, place, signal, notice }, messages);
}

async function previewNotes(
  { chatId, input, notes: source, projects, review, prepared: { provider } }: Preview,
  turnId: string,
  signal: AbortSignal,
) {
  const { locality } = provider;
  const notes = input.retrieved?.length
    ? await source?.render(input.retrieved, { locality, signal, ...searchLimitsOf(input, locality, projects) })
    : undefined;
  const reviewed =
    notes &&
    (await review?.reviewText(notes.text, {
      chatId,
      turnId,
      preview: true,
      recipient: provider.id,
      what: 'retrieved notes',
      sourceUuids: notes.sentUuidsBySource,
    }));
  return reviewed?.text ?? notes?.text;
}

export async function previewTurn(options: Preview, preview: NonNullable<Provider['preview']>) {
  const { prepared, chatId, input } = options;
  const turnId = randomUUID();
  const warnings: string[] = [];
  const signal = AbortSignal.timeout(PREVIEW_TIMEOUT_MS);
  const messages = await checkedMessages(options, turnId, { signal, notice: (message) => warnings.push(message) });
  const place = { chatId, turnId, recipient: prepared.provider.id, preview: true };
  const { project, skills } = await loadFollowedNotes(options, input, { locality: prepared.provider.locality, place });
  const retrievalContext = await previewNotes(options, turnId, signal);
  const view = await preview({
    chatId,
    turnId,
    signal,
    messages,
    preview: true,
    ...previewCommand(prepared),
    goalPrompt: prepared.goalPrompt,
    continuePrompt: prepared.continuePrompt,
    ...(prepared.continuation ? { continuing: { attempt: 1 } } : {}),
    claudeGoal: await reviewGoal(options.review, place, prepared.claudeGoal),
    model: prepared.modelId,
    effort: input.effort,
    limits: prepared.limits,
    contextWindowTokens: prepared.contextWindowTokens,
    web: prepared.web,
    options: await reviewOptions(options.review, place, prepared.options),
    ...(retrievalContext ? { retrievalContext } : {}),
    ...(skills?.text ? { skills: skills.text } : {}),
    ...(project ? { project } : {}),
    emit: (event) => {
      if (event.type === 'notice') warnings.push(event.message);
    },
  });
  view.warnings.push(...warnings);
  if (skills && skills.hiddenCount > 0) view.warnings.push(SKILL_PARTLY_HIDDEN);

  previewWarnings(prepared, view.warnings);
  return view;
}

const BACKUP_HISTORY = {
  shared: 'with earlier messages and progress, but not messages to local models that you haven’t shared with it',
  private: 'without chat history',
} as const;

function previewWarnings(prepared: PreparedTurn, warnings: string[]) {
  const { checker, second: backup } = prepared.continuation?.input.continueMode ?? {};

  if (checker) {
    warnings.push(
      `After each answer, ${checker.provider} (${checker.model}) receives this request, its text files and the answer to check the progress.`,
    );
  }

  if (backup) {
    const history = backup.shareContext ? BACKUP_HISTORY.shared : BACKUP_HISTORY.private;
    warnings.push(
      `On a usage limit, ${backup.provider} (${backup.model}) may receive this request and attachments ${history}.`,
    );
  }

  if (prepared.planner) warnings.push(PLANNER_TEXT.preview);
  if (prepared.kraken) warnings.push(KRAKEN_TEXT.preview);
}

function previewCommand({ command }: PreparedTurn) {
  if (command === 'plan') return { mode: 'plan-only' as const };

  return command === 'goal' ? { goalPass: 1 } : {};
}
