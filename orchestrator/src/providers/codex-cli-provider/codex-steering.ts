import type { SteerResult, TurnRequest } from '../provider-types.ts';
import type { CliTurnProcess } from '../cli-turn-process.ts';
import { AppServerTurn } from './app-server.ts';
import { STEER_NEEDS_DEVELOPER_MODE } from './codex-cli-provider-constants.ts';

/** The running turns that `/steer` can reach, and those it can't because Windows refused the App Server's links. */
export class CodexSteering {
  readonly #live = new Map<string, { chatId: string; server: AppServerTurn }>();
  readonly #linkBlocked = new Set<string>();

  started({ mode, chatId, turnId }: TurnRequest, process: CliTurnProcess, isLinkBlocked: boolean): void {
    if (mode) return;

    if (process instanceof AppServerTurn) this.#live.set(turnId, { chatId, server: process });
    else if (isLinkBlocked) this.#linkBlocked.add(turnId);
  }

  ended(turnId: string): void {
    this.#live.delete(turnId);
    this.#linkBlocked.delete(turnId);
  }

  async steer(chatId: string, turnId: string, text: string): Promise<SteerResult> {
    if (this.#linkBlocked.has(turnId)) return { ok: false, reason: STEER_NEEDS_DEVELOPER_MODE };

    const live = this.#live.get(turnId);
    return { ok: live?.chatId === chatId && (await live.server.steer(text)) };
  }
}
