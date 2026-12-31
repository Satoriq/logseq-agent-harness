import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NativeRag } from '../../src/engine/native-rag.ts';
import { buildSearch, searchPartsFor } from '../eval-search.ts';
import type { SearchModelName } from '../eval-search.ts';
import { LogseqApp } from '../logseq-app.ts';
import { PRACTICE_GRAPH } from './practice-constants.ts';
import { copyPractice } from './practice-graph.ts';
import type { PracticePage } from './practice-notes.ts';

const INDEX_FOLDER = join(tmpdir(), 'logseq-ai-practice-index');

export type PracticeSearch = { rag: NativeRag; close: () => Promise<void> };

/**
 * The plugin's own search by meaning over the practice notes. All places share this one index of the notes at the
 * start: it only names blocks, and each Orchestrator reads their text from its own copy.
 */
export async function openPracticeSearch(
  template: string,
  pages: readonly PracticePage[],
  model: SearchModelName,
): Promise<PracticeSearch> {
  const app = await LogseqApp.connect();
  await rm(INDEX_FOLDER, { recursive: true, force: true });
  const root = await copyPractice(template, INDEX_FOLDER);
  const database = {
    datascriptQuery: async <Result>(query: string, ...inputs: unknown[]) =>
      (await root.query(PRACTICE_GRAPH, query, ...inputs)) as Result,
  };
  const parts = await searchPartsFor(app, { graphName: PRACTICE_GRAPH, database, model });

  const close = async (): Promise<void> => {
    await parts.vectors.close();
    app.close();
    await root.stopServer(PRACTICE_GRAPH);
    await rm(INDEX_FOLDER, { recursive: true, force: true });
  };

  try {
    const { rag } = await buildSearch(parts, pages);
    // Keeps the new vectors even when the chats are cut off.
    await parts.vectors.close();
    return { rag, close };
  } catch (error) {
    await close();
    throw error;
  }
}
