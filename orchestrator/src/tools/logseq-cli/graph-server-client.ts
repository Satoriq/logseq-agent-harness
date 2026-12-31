import { Agent, request } from 'node:http';
import type { IncomingMessage } from 'node:http';
import { readRecord, readText } from '../../../../core/src/shared/field-readers.ts';
import { toBytes } from '../../../../core/src/shared/units.ts';
import { ednToTransit, transitToJson } from './graph-server-codec.ts';

/** Only this Mac. A server list that names another host is not used. */
export const GRAPH_SERVER_HOST = '127.0.0.1';
const INVOKE_PATH = '/v1/invoke';
/** Reads. The only other method the Orchestrator calls there is the one for approved changes (graph-server-batch.ts). */
const QUERY_METHOD = 'thread-api/q';
const MAX_ANSWER_BYTES = toBytes({ mebibytes: 32 });

export class GraphServerTimeout extends Error {}

export type GraphQuery = { query: string; inputs?: string | undefined };
export type GraphServerAddress = { repo: string; port: number };

/** Its own agent keeps the connection open, and never goes through a proxy. */
const connections = new Agent({ keepAlive: true });

/** Runs one query on Logseq's local graph server and returns the rows as `logseq query --output=json` has them. */
export async function queryGraphServer(
  { repo, port }: GraphServerAddress,
  { query, inputs }: GraphQuery,
  timeoutMs: number,
): Promise<unknown> {
  const inputValues = inputs === undefined ? [] : ednToTransit(inputs);
  if (!Array.isArray(inputValues)) throw new Error('query inputs must be a list');

  const argsTransit = JSON.stringify([repo, [ednToTransit(query), ...(inputValues as unknown[])]]);
  const answer = readRecord(
    JSON.parse(await invokeGraphServer(port, { method: QUERY_METHOD, argsTransit }, { timeoutMs })),
  );
  const result = readText(answer.resultTransit);
  if (answer.ok !== true || result === undefined) throw new Error('the graph server refused the query');

  return transitToJson(JSON.parse(result));
}

/** Sends one call and gives the text of the answer, whatever it says. */
export function invokeGraphServer(
  port: number,
  call: { method: string; argsTransit: string },
  { timeoutMs, isNewConnection = false }: { timeoutMs: number; isNewConnection?: boolean },
): Promise<string> {
  const body = JSON.stringify(call);
  return new Promise((resolve, reject) => {
    const options = {
      host: GRAPH_SERVER_HOST,
      port,
      path: INVOKE_PATH,
      method: 'POST',
      agent: isNewConnection ? false : connections,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    };
    const outgoing = request(options, (response) => {
      readAnswer(response).then(resolve, reject);
    });
    const timer = setTimeout(() => outgoing.destroy(new GraphServerTimeout('timed out')), timeoutMs);
    outgoing.on('error', reject);
    outgoing.on('close', () => clearTimeout(timer));
    outgoing.end(body);
  });
}

async function readAnswer(response: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;

  for await (const chunk of response as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_ANSWER_BYTES) throw new Error('the answer is too large');

    chunks.push(chunk);
  }

  return Buffer.concat(chunks).toString('utf8');
}
