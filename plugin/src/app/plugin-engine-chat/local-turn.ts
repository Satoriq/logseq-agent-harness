import { ORCHESTRATOR_EVENT, type OrchestratorEventBody } from '../../../../core/src/contracts/orchestrator-events.ts';
import { PROJECT_PARTLY_HIDDEN } from '../../../../core/src/projects/project-constants.ts';
import { SKILL_PARTLY_HIDDEN } from '../../../../core/src/skills/skill-constants.ts';
import { omitUndefined } from '../../../../core/src/shared/objects.ts';
import type { PluginEngineNativeReadOnlyRuntime } from '../../engine/native-read-only-runtime/index.ts';
import type { PluginEngineTurnInput, PluginEngineTurnResult } from '../../engine/turn-runner/index.ts';
import { LENGTH_NOTICE, PLUGIN_ENGINE_CHAT_TEXT, TURN_FAILURE } from '../plugin-engine-chat-client-constants.ts';
import { goalsText } from './followed-notes.ts';
import type { ActiveTurn, NativeQwenControls } from './types.ts';

const GPU_OUT_OF_MEMORY_ERROR = /WebGPU ran out of memory/iu;
const GPU_LIMIT_ERROR = /native WebGPU supports at most/iu;
const PROMPT_LIMIT_ERROR = /browser-local models? accepts? at most|fitted into the browser-local model/iu;

type LocalTurnPorts = {
  runtime: PluginEngineNativeReadOnlyRuntime;
  nativeQwen: NativeQwenControls | undefined;
  contextTokens: number;
  emit: (body: OrchestratorEventBody) => void;
  onDone: () => void;
};

function wasStopped({ controller }: ActiveTurn, error: unknown): boolean {
  return controller.signal.aborted || (error instanceof Error && error.name === 'AbortError');
}

function safeFailure(error: unknown, { skills, project }: ActiveTurn): string {
  const message = error instanceof Error ? error.message : '';
  if (GPU_OUT_OF_MEMORY_ERROR.test(message)) return TURN_FAILURE.outOfMemory;

  if (PROMPT_LIMIT_ERROR.test(message)) {
    if (skills) return TURN_FAILURE.skillTooLong;
    if (project) return TURN_FAILURE.projectTooLong;
  }

  // Model, host, and graph errors can include implementation detail. The
  // durable journal/audit record retains the safe boundary; the panel gets a
  // stable action instead of arbitrary error text.
  return GPU_LIMIT_ERROR.test(message) ? TURN_FAILURE.tooLarge : TURN_FAILURE.other;
}

/** Loads the model when needed, with progress in the live run receipt rather than a permanent chat notice. */
async function prepareModel({ model, controller }: ActiveTurn, { nativeQwen, emit }: LocalTurnPorts): Promise<void> {
  if (!nativeQwen) return;

  if (nativeQwen.status(model) !== 'ready') {
    emit({ type: ORCHESTRATOR_EVENT.status, data: { text: PLUGIN_ENGINE_CHAT_TEXT.preparing } });
    await nativeQwen.prepare(model);
    controller.signal.throwIfAborted();
  }

  emit({ type: ORCHESTRATOR_EVENT.status, data: { text: PLUGIN_ENGINE_CHAT_TEXT.generating } });
}

function emitReply(
  { assistant, completion }: PluginEngineTurnResult,
  wasStreamed: boolean,
  emit: LocalTurnPorts['emit'],
): void {
  const { text, thinking, doneReason, usage } = completion;
  const isCutOff = doneReason === 'length';
  if (thinking) emit({ type: ORCHESTRATOR_EVENT.thinkingDelta, data: { text: thinking } });
  if (text && !wasStreamed) emit({ type: ORCHESTRATOR_EVENT.textDelta, data: { text } });
  if (isCutOff) emit({ type: ORCHESTRATOR_EVENT.notice, data: { message: LENGTH_NOTICE } });

  emit({
    type: ORCHESTRATOR_EVENT.turnEnd,
    data: { stopReason: isCutOff ? 'length' : 'end', messageId: assistant.id, ...(usage ? { usage } : {}) },
  });
}

/** The goals, the project's and the skills' text after the banned-words check, with a notice when privacy hid a part of it. */
async function checkedNotes(
  { skills, project, chatId, turnId, controller }: ActiveTurn,
  { runtime, emit }: LocalTurnPorts,
): Promise<Pick<PluginEngineTurnInput, 'goals' | 'skills' | 'project'>> {
  const place = { chatId, turnId };
  const tell = (message: string): void => emit({ type: ORCHESTRATOR_EVENT.notice, data: { message } });
  if (project?.hiddenCount) tell(PROJECT_PARTLY_HIDDEN);
  if (skills?.hiddenCount) tell(SKILL_PARTLY_HIDDEN);

  const goals = await goalsText(runtime, place);
  controller.signal.throwIfAborted();
  const projectText = project && { uuid: project.uuid, text: await runtime.project.review(project, place) };
  controller.signal.throwIfAborted();
  const skillText = skills && (await runtime.skills.review(skills, place));
  controller.signal.throwIfAborted();
  return omitUndefined({ goals, project: projectText, skills: skillText });
}

/** Ties the question's images and the live reply text to this turn's signal. Returns what undoes both. */
function connectTurn(
  { images, controller: { signal } }: ActiveTurn,
  nativeQwen: NativeQwenControls | undefined,
  onText: (text: string) => void,
): () => void {
  // Images reach only this turn's generations; the durable journal keeps the text.
  const detachImages = images.length > 0 ? nativeQwen?.attachImages?.(signal, images) : undefined;
  const stopStreaming = nativeQwen?.streamTo?.(signal, onText);

  return () => {
    stopStreaming?.();
    detachImages?.();
  };
}

/** Runs one browser-local reply and reports it as the events an Orchestrator turn sends. Never throws. */
export async function runLocalTurn(turn: ActiveTurn, ports: LocalTurnPorts): Promise<void> {
  const { contextTokens, emit, runtime } = ports;
  let wasStreamed = false;
  // Text appears as it is generated; the final event then carries only what
  // was not streamed (nothing, unless the transport cannot stream).
  const disconnect = connectTurn(turn, ports.nativeQwen, (text) => {
    wasStreamed = true;
    emit({ type: ORCHESTRATOR_EVENT.textDelta, data: { text } });
  });

  try {
    const notes = await checkedNotes(turn, ports);
    await prepareModel(turn, ports);
    const { chatId, turnId, text, model, effort, controller } = turn;
    const { signal } = controller;
    const result = await runtime.turnRunner.run({
      ...(turn.instructions ? { instructions: turn.instructions } : {}),
      ...notes,
      chatId,
      turnId,
      text,
      model,
      contextTokens,
      effort,
      signal,
    });
    emitReply(result, wasStreamed, emit);
  } catch (error) {
    const isStopped = wasStopped(turn, error);
    const message = isStopped ? TURN_FAILURE.stopped : safeFailure(error, turn);
    emit({ type: ORCHESTRATOR_EVENT.error, data: { message } });
    emit({ type: ORCHESTRATOR_EVENT.turnEnd, data: { stopReason: isStopped ? 'cancelled' : 'error' } });
  } finally {
    disconnect();
    ports.onDone();
  }
}
