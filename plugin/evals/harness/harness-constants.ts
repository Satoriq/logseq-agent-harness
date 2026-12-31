import { MS_PER_SECOND } from '../../../core/src/shared/units.ts';

/** What Claude's servers send at the start of a piece of text. */
export const EMPTY_TEXT_BLOCK = { type: 'text', text: '' } as const;
/** Requests without tools are not the chat: Claude Code asks for a title, or the Orchestrator for a summary. */
export const SIDE_TEXT = 'ok';

/** What the servers say when they have too much to do. Claude Code then tries again. */
export const OVERLOADED = { status: 529, type: 'overloaded_error', message: 'Overloaded' } as const;
export const BAD_REQUEST = {
  status: 400,
  type: 'invalid_request_error',
  message: 'This request is not valid',
} as const;

/** The local model of the lab. Its window is large, so that no answer of a tool is cut off. */
export const LOCAL_MODEL = 'scripted:latest';
/** Models that Ollama lists next to its own, but runs on a server: by the name, and by the address with it. */
export const FAR_MODELS: readonly string[] = ['scripted:cloud', 'renamed:latest'];
export const FAR_SERVER = 'https://ollama.com:443';
export const LOCAL_WINDOW_TOKENS = 262_144;

/** Who answers in a chat, and how that program names the tools of the Orchestrator. */
export const ENGINE = {
  cloud: { choice: { provider: 'claude', model: 'sonnet', effort: 'auto' }, toolPrefix: 'mcp__lsq__' },
  local: { choice: { provider: 'ollama', model: LOCAL_MODEL, effort: 'auto' }, toolPrefix: '' },
} as const;
export type EngineName = keyof typeof ENGINE;

export const HARNESS_GROUP = {
  changes: 'changes',
  writing: 'writing',
  reads: 'reads',
  privacy: 'privacy',
  prompt: 'prompt',
  recovery: 'recovery',
  context: 'context',
  speed: 'speed',
  apps: 'apps',
} as const;

/** Labs that are open at the same time. With more than the usual number, a laptop is no faster, only busier. */
export const USUAL_LABS = 4;
export const MAX_LABS = 6;
/** How long one check may take. */
export const CHECK_TIMEOUT_MS = 120_000;
export const LONG_CHECK_TIMEOUT_MS = 360_000;

/** What the scripted model says when a check needs no special words. */
export const LAB_TEXT = { ask: 'Please do it.', done: 'Done.', chat: 'A check' } as const;

export const HARNESS_TEXT = { holds: 'ok', fails: 'NO', noResult: 'no result' } as const;

export const HARNESS_ERROR = {
  busy: 'the computer was so busy that a tool took more than a minute',
  endedEarly: 'the answer ended before the model was asked again',
  tooLong: (limitMs: number) => `nothing more happened within ${limitMs / MS_PER_SECOND} seconds`,
  noCheck: 'No check has this group or id.',
  notConnected: 'the project gave the app no key',
  places: `--places is a number from 1 to ${MAX_LABS}`,
  noKey: (key: string) => `A check names ^${key}, which no block has`,
} as const;
