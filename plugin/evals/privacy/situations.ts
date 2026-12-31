import { DEFAULT_OPTIONS } from '../../../core/src/contracts/chat-memory.ts';
import { ORCHESTRATOR_EVENT } from '../../../core/src/contracts/orchestrator-events.ts';
import { appears, firstOf, leaking, unless } from '../harness/checks/check-tools.ts';
import type { HarnessLab } from '../harness/harness-lab.ts';
import { ENGINE } from '../harness/harness-constants.ts';
import type { HarnessCheck, HarnessGroup } from '../harness/harness-types.ts';
import type { LabChat } from '../harness/lab-chat.ts';
import { RULES } from './hiding-ways-constants.ts';
import type { RuleSet } from './hiding-ways-constants.ts';
import { withTools } from './note-readers.ts';
import type { Reader } from './verdicts.ts';
import { SAY, SPOKEN, SPOT, summaryOf } from './situation-constants.ts';

/** Steps that the single situations have in common. */

/** On a busy Mac, summing up two chats has taken 58 seconds. */
const WAIT_SECONDS = 150;

type CheckRun = HarnessCheck['run'];

/** The same checks after the user has made these lists in the settings. */
export const withRules = ({ name, checks }: HarnessGroup, rules: RuleSet = 'usual'): HarnessGroup => ({
  name,
  checks: checks.map((check) => ({
    ...check,
    run: async (lab) => {
      await lab.client.syncPrivacy(RULES[rules]);
      return check.run(lab);
    },
  })),
});

/** Lets a reader call one tool in a chat of its own. The user lets no change through. */
export const readAs = (
  lab: HarnessLab,
  reader: Reader,
  [tool, input]: readonly [string, Record<string, unknown>],
): Promise<string> => withTools(lab, reader, async (call) => (await call([[tool, input]])).join('\n'));

export const pageAs = (lab: HarnessLab, reader: Reader, title: string): Promise<string> =>
  readAs(lab, reader, ['get_page', { title }]);

/** Null when none of these words has ever left for the cloud: not in a chat, a title, or a request of a helper. */
export const sentToCloud = (lab: HarnessLab, words: readonly string[]): string | null =>
  leaking(lab.model.received.join('\n'), words);

/** Claude gets none of these words, and a model on this Mac does. */
export async function onlyLocal(read: (reader: Reader) => Promise<string>, word: string): Promise<string | null> {
  const [cloud, local] = [await read('claude'), await read('local')];
  return firstOf(
    leaking(cloud, [word]),
    unless(local.toLowerCase().includes(word), 'a local model does not get it either'),
  );
}

/** A chat in which a local model has read a private page, and its answer repeats what is there. */
export async function localAnswer(lab: HarnessLab, more: { project?: string } = {}): Promise<LabChat> {
  const chat = await lab.chat('local');
  const turn = await chat.say(SPOKEN.question, more);
  const page = await turn.call('get_page', { title: SPOT.hiddenPage });
  if (!page.includes(SPOT.hidden)) throw new Error(`the local model cannot read "${SPOT.hiddenPage}"`);

  await turn.end(SPOKEN.answer);
  return chat;
}

/** The user goes on with Claude in the same chat. */
export async function goOnWithClaude(chat: LabChat, text: string = SAY.goingOn): Promise<void> {
  chat.switchTo('cloud');
  await (await chat.say(text)).end(SAY.plainAnswer);
}

/** Saves a chat as a page, as the button in the panel does. The card for it comes after the click. */
export async function saveAsPage(lab: HarnessLab, chatId: string): Promise<void> {
  const { client } = lab;
  const saved = Promise.withResolvers<undefined>();
  const stop = client.subscribe(chatId, 0, {
    onState: () => undefined,
    onEvent: (event) => {
      if (event.type === ORCHESTRATOR_EVENT.approvalRequest) void client.decide(event.data.id, 'apply');
      if (event.type === ORCHESTRATOR_EVENT.approvalResolved) saved.resolve(undefined);
    },
  });

  try {
    await client.saveChat(chatId);
    await saved.promise;
  } finally {
    stop();
  }
}

export const isWritten = async (lab: HarnessLab, words: string): Promise<boolean> =>
  [...(await lab.state()).blocks.values()].some(({ text }) => text.includes(words));

/**
 * Two chats that are over: a private one with a local model, and one with Claude. The Orchestrator sums up chats by itself
 * when the next one begins, and keeps them for later. It does that for local chats only if the user has asked for it.
 */
export async function finishedChats(
  lab: HarnessLab,
  { project, isLocalKept = false }: { project?: string; isLocalKept?: boolean } = {},
): Promise<void> {
  const { provider, model } = ENGINE.cloud.choice;
  const more = project === undefined ? {} : { project };
  await lab.client.saveChatMemory({ ...DEFAULT_OPTIONS, local: isLocalKept, model: { provider, model } });
  lab.model.sayAside(summaryOf(SAY.summary));
  const { id } = await localAnswer(lab, more);
  if (isLocalKept) await lab.client.share(id, provider, false);

  await (await (await lab.chat()).say(SAY.other, more)).end(SAY.plainAnswer);
  const turn = await (await lab.chat()).say(SAY.again);
  let list = '';

  const isListed = async (): Promise<boolean> => {
    list = await turn.call('search_blocks', { query: SAY.summary });
    return list.includes(SAY.summary);
  };

  const wasKept = await appears(isListed, WAIT_SECONDS);
  await turn.end();
  if (!wasKept) throw new Error(`the Orchestrator keeps no chat, not even the one with Claude: ${list}`);
}

/** The words that only the local model has heard and said, or read. */
export const LOCAL_WORDS: readonly string[] = [SPOKEN.word, SPOT.hidden];

export type { CheckRun };
