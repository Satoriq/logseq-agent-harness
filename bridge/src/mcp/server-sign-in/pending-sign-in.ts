import { randomUUID } from 'node:crypto';
import type { McpSignIn, McpSignInProgress } from '../../../../core/src/contracts/mcp-servers.ts';
import { McpServerError } from '../server-connections/mcp-server-error.ts';
import { startBrowserSignIn } from './browser-sign-in.ts';
import { SIGN_IN_ERROR, SIGN_IN_LIMIT } from './server-sign-in-constants.ts';
import type { SavedSignIn, SignInRequest } from './types.ts';

export type SignInState = Pick<McpSignInProgress, 'state' | 'error'>;
type Attempt = SignInState & { id: string; controller: AbortController };

/** The one sign-in that waits for the user. A new one ends it: only one browser page can be the right one. */
export class PendingSignIn {
  #attempt: Attempt | null = null;

  /** `onSignedIn` saves the result. Its error is shown like one of the sign-in itself. */
  async start(request: SignInRequest, onSignedIn: (signIn: SavedSignIn) => Promise<void>): Promise<McpSignIn> {
    this.#attempt?.controller.abort(new McpServerError(SIGN_IN_ERROR.cancelled));
    const controller = new AbortController();
    const attempt: Attempt = { id: randomUUID(), controller, state: 'waiting' };
    this.#attempt = attempt;
    const timer = setTimeout(() => controller.abort(new McpServerError(SIGN_IN_ERROR.timeout)), SIGN_IN_LIMIT.waitMs);
    timer.unref();

    const end = (result: SignInState): void => {
      clearTimeout(timer);
      Object.assign(attempt, result);
      controller.abort(new McpServerError(SIGN_IN_ERROR.cancelled));
    };

    try {
      const { url, finished } = await startBrowserSignIn(request, controller.signal);
      controller.signal.throwIfAborted();
      finished
        .then(async (signIn) => {
          // Cancelled while the tokens were on their way: nothing of it is kept.
          controller.signal.throwIfAborted();
          await onSignedIn(signIn);
        })
        .then(
          () => end({ state: 'done' }),
          (error: unknown) => end({ state: 'failed', error: failureText(error) }),
        );
      return { id: attempt.id, url };
    } catch (error) {
      end({ state: 'failed', error: failureText(error) });
      throw error;
    }
  }

  /** Null for a sign-in that is not known any more. */
  progress(id: string): SignInState | null {
    if (this.#attempt?.id !== id) return null;

    const { state, error } = this.#attempt;
    return { state, ...(error === undefined ? {} : { error }) };
  }

  cancel(id: string): void {
    if (this.#attempt?.id === id) this.#attempt.controller.abort(new McpServerError(SIGN_IN_ERROR.cancelled));
  }
}

function failureText(error: unknown): string {
  return error instanceof McpServerError ? error.message : SIGN_IN_ERROR.exchange;
}
