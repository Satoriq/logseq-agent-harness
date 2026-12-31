import type { ContentReview } from '../../approvals/content-review/index.ts';
import { traceErrorCode } from '../../observability/turn-traces/index.ts';
import type { NoteContext, NoteRef, NoteSources } from '../../rag/note-sources.ts';
import type { RunningTurn } from './types.ts';

const RETRIEVAL_STEP = 'retrieval';

export type FoundNotesDependencies = {
  notes?: Pick<NoteSources, 'render'> | undefined;
  review?: ContentReview | undefined;
  /** The user's switch for the saved chats, for a turn that has one. */
  isPastChatReader?: boolean | undefined;
};

/**
 * The notes the panel's index found for a message (ids only). The Orchestrator keeps no index:
 * it re-reads each block through this model's privacy view, then runs the banned-words review.
 */
export async function loadFoundNotes(
  { notes, review, isPastChatReader }: FoundNotesDependencies,
  turn: RunningTurn,
  refs: readonly NoteRef[] | undefined,
): Promise<NoteContext | undefined> {
  if (!refs || refs.length === 0 || !notes) return undefined;

  const context = await renderNotes({ notes, isPastChatReader }, turn, refs);
  if (!context || context.text === '' || !review) return context;

  const reviewed = await review.reviewText(context.text, {
    chatId: turn.chatId,
    turnId: turn.turnId,
    recipient: turn.provider.id,
    what: 'notes found for your question',
    sourceUuids: context.sentUuidsBySource,
  });
  // Abort has already stopped the turn; no retrieved note goes anywhere.
  if (reviewed.aborted) return undefined;

  // A partial redaction can invalidate source labels. Never bind numbers to a shifted list.
  return { ...context, text: reviewed.text, sources: reviewed.denied ? [] : context.sources };
}

async function renderNotes(
  { notes, isPastChatReader }: { notes: Pick<NoteSources, 'render'>; isPastChatReader: boolean | undefined },
  { chatId, trace, provider, active }: RunningTurn,
  refs: readonly NoteRef[],
): Promise<NoteContext | undefined> {
  const { signal } = active.controller;
  trace.start({ id: RETRIEVAL_STEP, kind: 'retrieval', operation: 'render_selected' });

  try {
    const context = await notes.render(refs, {
      ...{ locality: provider.locality, chatId, readsChats: isPastChatReader },
      signal,
      searchScope: active.readLimits?.searchScope,
      project: active.readLimits?.project,
      searchLimits: active.readLimits?.searchLimits,
    });
    trace.end(RETRIEVAL_STEP, { counts: { sources: context.sources.length } });
    return context;
  } catch (error) {
    // Found notes are an enhancement: a failed read must never reject the user's turn.
    trace.end(
      RETRIEVAL_STEP,
      signal.aborted ? { status: 'cancelled', error: 'cancelled' } : { status: 'error', error: traceErrorCode(error) },
    );
    return undefined;
  }
}
