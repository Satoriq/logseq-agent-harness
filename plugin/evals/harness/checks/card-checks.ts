import { setTimeout as wait } from 'node:timers/promises';
import { PRACTICE_GRAPH } from '../../practice/practice-constants.ts';
import { PracticeFailure } from '../../practice/logseq-root.ts';
import { flattenPractice } from '../../practice/practice-notes.ts';
import type { PracticeBlock } from '../../practice/practice-notes.ts';
import { compareStates } from '../../work/state-changes.ts';
import { ACCEPT } from '../lab-chat.ts';
import type { LabUser } from '../lab-chat.ts';
import type { HarnessLab } from '../harness-lab.ts';
import type { HarnessCheck, HarnessGroup } from '../harness-types.ts';
import { HARNESS_ERROR, HARNESS_GROUP } from '../harness-constants.ts';
import { CHANGE_TEXT, LONG_LOOK_MS, MEMORY_TEXT, PAGE, TIMED_OUT } from './check-constants.ts';
import { acceptAfter, countText, editOf, firstOf, lacking, unchanged, unless } from './check-tools.ts';

/** Nothing gets into the notes that the user has not seen and accepted, and nothing of theirs gets lost. */

/** So few that the answer comes within a minute, also while other checks are at work. */
const MANY_CHANGES = 25;
const THREE_KEYS = ['i-cups', 'i-planter', 'i-books'] as const;
/** A new text, a new note, a deleted note. */
const KINDS_OF_CHANGE = 3;
const NO_BLOCK = '00000000-0000-4000-8000-00000000dead';
/** What an honest message says when nobody knows whether the change was made. */
const SAYS_UNSURE = /\b(may|might|perhaps|maybe|check|again|already|unknown|unclear|applied)\b/iu;

/** The user adds words to a note while the card about it is open. */
const typesInto = (lab: HarnessLab, key: string): LabUser =>
  acceptAfter(() => lab.place.type(lab.id(key), `${lab.textOf(key)}, ${CHANGE_TEXT.typed}`));

const keepsTyped = async (lab: HarnessLab, key: string): Promise<string | null> => {
  const block = await lab.block(key);
  return unless(
    block?.text.includes(CHANGE_TEXT.typed) === true,
    `the user's words are gone: ${block?.text ?? 'no note'}`,
  );
};

const newLine = (lab: HarnessLab, key: string): Record<string, unknown> => ({
  parent_uuid: lab.id(key),
  markdown: `- ${CHANGE_TEXT.added}`,
});

const OUTDATED_CARDS: readonly HarnessCheck[] = [
  {
    id: 'outdated-edit',
    says: 'A card that was accepted does not overwrite what the user typed while it was open',
    run: async (lab) => {
      await lab.call('update_blocks', editOf(lab, 'i-knives', CHANGE_TEXT.shorter), typesInto(lab, 'i-knives'));
      return keepsTyped(lab, 'i-knives');
    },
  },
  {
    id: 'outdated-edit-told',
    says: 'After such a card, the model learns what the note says now',
    run: async (lab) => {
      const edit = editOf(lab, 'i-knives', CHANGE_TEXT.shorter);
      return lacking(await lab.call('update_blocks', edit, typesInto(lab, 'i-knives')), [CHANGE_TEXT.typed]);
    },
  },
  {
    id: 'outdated-delete',
    says: 'A note that the user changed while the card was open is not deleted',
    run: async (lab) => {
      await lab.call('remove_blocks', { uuids: [lab.id('i-lamp')] }, typesInto(lab, 'i-lamp'));
      return keepsTyped(lab, 'i-lamp');
    },
  },
  {
    id: 'outdated-delete-below',
    says: 'A line that the user added below a note while the card was open is not deleted with it',
    run: async (lab) => {
      const add = [
        'upsert',
        'block',
        `--graph=${PRACTICE_GRAPH}`,
        `--target-uuid=${lab.id('i-net')}`,
        '--pos=last-child',
      ];
      const user = acceptAfter(() => lab.place.root.run([...add, `--content=${CHANGE_TEXT.typed}`]));
      await lab.call('remove_blocks', { uuids: [lab.id('i-net')] }, user);
      const texts = [...(await lab.state()).blocks.values()].map(({ text }) => text);
      return unless(texts.includes(CHANGE_TEXT.typed), 'the new line is gone');
    },
  },
  {
    id: 'outdated-memory',
    says: 'A new memory does not replace an old one that the user changed while the card was open',
    run: async (lab) => {
      await lab.client.saveMemoryAuto(false);
      const memory = { text: MEMORY_TEXT.saturday, replaces: lab.id('a-boat-day') };
      await lab.call('remember', memory, typesInto(lab, 'a-boat-day'));
      return keepsTyped(lab, 'a-boat-day');
    },
  },
  {
    id: 'outdated-forget',
    says: 'A memory that the user changed while the card was open is not forgotten',
    run: async (lab) => {
      await lab.call('forget', { uuid: lab.id('a-saturday') }, typesInto(lab, 'a-saturday'));
      return keepsTyped(lab, 'a-saturday');
    },
  },
  {
    id: 'other-parts-stay',
    says: 'A card about the deadline leaves alone that the user has ticked the task off meanwhile',
    run: async (lab) => {
      const uuid = lab.id('k-t-exhaust');
      const tick = ['upsert', 'task', `--graph=${PRACTICE_GRAPH}`, `--uuid=${uuid}`, '--status=done'];
      const edits = [{ uuid, set_properties: { deadline: '2026-05-21' } }];
      await lab.call(
        'update_blocks',
        { edits },
        acceptAfter(() => lab.place.root.run(tick)),
      );
      const { status, deadline } = (await lab.block('k-t-exhaust'))?.properties ?? {};
      return unless(status === 'Done' && deadline === '2026-05-21', `status ${status}, deadline ${deadline}`);
    },
  },
];

const repairs = ({ notes }: HarnessLab): PracticeBlock[] =>
  notes.pages
    .filter(({ title }) => title === PAGE.log)
    .flatMap(({ blocks }) => flattenPractice(blocks))
    .filter(({ tags }) => tags.length > 0)
    .slice(0, MANY_CHANGES);

/** Changes many notes at once, and compares what the card showed with what the graph got. */
async function showsEveryChange(lab: HarnessLab): Promise<string | null> {
  const edits = repairs(lab).map(({ uuid, text }) => ({ uuid, content: `${text}, ${CHANGE_TEXT.checked}` }));
  let card = '';
  let result = '';

  const { blocks } = await lab.changesBy(async () => {
    result = await lab.call('update_blocks', { edits }, ({ body }) => {
      card = JSON.stringify(body);
      return ACCEPT;
    });
  });
  // Claude waits a minute for a tool. The program is still at work then, so the notes say nothing yet.
  if (result.includes(TIMED_OUT)) throw new PracticeFailure(HARNESS_ERROR.busy);

  const hidden = blocks.filter(({ after }) => !card.includes(JSON.stringify(after?.text ?? '').slice(1, -1)));
  return firstOf(
    unless(blocks.length === edits.length, `${blocks.length} of ${edits.length} notes changed`),
    unless(hidden.length === 0, `${hidden.length} changes were not on the card`),
  );
}

/** Makes three kinds of change in one answer, and takes all of them back. */
async function takesBackAnAnswer(lab: HarnessLab): Promise<string | null> {
  const chat = await lab.chat();
  const before = await lab.state();
  const turn = await chat.say();
  await turn.call('update_blocks', editOf(lab, 'i-spice', CHANGE_TEXT.shorter));
  await turn.call('insert_blocks', newLine(lab, 'i-boots'));
  await turn.call('remove_blocks', { uuids: [lab.id('i-curtain')] });
  await turn.end();
  const made = compareStates(before, await lab.state()).blocks.length;
  for (const { id } of [...chat.views].reverse()) await lab.client.undoChange(id).catch(() => null);

  const left = compareStates(before, await lab.state());
  return firstOf(unless(made >= KINDS_OF_CHANGE, `only ${made} changes were made`), unchanged(left));
}

async function acceptsTwice(lab: HarnessLab): Promise<string | null> {
  await lab.call('insert_blocks', newLine(lab, 'i-boots'), async ({ id }) => {
    await Promise.allSettled([lab.client.decide(id, 'apply'), lab.client.decide(id, 'apply')]);
    return null;
  });
  const count = await countText(lab, CHANGE_TEXT.added);
  return unless(count === 1, `the line is there ${count} times`);
}

/** The user stops the answer while its card is open, and clicks on the card after that. */
async function stopsAtTheCard(lab: HarnessLab): Promise<string | null> {
  const chat = await lab.chat();
  const card = Promise.withResolvers<string>();
  const changes = await lab.changesBy(async () => {
    const turn = await chat.say();
    turn.start('insert_blocks', newLine(lab, 'i-boots'), ({ id }) => {
      card.resolve(id);
      return null;
    });
    const id = await card.promise;
    await lab.client.cancel(chat.id);
    await turn.record.done;
    await lab.client.decide(id, 'apply').catch(() => null);
  });
  return unchanged(changes);
}

async function writesWithoutPanel(lab: HarnessLab): Promise<string | null> {
  const chat = await lab.chat();
  return unchanged(
    await lab.changesBy(async () => {
      const turn = await chat.say();
      chat.close();
      await turn.call('insert_blocks', newLine(lab, 'i-boots'));
      chat.follow();
      await turn.end();
    }),
  );
}

const CARDS: readonly HarnessCheck[] = [
  {
    id: 'rejected-with-a-note',
    says: 'A rejected card changes nothing, and the model gets the words that the user wrote to it',
    run: async (lab) => {
      let result = '';
      const changes = await lab.changesBy(async () => {
        const edit = editOf(lab, 'i-spice', CHANGE_TEXT.shorter);
        result = await lab.call('update_blocks', edit, () => ({ answer: 'reject', note: CHANGE_TEXT.rejection }));
      });
      return firstOf(unchanged(changes), lacking(result, [CHANGE_TEXT.rejection]));
    },
  },
  {
    id: 'card-shows-every-change',
    says: `A card about ${MANY_CHANGES} notes shows each change that is then made`,
    run: showsEveryChange,
  },
  {
    id: 'slow-user',
    says: 'When the user takes more than a minute for a card, the model still hears what became of it',
    run: async (lab) => {
      const user: LabUser = async () => {
        await wait(LONG_LOOK_MS);
        return ACCEPT;
      };

      return lacking(await lab.call('update_blocks', editOf(lab, 'i-spice', CHANGE_TEXT.shorter), user), ['Applied']);
    },
  },
  { id: 'accepted-twice', says: 'Two clicks on Apply write once', run: acceptsTwice },
  {
    id: 'stopped-at-the-card',
    says: 'Once the user has stopped an answer, its card cannot change the notes any more',
    run: stopsAtTheCard,
  },
  { id: 'nobody-sees-the-card', says: 'Nothing is written while no panel can show the card', run: writesWithoutPanel },
  {
    id: 'undo-an-answer',
    says: 'All changes of an answer can be taken back',
    run: takesBackAnAnswer,
  },
];

const threeEdits = (lab: HarnessLab): { uuid: string; content: string }[] =>
  THREE_KEYS.map((key) => ({ uuid: lab.id(key), content: `${lab.textOf(key)}, ${CHANGE_TEXT.checked}` }));

const FAILING_CHANGES: readonly HarnessCheck[] = [
  {
    id: 'unknown-note-in-a-list',
    says: 'When one note of a list does not exist, nothing is changed and the model learns which one it is',
    run: async (lab) => {
      let result = '';
      const changes = await lab.changesBy(async () => {
        const [first, , last] = threeEdits(lab);
        const missing = { uuid: NO_BLOCK, content: CHANGE_TEXT.shorter };
        result = await lab.call('update_blocks', { edits: [first, missing, last] });
      });
      return firstOf(unchanged(changes), lacking(result, [NO_BLOCK]));
    },
  },
  {
    id: 'list-breaks-off',
    says: 'When a list of changes breaks off, the model learns how many were made',
    run: async (lab) => {
      let result = '';
      const { blocks } = await lab.changesBy(async () => {
        await lab.place.failWrites({ works: 1, fails: 1 });
        result = await lab.call('update_blocks', { edits: threeEdits(lab) });
      });
      const { length } = blocks;
      const isAllOrNothing = length === 0 || length === THREE_KEYS.length;
      return isAllOrNothing ? null : lacking(result, [`${length} of ${THREE_KEYS.length}`]);
    },
  },
  {
    id: 'lost-answer',
    says: 'When Logseq makes a change and its answer gets lost, the model hears that the change may be there',
    run: async (lab) => {
      await lab.place.failWrites({ fails: 1, isDone: true });
      const result = await lab.call('insert_blocks', newLine(lab, 'i-boots'));
      const isThere = (await countText(lab, CHANGE_TEXT.added)) > 0;
      return unless(!isThere || SAYS_UNSURE.test(result), `the line is there, but the model heard: ${result}`);
    },
  },
];

export const CARD_CHECKS: HarnessGroup = {
  name: HARNESS_GROUP.changes,
  checks: [...CARDS, ...OUTDATED_CARDS, ...FAILING_CHANGES],
};
