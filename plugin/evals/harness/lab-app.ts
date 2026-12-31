import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { dataPaths } from '../../../orchestrator/src/configuration/orchestrator-configuration/index.ts';
import { ProjectConnections } from '../../../orchestrator/src/projects/project-connections.ts';
import type { ApprovalView } from '../../../core/src/contracts/approval.ts';
import { ORCHESTRATOR_EVENT } from '../../../core/src/contracts/orchestrator-events.ts';
import { TERMS_VERSION } from '../../../core/src/contracts/terms.ts';
import { APPS_CHAT_ID } from '../../../core/src/contracts/fixed-chats.ts';
import { readList, readRecord, readText } from '../../../core/src/shared/field-readers.ts';
import type { Data } from '../../../core/src/shared/field-readers.ts';
import type { EvalOrchestrator } from '../agent/eval-orchestrator.ts';
import { HARNESS_ERROR } from './harness-constants.ts';

const APP_NAME = 'codex';
const TOKEN_BYTES = 32;

/** A tool as the app sees it. */
export type AppTool = { name: string; isMarkedAsRead: boolean };

function readTool(value: unknown): AppTool {
  const { name, annotations } = readRecord(value);
  return { name: readText(name) ?? '', isMarkedAsRead: readRecord(annotations).readOnlyHint === true };
}

/** A program that is connected to the Orchestrator, such as Claude Desktop or Codex. It has no chat, only the tools. */
export class LabApp {
  readonly #orchestrator: EvalOrchestrator;
  readonly #token: string;
  #requests = 0;

  private constructor(orchestrator: EvalOrchestrator, token: string) {
    this.#orchestrator = orchestrator;
    this.#token = token;
  }

  /** Leaves the same mark as the command `connect codex`, but only in the folder of this Orchestrator. */
  static async connect(orchestrator: EvalOrchestrator): Promise<LabApp> {
    const token = randomBytes(TOKEN_BYTES).toString('hex');
    await writeFile(dataPaths(orchestrator.folder).mcpClients, JSON.stringify({ [APP_NAME]: token }));
    await orchestrator.saveSettings({ acceptedTerms: TERMS_VERSION });
    return new LabApp(orchestrator, token);
  }

  /** The app gets in with the key of one project, as Claude Code does in the folder of that project. */
  static async ofProject(orchestrator: EvalOrchestrator, project: string): Promise<LabApp> {
    const token = await new ProjectConnections(dataPaths(orchestrator.folder).projectConnections).token(
      project,
      'claude-code',
    );
    if (token === undefined) throw new Error(HARNESS_ERROR.notConnected);

    await orchestrator.saveSettings({ acceptedTerms: TERMS_VERSION });
    return new LabApp(orchestrator, token);
  }

  async #ask(method: string, params: Data = {}): Promise<Data> {
    this.#requests += 1;
    const response = await fetch(`${this.#orchestrator.address}/mcp`, {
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
    return this.#orchestrator.client.subscribe(APPS_CHAT_ID, 0, {
      onState: () => undefined,
      onEvent: (event) => {
        if (event.type === ORCHESTRATOR_EVENT.approvalRequest) onCard(event.data);
      },
    });
  }
}
