import type { RunningTurn, StartTurnInput, TurnRunnerOptions } from './types.ts';
import { leaveProject } from './chat-project.ts';
import { loadTurnContext } from './turn-context.ts';
import type { TurnContext } from './turn-context.ts';
import { storeRequest } from './turn-records.ts';

/** Reads what goes with the message and stores it. A run that waited through a restart stored it back then. */
export async function openContext(
  options: TurnRunnerOptions,
  turn: RunningTurn,
  input: StartTurnInput,
): Promise<TurnContext> {
  const isResumed = turn.continuation?.saved !== undefined;
  const context = isResumed ? {} : await loadTurnContext(options, turn, input);
  Object.assign(turn, { graph: await options.chatMemory?.openGraph() });
  if (isResumed) return context;

  await leaveProject(options, turn.chatId, input.project);
  await storeRequest(options.store, turn, { input, context });
  return context;
}
