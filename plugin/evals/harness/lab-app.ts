import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { dataPaths } from '../../../bridge/src/configuration/bridge-configuration/index.ts';
import { ProjectConnections } from '../../../bridge/src/projects/project-connections.ts';
import type { ApprovalView } from '../../../core/src/contracts/approval.ts';
import { BRIDGE_EVENT } from '../../../core/src/contracts/bridge-events.ts';
import { TERMS_VERSION } from '../../../core/src/contracts/terms.ts';
import { APPS_CHAT_ID } from '../../../core/src/contracts/fixed-chats.ts';
import { readList, readRecord, readText } from '../../../core/src/shared/field-readers.ts';
import type { Data } from '../../../core/src/shared/field-readers.ts';
import type { EvalBridge } from '../agent/eval-bridge.ts';
import { HARNESS_ERROR } from './harness-constants.ts';

const APP_NAME = 'codex';
const TOKEN_BYTES = 32;

/** A tool as the app sees it. */
export type AppTool = { name: string; isMarkedAsRead: boolean };

function readTool(value: unknown): AppTool {
  const { name, annotations } = readRecord(value);
  return { name: readText(name) ?? '', isMarkedAsRead: readRecord(annotations).readOnlyHint === true };
}

/** A program that is connected to the Bridge, such as Claude Desktop or Codex. It has no chat, only the tools. */
export class LabApp {
  readonly #bridge: EvalBridge;
  readonly #token: string;
  #requests = 0;

  private constructor(bridge: EvalBridge, token: string) {
    this.#bridge = bridge;
    this.#token = token;
  }

  /** Leaves the same mark as the command `connect codex`, but only in the folder of this Bridge. */
  static async connect(bridge: EvalBridge): Promise<LabApp> {
    const token = randomBytes(TOKEN_BYTES).toString('hex');
    await writeFile(dataPaths(bridge.folder).mcpClients, JSON.stringify({ [APP_NAME]: token }));
    await bridge.saveSettings({ acceptedTerms: TERMS_VERSION });
    return new LabApp(bridge, token);
  }

  /** The app gets in with the key of one project, as Claude Code does in the folder of that project. */
  static async ofProject(bridge: EvalBridge, project: string): Promise<LabApp> {
    const token = await new ProjectConnections(dataPaths(bridge.folder).projectConnections).token(
      project,
      'claude-code',
    );
    if (token === undefined) throw new Error(HARNESS_ERROR.notConnected);

    await bridge.saveSettings({ acceptedTerms: TERMS_VERSION });
    return new LabApp(bridge, token);
  }

  async #ask(method: string, params: Data = {}): Promise<Data> {
    this.#requests += 1;
    const response = await fetch(`${this.#bridge.address}/mcp`, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.#token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: this.#requests, method, params }),
    });
    return readRecord(readRecord(await response.json()).result);
  }

  /** What the app is told when it connects. */
  async instructions(): Promise<string> {
    return readText((await this.#ask('initialize')).instructions) ?? '';
  }

  async tools(): Promise<AppTool[]> {
    return readList((await this.#ask('tools/list')).tools).map(readTool);
  }

  /** Calls a tool. Returns what the app gets back, word for word. */
  async call(name: string, input: Data): Promise<string> {
    const { content } = await this.#ask('tools/call', { name, arguments: input });
    return readList(content)
      .map((part) => readText(readRecord(part).text) ?? '')
      .join('\n');
  }

  /** Shows the cards of the app in the panel, until the returned function is called. */
  watchCards(onCard: (view: ApprovalView) => void): () => void {
    return this.#bridge.client.subscribe(APPS_CHAT_ID, 0, {
      onState: () => undefined,
      onEvent: (event) => {
        if (event.type === BRIDGE_EVENT.approvalRequest) onCard(event.data);
      },
    });
  }
}
