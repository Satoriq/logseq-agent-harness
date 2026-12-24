/** A saved answer whose sentences are watched: does the evidence still say this? */

export const PIN_LIMIT = { pins: 200, sentences: 120, sentenceChars: 1_000, questionChars: 2_000 } as const;

/** `changed` and `gone` are about a source. A model found the other two in a note that is new or has changed. */
export const PIN_FLAGS = ['changed', 'gone', 'contradicts', 'updates'] as const;
export type PinFlagKind = (typeof PIN_FLAGS)[number];
export type PinFlag = { kind: PinFlagKind; note: string; why?: string };

export type PinnedSentence = { text: string; sources: string[]; flags: PinFlag[] };

export type PinnedAnswer = {
  id: string;
  chatId: string;
  question: string;
  sentences: PinnedSentence[];
  pinnedAt: number;
  /** When new notes were last compared with it. */
  checkedAt: number | null;
  /** Compares it with new notes once a day, by itself. */
  isDaily: boolean;
  /** The model that wrote it, which also checks it. */
  model: string;
  isChecking: boolean;
  /** Why the last check was not complete. */
  problem?: string;
};

export type PinAction = 'check' | 'accept' | 'daily' | 'stop-daily' | 'remove';
export const PIN_ACTIONS: readonly PinAction[] = ['check', 'accept', 'daily', 'stop-daily', 'remove'];

export function isFlagged({ sentences }: Pick<PinnedAnswer, 'sentences'>): boolean {
  return sentences.some(({ flags }) => flags.length > 0);
}
