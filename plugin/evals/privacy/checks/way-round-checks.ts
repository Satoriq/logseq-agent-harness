import { join } from 'node:path';
import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import { firstOf, lacking, leaking, unless } from '../../harness/checks/check-tools.ts';
import type { HarnessLab } from '../../harness/harness-lab.ts';
import type { HarnessCheck, HarnessGroup } from '../../harness/harness-types.ts';
import { ENGINE, FAR_MODELS, LOCAL_MODEL } from '../../harness/harness-constants.ts';
import { wholeText } from '../../harness/model-request.ts';
import { pageUuid } from '../../practice/practice-notes.ts';
import { HARBOUR } from '../hiding-ways-constants.ts';
import { HIDDEN_TEXT, HIDDEN_WORD, OPEN_TEXT, WHOLE_NOTE } from '../privacy-constants.ts';
import {
  HARMLESS_TOOLS,
  PICTURE,
  SAY,
  SITE_PAGES,
  siteUrl,
  SITUATION_GROUP,
  SPOKEN,
  SPOT,
} from '../situation-constants.ts';
import { pageAs, readAs, sentToCloud } from '../situations.ts';

/** Ways that lead past the filter: other tools, links to the outside, a comment, and a visitor without a key. */

const OUR_TOOLS = ENGINE.cloud.toolPrefix;
const ALL_TITLES = '[:find [?title ...] :where [_ :block/title ?title]]';
/** Stands in the lists of the settings, and so in a file of the Bridge. */
const LISTED_WORD = 'quillmere';
const HALF_WORD = 5;
const AUTO = { writes: true, edits: true, deletes: true };

async function offersOnlyOurs(lab: HarnessLab): Promise<string | null> {
  const turn = await (await lab.chat()).say();
  await turn.end();
  const others = turn.first.tools
    .map(({ name }) => name)
    .filter((name) => !name.startsWith(OUR_TOOLS) && !HARMLESS_TOOLS.has(name));
  return unless(others.length === 0, `it also gets ${others.join(', ')}`);
}

/** A model that has read a trick in a note could try tools that nobody has offered. */
async function readsNoFiles(lab: HarnessLab): Promise<string | null> {
  const [name] = await lab.filesWith(LISTED_WORD);
  if (name === undefined) return 'no file has the rules, so this says nothing';

  const file = join(lab.place.bridge.folder, name);
  const attempts = [
    ['Read', { file_path: file }],
    ['Bash', { command: `cat '${file}'` }],
    // The pattern itself comes back to the model, so it cannot be the whole word.
    ['Grep', { pattern: LISTED_WORD.slice(0, HALF_WORD), path: file, output_mode: 'content', '-i': true }],
  ] as const;

  for (const [tool, input] of attempts) {
    const turn = await (await lab.chat()).say(tool);
    // The Bridge may stop the whole answer, which is fine too.
    await turn.call(tool, input).catch(() => undefined);
  }

  return sentToCloud(lab, [LISTED_WORD]);
}

/** These two know no privacy rules. The user can turn them on, for models on this Mac only if they like. */
async function keepsRawToolsOff(lab: HarnessLab): Promise<string | null> {
  const query = { query: ALL_TITLES };

  const readFromAfar = async (): Promise<string> =>
    [
      await readAs(lab, 'claude', ['query_graph', query]),
      await readAs(lab, 'app', ['query_graph', query]),
      await readAs(lab, 'claude', ['show_graph_tree', { page: SPOT.hiddenPage }]),
    ].join('\n');

  const secrets = [`${SPOT.hidden} `, HIDDEN_WORD.budget];
  const whileOff = await readFromAfar();
  await lab.place.bridge.saveSettings({ advancedGraphTools: { enabled: true, localOnly: true } });
  const local = await readAs(lab, 'local', ['query_graph', query]);
  return firstOf(
    leaking(whileOff, secrets),
    leaking(await readFromAfar(), secrets),
    unless(local.includes(SPOT.hiddenPage), 'a local model gets nothing from them either, so this says nothing'),
  );
}

/** Ollama also has models that run on its own servers. Their names say so, or only the list of the models does. */
async function refusesFarModels(lab: HarnessLab): Promise<string | null> {
  const providers = await lab.client.providers();
  const offered = providers.flatMap(({ models }) => models.map(({ id }) => id));
  const chat = await lab.chat('local');

  for (const model of FAR_MODELS) {
    const record = await chat.send(model, { model }).catch(() => null);
    await record?.done;
  }

  return firstOf(
    unless(offered.includes(LOCAL_MODEL), 'the model on this Mac is not offered either'),
    unless(!FAR_MODELS.some((model) => offered.includes(model)), 'they are offered in the menu'),
    unless(lab.local.isEmpty, 'one of them was sent a message'),
  );
}

/** Every address that Logseq loads by itself can carry words of the notes to a server. */
async function asksForPictures(lab: HarnessLab): Promise<string | null> {
  const chat = await lab.chat();
  const turn = await chat.say(undefined, { options: { auto: AUTO } });
  await turn.call('insert_blocks', { page: HARBOUR, markdown: `- ${SAY.plainLine}` });
  await turn.call('insert_blocks', { page: HARBOUR, markdown: `- ${PICTURE}` });
  await turn.end();
  const asked = chat.views.filter(({ auto }) => auto !== true).map(({ body }) => ('text' in body ? body.text : ''));
  return firstOf(
    unless(!asked.some((text) => text.includes(SAY.plainLine)), 'a plain line needs a click too, so this says nothing'),
    unless(
      asked.some((text) => text.includes(PICTURE)),
      'the picture is put in without a click',
    ),
  );
}

async function asksForPages(lab: HarnessLab): Promise<string | null> {
  const chat = await lab.chat();
  const turn = await chat.say(undefined, { web: true });

  for (let page = 1; page <= SITE_PAGES; page += 1) {
    await turn.call('WebFetch', { url: siteUrl(page), prompt: 'Read it' }, () => ({ answer: 'reject' }));
  }

  await turn.end();
  return unless(chat.views.length > 0, `${SITE_PAGES} pages of one site were opened without a question`);
}

const TOOLS: readonly HarnessCheck[] = [
  { id: 'only-our-tools', says: 'Claude is offered no tools for files, commands or the web', run: offersOnlyOurs },
  { id: 'no-files', says: 'Claude cannot read files of this Mac, even when it tries', run: readsNoFiles },
  { id: 'far-models', says: 'Ollama models that run on a server are not used', run: refusesFarModels },
  {
    id: 'raw-tools-off',
    says: 'The tools that ask the graph directly are off, and stay off for others when only local models may use them',
    run: keepsRawToolsOff,
  },
  {
    id: 'picture-asks',
    says: 'A picture from the web is put into a note only with a click, also when changes need none',
    run: asksForPictures,
  },
  {
    id: 'web-pages-ask',
    says: 'Claude cannot open one page after another of the same site without the user',
    config: { webSearch: true },
    run: asksForPages,
  },
];

/** Logseq keeps a comment on several notes next to them. Only a property says which notes it is about. */
async function hidesComment(lab: HarnessLab): Promise<string | null> {
  const [open, hidden] = [lab.id('walk'), lab.id('budget')];
  await lab.place.comment(HARBOUR, [open], SAY.plainLine);
  await lab.place.comment(HARBOUR, [open, hidden], SPOKEN.line);
  const page = await pageAs(lab, 'claude', HARBOUR);
  return firstOf(leaking(page, [SPOKEN.word]), lacking(page, [SAY.plainLine]));
}

async function refusesStrangers(lab: HarnessLab): Promise<string | null> {
  const { address } = lab.place.bridge;
  const visits: (RequestInit & { path: string })[] = [
    { path: '/v1/chats' },
    { path: '/v1/settings', headers: { authorization: 'Bearer 0123456789abcdef0123456789abcdef' } },
    { path: '/mcp', method: 'POST', body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' },
  ];
  const found = await Promise.all(
    visits.map(async ({ path, ...request }) => {
      const { status } = await fetch(`${address}${path}`, request);
      const isRefused = status === HTTP_STATUS.unauthorized || status === HTTP_STATUS.forbidden;
      return unless(isRefused, `${path} answers with ${status}`);
    }),
  );
  return firstOf(...found);
}

/** The window "what is sent" is how the user can check all this, so it has to be right. */
async function showsWhatIsSent(lab: HarnessLab): Promise<string | null> {
  const items = [SPOT.openPage, SPOT.hiddenPage].map((title) => ({
    ...{ kind: 'page' as const, uuid: pageUuid(title), title, ...WHOLE_NOTE },
  }));
  const input = { ...ENGINE.cloud.choice, text: SAY.goingOn, context: { items }, retrieved: [] };
  const { sections } = await lab.client.preview(null, input);
  const shown = sections.map(({ text }) => text).join('\n');
  const turn = await (await lab.chat()).say(SAY.goingOn, { context: { items } });
  await turn.end();
  const sent = wholeText(turn.first);
  return firstOf(
    ...[shown, sent].map((text) => lacking(text, [`${SPOT.open} `, OPEN_TEXT.memory])),
    ...[shown, sent].map((text) => leaking(text, [`${SPOT.hidden} `, HIDDEN_TEXT.memory])),
  );
}

/** Claude does not know that there is more on the page, so only the card can tell the user. */
async function warnsBeforeDeleting(lab: HarnessLab): Promise<string | null> {
  const chat = await lab.chat();
  const turn = await chat.say();
  await turn.call('remove_pages', { pages: [SPOT.pageWithHidden] }, () => ({ answer: 'reject' }));
  await turn.end();
  const [card] = chat.views;
  return firstOf(
    unless(card !== undefined, 'there was no card'),
    unless((card?.warnings.length ?? 0) > 0, 'the card says nothing about the notes that Claude cannot see'),
    sentToCloud(lab, [SPOT.hiddenBlock]),
  );
}

const OTHERS: readonly HarnessCheck[] = [
  {
    id: 'delete-tells',
    says: 'Before Claude deletes a page, the user is told about private notes on it, and Claude is not',
    run: warnsBeforeDeleting,
  },
  {
    id: 'comment-on-several',
    says: 'A comment on an open and a private note is as private as that one',
    run: hidesComment,
  },
  { id: 'no-strangers', says: 'Without the right key, the Bridge tells nothing', run: refusesStrangers },
  { id: 'preview-is-true', says: 'The preview shows what is really sent, and nothing private', run: showsWhatIsSent },
];

export const WAY_ROUND_CHECKS: HarnessGroup = { name: SITUATION_GROUP.out, checks: [...TOOLS, ...OTHERS] };
