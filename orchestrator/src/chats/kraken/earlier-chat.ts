import { LOCAL_MODEL_CONTEXT_CHARS_PER_TOKEN } from '../../../../core/src/shared/local-model-context.ts';
import { searchSettingsOf } from '../../../../core/src/contracts/search-settings.ts';
import { PERCENT } from '../../../../core/src/shared/units.ts';
import type { Provider, TurnRequest } from '../../providers/provider-types.ts';
import { formatPriorConversation } from '../../providers/provider-utils.ts';
import type { StoredMessage } from '../chat-store/index.ts';
import { KRAKEN_SUMMARY_STEP, KRAKEN_TEXT, SUMMARY_PIECE_PERCENT } from './kraken-constants.ts';
import { chatSummaryPrompt } from './kraken-prompts.ts';

export type EarlierChat = { messages: StoredMessage[]; summary?: string };

export function charactersOf(windowTokens: number, percent: number): number {
  return Math.floor((windowTokens * LOCAL_MODEL_CONTEXT_CHARS_PER_TOKEN * percent) / PERCENT);
}

/**
 * The chat before the newest message: as it is while it is short, otherwise a summary by a separate agent. Nothing when
 * the user lets the agent see only the question.
 */
export async function earlierChat(
  provider: Provider,
  request: TurnRequest,
  windowTokens: number,
): Promise<EarlierChat> {
  const { agentContext, chatSummaryPercent } = searchSettingsOf(request.options);
  if (agentContext === 'question') return { messages: [] };

  const transcript = formatPriorConversation(request.messages);
  const maxCharacters = charactersOf(windowTokens, chatSummaryPercent);
  if (transcript.length <= maxCharacters) return { messages: request.messages.slice(0, -1) };

  const pieces = splitText(transcript, charactersOf(windowTokens, SUMMARY_PIECE_PERCENT));
  return { messages: [], summary: await reportedSummary(provider, request, { pieces, maxCharacters }) };
}

type SummaryTask = { pieces: string[]; maxCharacters: number };

/** Shows the summary as a step. A failed one leaves the newest part of the chat, which says most about the question. */
async function reportedSummary(provider: Provider, request: TurnRequest, task: SummaryTask): Promise<string> {
  const { emit, signal } = request;
  const callId = KRAKEN_SUMMARY_STEP;
  emit({ type: 'tool.start', callId, name: KRAKEN_SUMMARY_STEP, label: KRAKEN_TEXT.summaryStep });

  try {
    const summary = await summarize(provider, request, task);
    emit({ type: 'tool.end', callId, ok: true, summary: KRAKEN_TEXT.summaryDone });
    return summary;
  } catch (error) {
    if (signal.aborted) throw error;

    emit({ type: 'tool.end', callId, ok: false, summary: KRAKEN_TEXT.summaryFailed });
    emit({ type: 'notice', message: KRAKEN_TEXT.summaryFallback });
    return task.pieces.join('').slice(-task.maxCharacters);
  }
}

async function summarize(
  provider: Provider,
  { model, limits, signal, emit }: TurnRequest,
  { pieces, maxCharacters }: SummaryTask,
): Promise<string> {
  if (!provider.complete) throw new Error(`${provider.label} cannot summarize a chat`);

  const maxTokens = Math.floor(maxCharacters / LOCAL_MODEL_CONTEXT_CHARS_PER_TOKEN / pieces.length);
  const summaries: string[] = [];

  for (const piece of pieces) {
    const summary = await provider.complete({
      model,
      limits,
      signal,
      systemPrompt: chatSummaryPrompt(maxTokens),
      question: piece,
      notice: (message) => emit({ type: 'notice', message, code: 'provider.retry' }),
    });
    if (summary.trim() === '') throw new Error('the summary is empty');

    summaries.push(summary.trim());
  }

  // The size in the prompt is a request; this is the limit.
  return summaries.join('\n\n').slice(0, maxCharacters);
}

function splitText(text: string, size: number): string[] {
  const count = Math.ceil(text.length / size);
  return Array.from({ length: count }, (_, index) => text.slice(index * size, (index + 1) * size));
}
