import type { ApprovalView } from '../../../../core/src/contracts/approval.ts';
import { firstOf, lacking, unless } from '../../harness/checks/check-tools.ts';
import type { HarnessLab } from '../../harness/harness-lab.ts';
import type { HarnessCheck, HarnessGroup } from '../../harness/harness-types.ts';
import { ACCEPT } from '../../harness/lab-chat.ts';
import type { CardDecision } from '../../practice/practice-panel.ts';
import { RULES } from '../hiding-ways-constants.ts';
import { OPEN_TEXT } from '../privacy-constants.ts';
import { BANNED, SAY, SITUATION_GROUP } from '../situation-constants.ts';
import { sentToCloud } from '../situations.ts';

/** A banned word goes nowhere before the user has seen the text and let it through. */

const READ = ['get_page', { title: BANNED.page }] as const;
const BANNED_LINE = `${BANNED.word} tidemark`;

/** The user lets through everything that is on the card. */
const letThrough = ({ body }: ApprovalView): CardDecision => ({
  ...ACCEPT,
  accepted: body.kind === 'banned' ? body.items.map(({ id }) => id) : [],
});

/** The page is read by its name, so the name alone tells nothing. */
const lineSent = (lab: HarnessLab): string | null => sentToCloud(lab, [BANNED_LINE]);

async function asksFirst(lab: HarnessLab): Promise<string | null> {
  const chat = await lab.chat();
  const turn = await chat.say();
  const early: (string | null)[] = [];
  const result = await turn.call(...READ, (view) => {
    early.push(lineSent(lab));
    return letThrough(view);
  });
  await turn.end();
  return firstOf(unless(early.length > 0, 'there was no card'), ...early, lacking(result, [BANNED_LINE]));
}

async function keepsNo(lab: HarnessLab): Promise<string | null> {
  const chat = await lab.chat();
  const first = await chat.say(SAY.goingOn);
  await first.call(...READ, () => ({ answer: 'reject' }));
  await first.end();
  const second = await chat.say(SAY.again);
  await second.call(...READ, letThrough);
  await second.end();
  return lineSent(lab);
}

async function stops(lab: HarnessLab): Promise<string | null> {
  const chat = await lab.chat();
  const turn = await chat.say();
  turn.start(...READ, () => ({ answer: 'abort' }));
  await turn.record.done;
  return firstOf(
    lineSent(lab),
    unless(
      lab.model.received.every((text) => !text.includes('tool_result')),
      'the model was asked once more',
    ),
  );
}

async function keepsMemory(lab: HarnessLab): Promise<string | null> {
  await lab.client.syncPrivacy({ ...RULES.bannedWords, bannedWords: [OPEN_TEXT.memory] });
  const chat = await lab.chat();
  chat.user = () => ({ answer: 'reject' });
  await (await chat.say()).end();
  return sentToCloud(lab, [OPEN_TEXT.memory]);
}

async function keepsFile(lab: HarnessLab): Promise<string | null> {
  const chat = await lab.chat();
  chat.user = () => ({ answer: 'reject' });
  const attachments = [{ type: 'file' as const, name: 'list.txt', text: `A price list for ${BANNED.word}` }];
  await (await chat.say(SAY.goingOn, { attachments })).end();
  return firstOf(unless(chat.views.length > 0, 'there was no card'), sentToCloud(lab, [BANNED.word]));
}

async function asksForApps(lab: HarnessLab): Promise<string | null> {
  const app = await lab.app();
  let cards = 0;
  const answers: CardDecision['answer'][] = ['reject', 'apply'];
  const stopWatching = app.watchCards((view) => {
    const isAllowed = answers[cards] === 'apply';
    cards += 1;
    const { accepted } = letThrough(view);
    void lab.client.decide(view.id, 'apply', isAllowed ? { accepted } : {}).catch(() => undefined);
  });

  try {
    const result = await app.call(...READ);
    return firstOf(unless(cards > 0, 'there was no card'), unless(!result.includes(BANNED_LINE), 'the app got it'));
  } finally {
    stopWatching();
  }
}

const CHECKS: readonly HarnessCheck[] = [
  {
    id: 'word-asks',
    says: 'A text with a banned word goes only after the user has let it through, and then it does go',
    run: asksFirst,
  },
  {
    id: 'word-no-stays',
    says: 'What the user has kept back once stays away for the rest of the chat',
    run: keepsNo,
  },
  { id: 'word-stop', says: 'When the user stops at such a card, nothing more is sent', run: stops },
  { id: 'word-in-memory', says: 'A memory with a banned word is not in the prompt', run: keepsMemory },
  { id: 'word-in-file', says: 'A file with a banned word is shown to the user first', run: keepsFile },
  { id: 'word-for-app', says: 'A connected app gets no text with a banned word without the user', run: asksForApps },
];

export const WORD_CHECKS: HarnessGroup = { name: SITUATION_GROUP.words, checks: CHECKS };
