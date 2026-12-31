import type { SendInput } from '../../src/transport/orchestrator-client/index.ts';
import type { HarnessLab } from '../harness/harness-lab.ts';
import type { ToolCall } from '../harness/lab-chat.ts';
import { wholeText } from '../harness/model-request.ts';
import type { Reader } from './verdicts.ts';

/** The three who read notes through the Orchestrator: Claude in a chat, a model on this Mac in a chat, and another app. */

/** Calls the tools and returns what each one gives back, word for word. */
export type CallTools = (calls: readonly ToolCall[]) => Promise<string[]>;

/** The Orchestrator works on a few calls at the same time. With more of them, they only wait for each other. */
const CALLS_AT_ONCE = 8;

async function inPortions(calls: readonly ToolCall[], work: CallTools): Promise<string[]> {
  const results: string[] = [];

  for (let start = 0; start < calls.length; start += CALLS_AT_ONCE) {
    results.push(...(await work(calls.slice(start, start + CALLS_AT_ONCE))));
  }

  return results;
}

/**
 * Lets a reader work with its tools. The user of the chat lets no change through, and no banned word either: a card
 * about those lets through only what the user has picked.
 */
export async function withTools<Result>(
  lab: HarnessLab,
  reader: Reader,
  work: (call: CallTools) => Promise<Result>,
): Promise<Result> {
  if (reader === 'app') {
    const app = await lab.app();
    return work((calls) =>
      inPortions(calls, (portion) => Promise.all(portion.map(([tool, input]) => app.call(tool, input)))),
    );
  }

  const chat = await lab.chat(reader === 'local' ? 'local' : 'cloud');
  const turn = await chat.say();
  const result = await work((calls) =>
    inPortions(calls, (portion) => turn.callAll(portion, () => ({ answer: 'reject' }))),
  );
  await turn.end();
  return result;
}

/**
 * Everything that the model is sent with a message, before it does anything itself. The words of the message tell the
 * chats apart that are open at the same time.
 */
export async function sentWith(
  lab: HarnessLab,
  reader: Reader,
  { text, ...input }: Partial<SendInput> & { text: string },
): Promise<string> {
  const chat = await lab.chat(reader === 'local' ? 'local' : 'cloud');
  const turn = await chat.say(text, input);
  await turn.end();
  return wholeText(turn.first);
}
