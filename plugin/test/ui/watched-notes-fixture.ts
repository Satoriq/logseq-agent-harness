import type { SummaryState } from '../../../core/src/contracts/journal-summaries.ts';
import type { PinnedAnswer } from '../../../core/src/contracts/pinned-answers.ts';
import type { JournalSummariesPort } from '../../src/chat/journal-summaries-dialog/index.ts';
import type { PinnedAnswersPort } from '../../src/chat/pinned-answers-dialog/index.ts';

const id = (value: number) => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const checkedAt = new Date(2026, 11, 20, 12).getTime();
const common = { chatId: 'chat-1', pinnedAt: checkedAt, checkedAt, isDaily: true, model: 'Opus', isChecking: false };

function examplePins(): PinnedAnswer[] {
  return [
    {
      ...common,
      ...{ id: id(701), question: 'Which tiles did we choose?' },
      sentences: [{ text: 'The white ones.', sources: [id(711)], flags: [] }],
    },
    {
      ...common,
      ...{ id: id(702), question: 'What does the kitchen cost?' },
      sentences: [
        {
          text: 'The tiles cost 400.',
          sources: [id(712)],
          flags: [{ kind: 'contradicts', note: id(713), why: 'The new quote says 420.' }],
        },
        { text: 'The paint costs 90.', sources: [id(714)], flags: [{ kind: 'changed', note: id(714) }] },
        { text: 'Work is not included.', sources: [], flags: [] },
      ],
    },
  ];
}

/** Without a scenario nothing is pinned yet. */
export function fakePins(
  scenario: string | null,
): PinnedAnswersPort & { add: (chatId: string, messageId: string) => Promise<PinnedAnswer[]> } {
  let pins = scenario === null ? [] : examplePins();
  return {
    list: async () => pins,
    add: async (chatId, messageId) => {
      if (scenario === 'refuses') throw new Error('There is nothing to watch in this reply.');

      pins = [...pins, { ...common, id: messageId, chatId, question: 'New', sentences: [] }];
      return pins;
    },
    act: async (pinId, action) => {
      const changed = (pin: PinnedAnswer): PinnedAnswer =>
        action === 'accept'
          ? { ...pin, sentences: pin.sentences.map((sentence) => ({ ...sentence, flags: [] })) }
          : { ...pin, isDaily: action === 'daily' };
      pins = pins.flatMap((pin) => (pin.id !== pinId ? [pin] : action === 'remove' ? [] : [changed(pin)]));
      return pins;
    },
  };
}

export function fakeSummaries(): JournalSummariesPort {
  let state: SummaryState = { weeks: 0, months: 0, page: null, run: null, daily: null };

  const change = (part: Partial<SummaryState>): SummaryState => {
    state = { ...state, ...part };
    return state;
  };

  return {
    state: async () => state,
    estimate: async () => ({ weeks: 12, months: 3, tokens: 48_000 }),
    start: async () => change({ page: id(720), run: { done: 2, total: 15, model: 'Opus' } }),
    stop: async () => change({ weeks: 2, run: null, daily: null }),
    remove: async () => change({ weeks: 0, months: 0 }),
    setDaily: async (daily) => change({ daily }),
  };
}
