import { EXCLUDED_NOTE_PAGES } from '../../../../core/src/contracts/chat-memory.ts';
import type { Locality } from '../../../../core/src/policy/privacy-policy.ts';
import { RagChunker } from '../../../../core/src/rag/rag-chunker.ts';
import type { ReadToolDeps } from '../../../../core/src/tools/graph-read-contracts.ts';
import { sha256Hex } from './text-hash.ts';

/** One for each privacy view. */
export type PrivacyChunkers = Readonly<Record<Locality, RagChunker>>;

export function chunkersFor(dependencies: ReadToolDeps, withheldPages = EXCLUDED_NOTE_PAGES): PrivacyChunkers {
  const chunkerFor = (locality: Locality): RagChunker =>
    new RagChunker(dependencies, { withheldPages, hash: sha256Hex, locality });
  return { local: chunkerFor('local'), cloud: chunkerFor('cloud') };
}
