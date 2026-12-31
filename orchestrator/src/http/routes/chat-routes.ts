import type { ContinueMode, OtherModel } from '../../../../core/src/contracts/chat-records.ts';
import { readRecord } from '../../../../core/src/shared/field-readers.ts';
import { isRecord } from '../../../../core/src/shared/guards.ts';
import { MAX_GRAPH_NAME_CHARS } from '../../../../core/src/shared/text-limits.ts';
import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import { INBOX_CHAT_ID } from '../../automation/graph-request-worker/index.ts';
import { isChatId } from '../../chats/chat-store/index.ts';
import type { ChatMeta, StoredMessage } from '../../chats/chat-store/index.ts';
import type { StartTurnInput } from '../../chats/turn-runner/index.ts';
import { APPS_CHAT_ID } from '../../mcp/client-connections/index.ts';
import { isEffort } from '../../providers/provider-utils.ts';
import { parseChatAttachments } from '../attachment-parser.ts';
import {
  parseChatContext,
  parseChatOptions,
  parseClientRetrieved,
  parseImportedMessages,
  parsePickedSkills,
  parseProject,
  parseSearchChoice,
} from '../chat-request-parsers.ts';
import { isUuid, MAX_HTTP_BODY_BYTES, optionalString, readJsonBody } from '../request-body.ts';
import { badRequest, HttpError, notFound } from '../http-error.ts';
import { sendChatEvents } from './chat-events-route.ts';
import { forgetChatLogLines } from './chat-log-scrubber.ts';
import type { RouteContext, RouteHandler, Routes } from './route-context.ts';

const MAX_CHAT_TITLE_CHARS = 200;

const MAX_STEER_CHARS = 16000;
const STEER_REFUSED = 'This Codex turn cannot accept steering. Send a regular follow-up instead.';
const MAX_ID_CHARS = 64;

/** Chats the Orchestrator itself keeps: they are not listed with yours and can't be deleted. */
const BUILT_IN_CHAT_IDS: ReadonlySet<string> = new Set([APPS_CHAT_ID, INBOX_CHAT_ID]);

/** Chats, their messages and the turn that runs in each. */
export const CHAT_ROUTES: Routes = {
  'GET continuous': ({ dependencies, reply }) => reply([...dependencies.turns.continuous.values()]),
  'GET chats': listChats,
  'POST prepare-filter': async ({ request, dependencies, reply }) => {
    const body = await chatBody(request);
    const provider = optionalString(body, 'provider', MAX_ID_CHARS);
    if (!provider) throw badRequest('A chat provider is required');

    await dependencies.turns.prepareFilter(provider, parseSearchChoice(body.search).settings);
    reply({ ok: true });
  },
  'POST preview': async ({ request, dependencies, reply }) =>
    reply(await dependencies.turns.preview(null, turnInputFrom(await chatBody(request)))),
  'POST chats/:id/preview': forChat(async ({ request, dependencies, reply }, chat) =>
    reply(await dependencies.turns.preview(chat, turnInputFrom(await chatBody(request)))),
  ),
  'GET chats/:id/prompt': forChat(({ url, dependencies, reply }, chat) => {
    const receipt = dependencies.turns.prompts.get(chat.id, url.searchParams.get('turn') ?? '');

    if (!receipt) {
      throw notFound('Prompt expired or unavailable. Recent prompts are held in memory for up to 15 minutes.');
    }

    reply(receipt);
  }),
  'POST chats': createChat,
  'GET chats/:id': forChat(showChat),
  'GET chats/:id/events': forChat(sendChatEvents),
  'POST chats/:id/steer': forChat(async ({ request, dependencies, reply }, chat) => {
    const body = await chatBody(request);
    const text = optionalString(body, 'text', MAX_STEER_CHARS)?.trim();
    const turnId = optionalString(body, 'turnId', MAX_ID_CHARS);
    if (!text || !turnId || !isUuid(turnId)) throw badRequest('A turn ID and text are required');

    const { ok, reason } = await dependencies.turns.steer(chat.id, turnId, text);
    if (!ok) throw new HttpError(HTTP_STATUS.conflict, reason ?? STEER_REFUSED);

    reply({ ok: true });
  }),
  'POST chats/:id/messages': forChat(sendMessage),
  'GET chats/:id/share': forChat(showShareState),
  'POST chats/:id/share': forChat(answerShare),
  'POST chats/:id/branch': forChat(branchChat),
  'POST chats/:id/save': forChat(saveChat),
  'POST chats/:id/delete': forChat(deleteChat),
  'POST chats/:id/delete-keep-archive': forChat((context, chat) => deleteChat(context, chat, true)),
  'POST chats/:id/compact': forChat(compactChat),
  'POST chats/:id/cancel': forChat(({ dependencies, reply }, { id }) => {
    reply({ cancelled: dependencies.turns.cancel(id) });
  }),
  'POST chats/:id/continue': forChat(continueTurn),
};

/** Loads the chat the path names, so that no handler runs for one that does not exist. */
function forChat(handler: (context: RouteContext, chat: ChatMeta) => Promise<void> | void): RouteHandler {
  return async (context) => {
    const { resourceId, dependencies } = context;
    const chat = isChatId(resourceId) ? await dependencies.store.get(resourceId) : null;
    if (!chat) throw notFound('chat not found');

    await handler(context, chat);
  };
}

async function listChats({ dependencies, reply }: RouteContext): Promise<void> {
  const chats = await dependencies.store.list();
  reply({ chats: chats.filter((chat) => !BUILT_IN_CHAT_IDS.has(chat.id)) });
}

function chatBody(request: RouteContext['request']) {
  return readJsonBody(request, Infinity);
}

async function createChat({ request, dependencies, reply }: RouteContext): Promise<void> {
  const body = await chatBody(request);
  const imported = parseImportedMessages(body.imported);
  const project = parseProject(body);
  const created = await dependencies.store.create(optionalString(body, 'title', MAX_CHAT_TITLE_CHARS));
  const chat = project ? await dependencies.store.update(created.id, { project }) : created;

  // A browser-local chat handed to an Orchestrator model: kept local until you share it.
  for (const message of imported) {
    await dependencies.store.append(chat.id, {
      role: message.role,
      parts: [{ type: 'text', text: message.text }],
      meta: { locality: 'local', provider: 'browser-local' },
    });
  }

  if (imported.length > 0) {
    void dependencies.audit?.record({
      kind: 'settings',
      chatId: chat.id,
      tool: 'import_chat',
      outcome: `${imported.length} message(s) from a browser-local chat, kept local until shared`,
    });
  }

  reply({ chat }, HTTP_STATUS.created);
}

/** The Orchestrator copies its own messages, so the panel can't relabel who they were for. */
async function branchChat({ request, dependencies, reply }: RouteContext, source: ChatMeta): Promise<void> {
  const replyId = optionalString(await readJsonBody(request), 'messageId', MAX_ID_CHARS);
  if (!replyId || !isUuid(replyId)) throw badRequest('"messageId" must be a message id');

  const branch = await dependencies.store.branch(source, replyId);
  if (!branch) throw notFound('this chat has no such reply');

  const { chat, messageCount } = branch;
  void dependencies.audit?.record({
    kind: 'settings',
    chatId: chat.id,
    tool: 'branch_chat',
    outcome: `${messageCount} message(s) copied from another chat, with their privacy labels`,
  });
  reply({ chat }, HTTP_STATUS.created);
}

function isReplyOf({ role, meta }: StoredMessage, turnId: string): boolean {
  return role === 'assistant' && meta?.turnId === turnId;
}

async function showChat({ dependencies, reply }: RouteContext, chat: ChatMeta): Promise<void> {
  const { store, turns, approvals } = dependencies;
  const { queue, ...view } = chat;
  // Take the stream cursor before awaiting disk. Activity written after this point will be
  // delivered by the subscription, rather than rendered twice from the saved receipt.
  const eventLog = turns.eventLog(chat.id);
  const { lastSeq } = eventLog;
  const isBusy = turns.isBusy(chat.id);
  const running = isBusy ? eventLog.runningReply() : null;
  const [messages, activity] = await Promise.all([store.messages(chat.id), store.activities(chat.id)]);
  reply({
    chat: view,
    // A reply that was stored during this read also arrives as events after lastSeq.
    messages: running ? messages.filter((message) => !isReplyOf(message, running.turnId)) : messages,
    activity: activity.filter((event) => event.epoch !== eventLog.epoch || event.seq <= lastSeq),
    busy: isBusy,
    queue: queue ?? [],
    lastSeq,
    ...(running?.preview ? { replyPreview: running.preview } : {}),
    ...(running?.text ? { replyText: running.text } : {}),
    epoch: eventLog.epoch,
    approvals: approvals?.pending(chat.id) ?? [],
    timeoutWarning: turns.timeoutWarning(chat.id),
  });
}

async function sendMessage({ request, dependencies, reply }: RouteContext, chat: ChatMeta): Promise<void> {
  const input = turnInputFrom(await chatBody(request));
  const { turnId, queued, queuePosition } = await dependencies.turns.start(chat.id, input);
  reply({ turnId, queued, queuePosition }, HTTP_STATUS.accepted);
}

function turnInputFrom(body: Record<string, unknown>): StartTurnInput {
  const text = optionalString(body, 'text', Number.MAX_SAFE_INTEGER) ?? '';
  const attachments = parseChatAttachments(body);
  if (text.trim() === '' && attachments.length === 0) throw badRequest('"text" or an attachment is required');

  return {
    text,
    ...(attachments.length > 0 ? { attachments } : {}),
    ...modelRequestFrom(body),
    ...parseContinueMode(body.continueMode),
    ...noteReferencesFrom(body),
    options: parseChatOptions(body),
  };
}

/** Which model answers, how hard it thinks, and whether it may search the web or let another model plan. */
function modelRequestFrom(
  body: Record<string, unknown>,
): Pick<StartTurnInput, 'providerId' | 'effort' | 'model' | 'web' | 'planner'> {
  const providerId = optionalString(body, 'provider', MAX_ID_CHARS);
  if (!providerId) throw badRequest('"provider" is required');

  const effort = body.effort ?? 'auto';
  if (!isEffort(effort)) throw badRequest('"effort" is not a known level');

  const model = optionalString(body, 'model', MAX_HTTP_BODY_BYTES);
  const planner = optionalString(body, 'planner', MAX_HTTP_BODY_BYTES);
  return {
    providerId,
    effort,
    ...(model !== undefined ? { model } : {}),
    ...(switchedOn(body, 'web') ? { web: true } : {}),
    ...(planner ? { planner } : {}),
  };
}

function parseContinueMode(value: unknown): Pick<StartTurnInput, 'continueMode'> {
  if (value === undefined) return {};
  if (!isRecord(value)) throw badRequest('Invalid Continue mode');

  const { checker, second } = value;
  return {
    continueMode: {
      ...(checker === undefined ? {} : { checker: parseOtherModel(checker) }),
      ...(second === undefined ? {} : { second: parseSecondProvider(second) }),
    },
  };
}

function parseSecondProvider(value: unknown): NonNullable<ContinueMode['second']> {
  const { shareContext } = readRecord(value);
  if (typeof shareContext !== 'boolean') throw badRequest('Invalid second provider settings');

  return { ...parseOtherModel(value), shareContext };
}

function parseOtherModel(value: unknown): OtherModel {
  if (!isRecord(value)) throw badRequest('Invalid provider for Continue');

  const { provider, effort } = value;
  const model = optionalString(value, 'model', MAX_HTTP_BODY_BYTES);

  if ((provider !== 'claude' && provider !== 'codex') || !model || !isEffort(effort)) {
    throw badRequest('Invalid model settings for Continue');
  }

  return { provider, model, effort };
}

function switchedOn(body: Record<string, unknown>, name: string): boolean {
  const value = body[name];
  if (value === undefined) return false;
  if (typeof value !== 'boolean') throw badRequest(`"${name}" must be true or false`);

  return value;
}

/** The notes a message refers to, as ids only: those the user attached or picked and those the panel's index found. */
function noteReferencesFrom(
  body: Record<string, unknown>,
): Pick<StartTurnInput, 'contextUuids' | 'contextItems' | 'retrieved' | 'skills' | 'project'> {
  const context = parseChatContext(body);
  const retrieved = parseClientRetrieved(body);
  const skills = parsePickedSkills(body);
  const project = parseProject(body);
  return {
    contextUuids: context.uuids,
    ...(context.items.length > 0 ? { contextItems: context.items } : {}),
    ...(retrieved !== undefined ? { retrieved } : {}),
    ...(skills !== undefined ? { skills } : {}),
    ...(project !== undefined ? { project } : {}),
  };
}

async function showShareState({ url, dependencies, reply }: RouteContext, { id }: ChatMeta): Promise<void> {
  reply(await dependencies.turns.shareState(id, url.searchParams.get('provider') ?? ''));
}

async function answerShare({ request, dependencies, reply }: RouteContext, { id }: ChatMeta): Promise<void> {
  const body = await readJsonBody(request);
  if (typeof body.share !== 'boolean') throw badRequest('"share" must be true or false');

  const providerId = optionalString(body, 'provider', MAX_ID_CHARS) ?? '';
  await dependencies.turns.share(id, providerId, body.share);
  reply(await dependencies.turns.shareState(id, providerId));
}

async function saveChat({ dependencies, reply, scope, request }: RouteContext, chat: ChatMeta): Promise<void> {
  if (!dependencies.saveChat) throw notFound();

  if (dependencies.turns.isBusy(chat.id)) {
    throw new HttpError(HTTP_STATUS.conflict, 'a reply is still running in this chat');
  }

  const body = request.headers['content-type'] ? await readJsonBody(request) : {};
  const expected = scope === 'plugin' ? optionalString(body, 'graph', MAX_GRAPH_NAME_CHARS) : undefined;

  try {
    await dependencies.followGraph?.(expected);
  } catch {
    throw new HttpError(HTTP_STATUS.conflict, 'Reopen the database in Logseq and check CLI access before saving.');
  }

  if (expected && dependencies.graphName?.() !== expected) {
    throw new HttpError(HTTP_STATUS.conflict, 'The active graph changed. Reopen the chat and try again.');
  }

  reply({ messages: await dependencies.saveChat(chat) }, HTTP_STATUS.accepted);
}

async function deleteChat(
  { dependencies, reply }: RouteContext,
  { id, saved }: ChatMeta,
  keepArchive = false,
): Promise<void> {
  if (BUILT_IN_CHAT_IDS.has(id)) throw badRequest("this chat can't be deleted");

  dependencies.approvals?.rejectAll(id, 'cancelled');
  await dependencies.turns.deleteChat(id, keepArchive);
  await forgetChatLogLines(dependencies.logsDir, id);
  await dependencies.worker?.forgetChat(id);
  await dependencies.audit?.forget(id);
  reply({ deleted: true, ...(saved ? { savedPage: saved.page } : {}) });
}

/** The provider and model are checked by the turn runner. */
async function compactChat({ request, dependencies, reply }: RouteContext, { id }: ChatMeta): Promise<void> {
  const body = await readJsonBody(request);
  const providerId = optionalString(body, 'provider', MAX_ID_CHARS);
  const model = optionalString(body, 'model', MAX_HTTP_BODY_BYTES);
  if (!providerId || !model) throw badRequest('"provider" and "model" are required');

  reply({ compacted: await dependencies.turns.compact(id, providerId, model) });
}

async function continueTurn({ request, dependencies, reply }: RouteContext, { id }: ChatMeta): Promise<void> {
  const turnId = optionalString(await readJsonBody(request), 'turnId', MAX_ID_CHARS);
  if (!turnId || !isUuid(turnId)) throw badRequest('"turnId" must be a turn id');

  reply({ continued: dependencies.turns.continueWithoutTimeout(id, turnId.toLowerCase()) });
}
