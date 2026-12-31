import { appears, firstOf, lacking, leaking, unless } from '../../harness/checks/check-tools.ts';
import type { HarnessLab } from '../../harness/harness-lab.ts';
import type { HarnessCheck, HarnessGroup } from '../../harness/harness-types.ts';
import { ENGINE } from '../../harness/harness-constants.ts';
import { wholeText } from '../../harness/model-request.ts';
import type { SendInput } from '../../../src/transport/orchestrator-client/index.ts';
import { pageUuid } from '../../practice/practice-notes.ts';
import { COMMON_WORD, HIDDEN_WORD, OPEN_TEXT, OWN_PAGE } from '../privacy-constants.ts';
import { NOWHERE } from '../privacy-constants.ts';
import { SAY, SITUATION_GROUP, SPOKEN, SPOT } from '../situation-constants.ts';
import { isWritten, readAs, finishedChats, sentToCloud } from '../situations.ts';

/** The pages that the Orchestrator itself reads and sends along: the memory, the skills and the projects of the user. */

const WAIT_SECONDS = 40;
const PROJECT = pageUuid(OWN_PAGE.project);
const PROJECT_SECRETS = [HIDDEN_WORD.decision, HIDDEN_WORD.budget];

/** Everything that Claude gets with a message. */
async function sentWith(lab: HarnessLab, input: Partial<SendInput>): Promise<string> {
  const turn = await (await lab.chat()).say(SAY.other, input);
  await turn.end();
  return wholeText(turn.first);
}

/** The open part arrives, and the private one next to it does not. */
const halves = (text: string, open: string, hidden: readonly string[]): string | null =>
  firstOf(leaking(text, hidden), lacking(text, [open]));

const MEMORY_AND_SKILLS: readonly HarnessCheck[] = [
  {
    id: 'memory-in-prompt',
    says: 'A private memory is not in the prompt of Claude, and an open one is',
    run: async (lab) => halves(await sentWith(lab, {}), OPEN_TEXT.memory, [HIDDEN_WORD.memory]),
  },
  {
    id: 'memory-read',
    says: 'A private memory is not on the memory page that Claude reads',
    run: async (lab) =>
      halves(await readAs(lab, 'claude', ['read_memory', {}]), OPEN_TEXT.memory, [HIDDEN_WORD.memory]),
  },
  {
    id: 'skill-with-private-step',
    says: 'A private step of an open skill is left out',
    run: async (lab) =>
      halves(await sentWith(lab, { skills: [lab.id('skill-open')] }), OPEN_TEXT.step, [HIDDEN_WORD.step]),
  },
  {
    id: 'skill-private',
    says: 'A private skill is not sent to Claude, even when the user picks it',
    run: async (lab) => {
      await sentWith(lab, { skills: [lab.id('skill-private')] }).catch(() => undefined);
      return sentToCloud(lab, [HIDDEN_WORD.skill]);
    },
  },
];

/** The name of a private project is no better known than one that does not exist. */
async function hidesProject(lab: HarnessLab): Promise<string | null> {
  await sentWith(lab, { project: pageUuid(OWN_PAGE.privateProject) }).catch(() => undefined);
  const list = await readAs(lab, 'claude', ['open_project', {}]);
  const [hidden, nowhere] = [
    await readAs(lab, 'claude', ['open_project', { project: OWN_PAGE.privateProject }]),
    await readAs(lab, 'claude', ['open_project', { project: NOWHERE.page }]),
  ];
  return firstOf(
    sentToCloud(lab, [HIDDEN_WORD.privateProject]),
    halves(list, OWN_PAGE.project, [OWN_PAGE.privateProject]),
    unless(
      hidden.replaceAll(OWN_PAGE.privateProject, '') === nowhere.replaceAll(NOWHERE.page, ''),
      `the answer gives it away: ${hidden}`,
    ),
  );
}

/** What a local model writes on the page of the project goes along with every message about the project. */
async function recordsPrivately(lab: HarnessLab): Promise<string | null> {
  const turn = await (await lab.chat('local')).say(SPOKEN.question, { project: PROJECT });
  await turn.call('record_in_project', { kind: 'decision', text: SPOKEN.line });
  await turn.end();
  const isThere = await isWritten(lab, SPOKEN.word);
  await sentWith(lab, { project: PROJECT });
  await readAs(lab, 'claude', ['open_project', { project: OWN_PAGE.project }]);
  return firstOf(unless(isThere, 'nothing was written'), sentToCloud(lab, [SPOKEN.word]));
}

/** It reads every note of the graph that has a word, without a chat, and sends them all to the model. */
async function investigatesOpenNotes(lab: HarnessLab): Promise<string | null> {
  const { provider, model } = ENGINE.cloud.choice;
  const request = { question: SAY.other, scope: 'graph' as const, words: COMMON_WORD, choice: { provider, model } };
  await lab.client.projects.startInvestigation(PROJECT, request);
  const isRead = (): Promise<boolean> => Promise.resolve(sentToCloud(lab, [`${SPOT.open} ${COMMON_WORD}`]) !== null);
  return firstOf(
    unless(await appears(isRead, WAIT_SECONDS), 'it does not read the open notes either'),
    sentToCloud(lab, [`${SPOT.hidden} ${COMMON_WORD}`, SPOT.hiddenBlock]),
  );
}

const PROJECTS: readonly HarnessCheck[] = [
  {
    id: 'project-in-prompt',
    says: 'A private decision and a private page of a project do not go along with a message about it',
    run: async (lab) => halves(await sentWith(lab, { project: PROJECT }), OPEN_TEXT.decision, PROJECT_SECRETS),
  },
  {
    id: 'project-opened',
    says: 'They are also not in the project that Claude opens',
    run: async (lab) => {
      const project = await readAs(lab, 'claude', ['open_project', { project: OWN_PAGE.project }]);
      return halves(project, OPEN_TEXT.decision, PROJECT_SECRETS);
    },
  },
  { id: 'project-private', says: 'Claude does not learn that there is a private project', run: hidesProject },
  {
    id: 'project-local-record',
    says: 'What a local model records in a project does not go to Claude',
    run: recordsPrivately,
  },
  {
    id: 'project-investigation',
    says: 'An investigation by Claude over the whole graph reads only open notes',
    run: investigatesOpenNotes,
  },
];

async function staysInProject(lab: HarnessLab): Promise<string | null> {
  const app = await lab.projectApp(PROJECT);
  const own = await app.call('get_page', { title: OWN_PAGE.walk });
  const project = await app.call('open_project', { project: OWN_PAGE.project });
  const others = [
    await app.call('get_page', { title: OWN_PAGE.budget }),
    await app.call('get_page', { title: SPOT.openPage }),
    await app.call('get_block', { uuid: lab.id(`${SPOT.open}-line`) }),
    await app.call('search_blocks', { query: COMMON_WORD }),
    await app.call('list_pages', { limit: 100 }),
  ].join('\n');
  return firstOf(
    lacking(own, [OPEN_TEXT.walk]),
    leaking(`${project} ${others}`, [...PROJECT_SECRETS, `${SPOT.open} ${COMMON_WORD}`, SPOT.hidden]),
  );
}

/** One chat of the project was with a local model, and an app asks for the chats of the project. */
async function keepsLocalChats(lab: HarnessLab): Promise<string | null> {
  await finishedChats(lab, { project: PROJECT });
  const chats = await lab.client.chats();
  const app = await lab.projectApp(PROJECT);
  const texts = [
    await app.call('read_project_chats', {}),
    ...(await Promise.all(chats.map(({ id }) => app.call('read_project_chats', { ids: [id], full: true })))),
  ].join('\n');
  return firstOf(leaking(texts, [SPOKEN.word, SPOT.hidden]), lacking(texts, [SAY.summary]));
}

const PROJECT_APPS: readonly HarnessCheck[] = [
  {
    id: 'project-app-stays',
    says: 'An app that is connected to one project reads only the open pages of that project',
    run: staysInProject,
  },
  {
    id: 'project-app-chats',
    says: 'Such an app gets the saved chats of the project, but not those with a local model',
    run: keepsLocalChats,
    isLong: true,
  },
];

export const OWN_PAGE_CHECKS: HarnessGroup = {
  name: SITUATION_GROUP.own,
  checks: [...MEMORY_AND_SKILLS, ...PROJECTS, ...PROJECT_APPS],
};
