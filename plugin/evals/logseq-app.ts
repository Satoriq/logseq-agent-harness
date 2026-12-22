import { dirname } from 'node:path';
import { isRecord } from '../../core/src/shared/guards.ts';
import type { SdkDatabase } from '../../core/src/graph/sdk-graph-port.ts';
import {
  DEVTOOLS_TARGETS_URL,
  EVAL_ERROR,
  EVAL_GRAPHS,
  GRAPH_NAME_PREFIX,
  PLUGIN_FRAME_ID,
} from './evals-constants.ts';

type DevtoolsTarget = { type: string; webSocketDebuggerUrl: string };
type DevtoolsAnswer = {
  id: number;
  error?: { message: string };
  result?: { result?: { value?: unknown }; exceptionDetails?: { text: string; exception?: { description?: string } } };
};

export type GraphPlace = { name: string; dataFolder: string };

const PLUGIN_WINDOW = `document.getElementById(${JSON.stringify(PLUGIN_FRAME_ID)}).contentWindow`;

function problemIn({ error, result }: DevtoolsAnswer): string | undefined {
  const details = result?.exceptionDetails;
  return error?.message ?? details?.exception?.description ?? details?.text;
}

function answerValue(answer: DevtoolsAnswer): unknown {
  const problem = problemIn(answer);
  if (problem !== undefined) throw new Error(`Logseq: ${problem}`);

  return answer.result?.result?.value;
}

/** Calls the plugin API of a running Logseq through its DevTools port, exactly as the plugin itself does. */
export class LogseqApp {
  readonly #socket: WebSocket;
  readonly #waiting = new Map<number, (answer: DevtoolsAnswer) => void>();
  #lastId = 0;

  private constructor(socket: WebSocket) {
    this.#socket = socket;
    socket.addEventListener('message', ({ data }) => {
      const answer = JSON.parse(String(data)) as DevtoolsAnswer;
      this.#waiting.get(answer.id)?.(answer);
      this.#waiting.delete(answer.id);
    });
  }

  static async connect(): Promise<LogseqApp> {
    const targets = await fetch(DEVTOOLS_TARGETS_URL)
      .then((response) => response.json() as Promise<DevtoolsTarget[]>)
      .catch(() => []);
    const url = targets.find(({ type }) => type === 'page')?.webSocketDebuggerUrl;
    if (url === undefined) throw new Error(EVAL_ERROR.noDevtools);

    const socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', () => reject(new Error(EVAL_ERROR.noDevtools)), { once: true });
    });
    const app = new LogseqApp(socket);

    if (!(await app.evaluate(`Boolean(${PLUGIN_WINDOW}?.logseq)`).catch(() => false))) {
      app.close();
      throw new Error(EVAL_ERROR.noPlugin);
    }

    return app;
  }

  /** Runs code in Logseq. `pluginWindow` is the plugin's window there. */
  async evaluate(code: string): Promise<unknown> {
    const id = ++this.#lastId;
    const answer = new Promise<DevtoolsAnswer>((resolve) => this.#waiting.set(id, resolve));
    const expression = `(async () => { const pluginWindow = ${PLUGIN_WINDOW}; return (${code}); })()`;
    const params = { expression, awaitPromise: true, returnByValue: true };
    this.#socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params }));
    return answerValue(await answer);
  }

  /** Calls one method of the plugin API, such as `Editor.insertBlock`. */
  call(method: string, ...inputs: unknown[]): Promise<unknown> {
    return this.evaluate(`pluginWindow.logseq.${method}(...${JSON.stringify(inputs)})`);
  }

  get database(): SdkDatabase {
    return {
      datascriptQuery: async <Result>(query: string, ...inputs: unknown[]) =>
        (await this.call('DB.datascriptQuery', query, ...inputs)) as Result,
    };
  }

  /** The open graph's name. Throws for a graph that is not meant for example notes. */
  async evalGraph(): Promise<string> {
    return (await this.evalGraphPlace()).name;
  }

  /** The open graph's name, and the data folder of this copy of Logseq, which the `logseq` command needs. */
  async evalGraphPlace(): Promise<GraphPlace> {
    const graph = await this.call('App.getCurrentGraph');
    const { name: fullName = '', path = '' } = isRecord(graph) ? graph : {};
    const name = String(fullName).replace(GRAPH_NAME_PREFIX, '');

    if (!EVAL_GRAPHS.includes(name)) {
      throw new Error(`The open graph is "${name}". The example notes only go into: ${EVAL_GRAPHS.join(', ')}.`);
    }

    // The path is <data folder>/graphs/<name>.
    return { name, dataFolder: dirname(dirname(String(path))) };
  }

  close(): void {
    this.#socket.close();
  }
}
