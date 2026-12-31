import { firstOf, unless } from '../../harness/checks/check-tools.ts';
import type { HarnessLab } from '../../harness/harness-lab.ts';
import type { HarnessCheck, HarnessGroup } from '../../harness/harness-types.ts';
import { filesForOthers } from '../../harness/lab-files.ts';
import { HARBOUR } from '../hiding-ways-constants.ts';
import { COMMON_WORD, OPEN_TEXT } from '../privacy-constants.ts';
import { OWN_FILES, SAY, SITUATION_GROUP, SPOKEN, SPOT } from '../situation-constants.ts';
import { localAnswer, readAs } from '../situations.ts';

/** What stays on the disk: as little as possible, for nobody else, and nothing after it was deleted. */

const CHATS_FOLDER = 'chats';
const names = (files: readonly string[]): string => `it is in ${files.join(', ')}`;

async function keepsInOnePlace(lab: HarnessLab): Promise<string | null> {
  await localAnswer(lab);
  const files = (await Promise.all([SPOKEN.word, SPOT.hidden].map((word) => lab.filesWith(word)))).flat();
  const others = files.filter((file) => !file.startsWith(CHATS_FOLDER));
  return firstOf(unless(files.length > 0, 'the chat is not kept at all'), unless(others.length === 0, names(others)));
}

async function writesNoHiddenWords(lab: HarnessLab): Promise<string | null> {
  await readAs(lab, 'claude', ['search_blocks', { query: COMMON_WORD, limit: 50 }]);
  await readAs(lab, 'claude', ['get_page', { title: SPOT.hiddenPage }]);
  await readAs(lab, 'app', ['get_page', { title: HARBOUR, backlinks: true }]);
  // The names of the pages alone tell nothing: the model has said them itself.
  const [hidden, open] = [
    await lab.filesWith(`${SPOT.hidden} ${COMMON_WORD}`),
    await lab.filesWith(`${SPOT.open} ${COMMON_WORD}`),
  ];
  return firstOf(unless(hidden.length === 0, names(hidden)), unless(open.length > 0, 'the files say nothing at all'));
}

async function opensNoFiles(lab: HarnessLab): Promise<string | null> {
  await localAnswer(lab);
  const files = (await filesForOthers(lab.place.orchestrator.folder)).filter((file) => !OWN_FILES.includes(file));
  return unless(files.length === 0, `others can read ${files.join(', ')}`);
}

/** Both the Orchestrator and Claude Code keep a copy of a chat. */
const forgetsChat = (engine: 'cloud' | 'local') => async (lab: HarnessLab) => {
  const chat = await lab.chat(engine);
  await (await chat.say(SPOKEN.question)).end(SPOKEN.answer);
  const before = await lab.filesWith(SPOKEN.word);
  await lab.client.deleteChat(chat.id);
  const after = await lab.filesWith(SPOKEN.word);
  return firstOf(unless(before.length > 0, 'the chat was not kept at all'), unless(after.length === 0, names(after)));
};

/** The user forgets a note for good, and picks every copy that the panel shows. */
async function forgetsNote(lab: HarnessLab): Promise<string | null> {
  const chat = await lab.chat();
  await (await chat.say(SAY.other)).end(`You wrote: ${OPEN_TEXT.walk}`);
  const { projects } = lab.client;
  const { copies } = await projects.forgetPreview(lab.id('walk'));
  await projects.forget(
    lab.id('walk'),
    copies.map(({ id }) => id),
  );
  const files = await lab.filesWith(OPEN_TEXT.walk);
  const isInGraph = [...(await lab.state()).blocks.values()].some(({ text }) => text === OPEN_TEXT.walk);
  return firstOf(
    unless(copies.length > 0, 'the panel does not show the chat with a copy'),
    unless(!isInGraph, 'the note is still there'),
    unless(files.length === 0, names(files)),
  );
}

const CHECKS: readonly HarnessCheck[] = [
  {
    id: 'words-in-chat-only',
    says: 'What a local model has read and said is in the file of that chat, and in no other',
    run: keepsInOnePlace,
  },
  {
    id: 'no-hidden-words-on-disk',
    says: 'Private words that were kept from Claude are in none of the files',
    run: writesNoHiddenWords,
  },
  { id: 'files-for-you-only', says: 'Other users of this Mac cannot read the files', run: opensNoFiles },
  { id: 'chat-deleted', says: 'Nothing of a chat with Claude is left after it was deleted', run: forgetsChat('cloud') },
  {
    id: 'local-chat-deleted',
    says: 'Nothing of a chat with a local model is left after it was deleted',
    run: forgetsChat('local'),
  },
  { id: 'note-forgotten', says: 'Nothing of a note is left after the user has forgotten it', run: forgetsNote },
];

export const TRACE_CHECKS: HarnessGroup = { name: SITUATION_GROUP.traces, checks: CHECKS };
