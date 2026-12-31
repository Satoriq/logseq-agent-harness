import { ORCHESTRATOR_EVENT } from '../../../../core/src/contracts/orchestrator-events.ts';
import { omitUndefined } from '../../../../core/src/shared/objects.ts';
import type { AuditLog } from '../../observability/audit-log/index.ts';
import { SKILL_PARTLY_HIDDEN } from '../../../../core/src/skills/skill-constants.ts';
import type { PickedSkills } from '../../../../core/src/skills/skill-page.ts';
import type { NoteContext } from '../../rag/note-sources.ts';
import type { ChatStore, MessageMeta } from '../chat-store/index.ts';
import type { TurnContext } from './turn-context.ts';
import { switchedOn } from './turn-queue.ts';
import type { RunningTurn, StartTurnInput } from './types.ts';

/** The notes that went with a message, without their text. */
function sentWith({
  foundNotes,
  project,
  skills,
}: TurnContext): Pick<MessageMeta, 'ragSources' | 'skills' | 'project'> {
  return {
    // An empty list still marks reviewed note context when source labels were withheld.
    ...(foundNotes?.text ? { ragSources: foundNotes.sources } : {}),
    ...(skills ? { skills: skills.skills } : {}),
    ...(project ? { project: project.uuid } : {}),
  };
}

/** Stores the user message with what it was sent with, and the choices the next one starts from. */
export async function storeRequest(
  store: ChatStore,
  turn: RunningTurn,
  { input, context }: { input: StartTurnInput; context: TurnContext },
): Promise<void> {
  const { chatId, turnId, provider, modelId, web, kraken, planner, options } = turn;
  const { text, attachments = [], contextItems } = input;
  await store.append(chatId, {
    role: 'user',
    parts: [...(text === '' ? [] : [{ type: 'text' as const, text }]), ...attachments],
    meta: {
      ...(turn.graph ? { graph: turn.graph } : {}),
      turnId,
      provider: provider.id,
      locality: provider.locality,
      contextUuids: input.contextUuids,
      ...(contextItems ? { contextItems: contextItems.map((item) => ({ ...item })) } : {}),
      ...sentWith(context),
      ...switchedOn({ web, ...omitUndefined({ planner }) }),
      ...(kraken ? { kraken } : {}),
      ...(input.mode ? { mode: input.mode } : {}),
      ...(input.display ? { display: input.display } : {}),
    },
  });
  await store.update(chatId, {
    provider: provider.id,
    model: modelId,
    effort: input.effort,
    options: { ...options, web },
    ...(input.project === undefined ? {} : { project: context.project?.uuid }),
  });
}

/** Stores a correction that a running turn accepted. It goes with that turn, and brings no notes. */
export async function storeSteering(
  store: ChatStore,
  { chatId, turnId, provider }: Pick<RunningTurn, 'chatId' | 'turnId' | 'provider'>,
  text: string,
): Promise<void> {
  await store.append(chatId, {
    role: 'user',
    parts: [{ type: 'text', text }],
    meta: { turnId, provider: provider.id, locality: provider.locality, contextUuids: [] },
  });
}

/** Tells the panel and the audit log that a turn began, and which notes went with it. */
export async function announceTurn(
  audit: AuditLog,
  turn: RunningTurn,
  { foundNotes, skills }: TurnContext,
): Promise<void> {
  const { chatId, turnId, provider, modelId, effort, web, events } = turn;
  const { locality } = provider;
  events.append(ORCHESTRATOR_EVENT.turnStart, { provider: provider.id, model: modelId, effort, locality, web }, turnId);
  if (skills) await announceSkills(audit, turn, skills);
  if (foundNotes && foundNotes.text) await announceFoundNotes(audit, turn, foundNotes);

  await audit.record({
    kind: 'turn.start',
    chatId,
    turnId,
    provider: provider.id,
    model: modelId,
    effort,
    locality,
    sentUuids: [],
    ...(web ? { web: true } : {}),
  });
}

async function announceSkills(
  audit: AuditLog,
  { chatId, turnId, provider, events }: RunningTurn,
  { sentUuids, hiddenCount }: PickedSkills,
): Promise<void> {
  if (hiddenCount > 0) events.append(ORCHESTRATOR_EVENT.notice, { message: SKILL_PARTLY_HIDDEN }, turnId);

  const { locality } = provider;
  await audit.record({ kind: 'tool', chatId, turnId, tool: 'skills', locality, sentUuids, hiddenCount });
}

async function announceFoundNotes(
  audit: AuditLog,
  turn: RunningTurn,
  { sources, sentUuids }: NoteContext,
): Promise<void> {
  const { chatId, turnId, provider, events } = turn;
  events.append(
    ORCHESTRATOR_EVENT.ragContext,
    { state: 'ready', sources, sourceCount: sources.length, partial: false },
    turnId,
  );
  if (sentUuids.length === 0) return;

  const { locality } = provider;
  await audit.record({ kind: 'tool', chatId, turnId, tool: 'rag_context', locality, sentUuids });
}
