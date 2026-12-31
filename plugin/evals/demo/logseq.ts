import { rename } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import {
  invokeGraphServer,
  type GraphServerAddress,
} from '../../../orchestrator/src/tools/logseq-cli/graph-server-client.ts';
import { ednToTransit, transitToJson } from '../../../orchestrator/src/tools/logseq-cli/graph-server-codec.ts';
import { readRecord } from '../../../core/src/shared/field-readers.ts';
import { LogseqRoot } from '../practice/logseq-root.ts';
import { PRACTICE_GRAPH } from '../practice/practice-constants.ts';
import type { Probe } from './cases.ts';
import { DEPTH } from './ranking.ts';
import { score } from './score.ts';

const TIMEOUT = 60_000;
const INITIAL_WAIT = 1000;
const OPTIONS = ednToTransit('{:feature/enable-semantic-search? false :enable-snippet? false}');

async function call({ port, repo }: GraphServerAddress, method: string, ...args: unknown[]) {
  const argsTransit = JSON.stringify([repo, ...args]);
  const reply = readRecord(JSON.parse(await invokeGraphServer(port, { method, argsTransit }, { timeoutMs: TIMEOUT })));
  if (reply.ok !== true || typeof reply.resultTransit !== 'string') throw new Error(`Logseq failed ${method}`);

  return transitToJson(JSON.parse(reply.resultTransit));
}

// Logseq owns an exclusive lock. Ask its worker for the index version. A request
// during a build restarts it, so give each successive attempt twice as long.
async function buildIndex(server: GraphServerAddress) {
  const method = 'thread-api/search-build-blocks-indice-in-worker';
  await call(server, method, true);

  for (let delay = INITIAL_WAIT; delay < TIMEOUT; delay *= 2) {
    await wait(delay);
    const version = await call(server, method, false);
    if (typeof version === 'number' && version > 0) return;
    if (version !== 'started') throw new Error('Logseq search index unavailable');
  }

  throw new Error('Logseq search index never finished');
}

export function nativeIds(rows: unknown, allowed: ReadonlySet<string>) {
  if (!Array.isArray(rows)) throw new Error('Expected a Logseq search result list');

  const ids = new Set<string>();

  for (const row of rows) {
    const uuid = readRecord(row)['block/uuid'];
    if (typeof uuid !== 'string') throw new Error('Missing Logseq search UUID');
    if (allowed.has(uuid)) ids.add(uuid);
    if (ids.size === DEPTH) break;
  }

  return [...ids];
}

/** Called only on the stopped, disposable Demo copy. Keep the native search order. */
export async function logseqScores(folder: string, probes: Probe[], allowed: ReadonlySet<string>) {
  const root = new LogseqRoot(folder);
  const search = join(folder, 'graphs', PRACTICE_GRAPH, 'search');
  await rename(search, join(folder, 'previous-search'));

  try {
    const server = await root.serverOf(PRACTICE_GRAPH);
    await buildIndex(server);
    // Check the added incidents independently of the long questions that refer to them.
    // These identifier-only checks are excluded from the reported scores.
    const controls = probes.filter((probe) => probe.group === 'identifier');

    for (const probe of controls) {
      const code = probe.query.split(' ')[0];
      const rows = await call(server, 'thread-api/search-blocks', ednToTransit(JSON.stringify(code)), OPTIONS);
      const ids = nativeIds(rows, allowed);

      if (!probe.answers.flat().some((id) => ids.includes(id))) {
        throw new Error(`Logseq failed the identifier-only control for ${probe.id}`);
      }
    }

    console.log(controls.length, 'identifier-only controls passed');
    const scores = [];

    for (const probe of probes) {
      const rows = await call(server, 'thread-api/search-blocks', ednToTransit(JSON.stringify(probe.query)), OPTIONS);
      scores.push(score(probe, nativeIds(rows, allowed)));
    }

    return scores;
  } finally {
    await root.stopServer(PRACTICE_GRAPH);
  }
}
