import { RAG_CHUNK_FORMAT_VERSION } from '../../../../core/src/rag/rag-chunker.ts';
import { isRecord } from '../../../../core/src/shared/guards.ts';
import { parseJson } from '../../shared/json-utils.ts';
import { FIRST_EMBEDDING, QWEN_NOTES_PROFILE } from './embedding-profiles.ts';
import type { EmbeddingProfile } from './embedding-profiles.ts';
import { RAG_STORE_VERSION } from './vector-store.ts';

/** The saved description of a note-search index: which pages it covers and where their vectors are. */

const POSITIVE_INTEGER_KEY = /^[1-9][0-9]{0,15}$/u;

const SHARD_NAME_DIGITS = 4;

/** v1 kept every indexed chunk's text in one value; it is removed on the first newer build. */
export const NATIVE_RAG_LEGACY_INDEX_KEY = 'rag/qwen3-embedding-0.6b.json';

type IndexLocation = Pick<EmbeddingProfile, 'storagePrefix'>;

const storeDirectory = ({ storagePrefix }: IndexLocation): string => `${storagePrefix}v${RAG_STORE_VERSION}`;

export const manifestKey = (location: IndexLocation): string => `${storeDirectory(location)}/manifest.json`;

export const NATIVE_RAG_MANIFEST_KEY = manifestKey(QWEN_NOTES_PROFILE);

type PageRecord = { shard: number; policy: number; count: number };

export type Manifest = {
  version: typeof RAG_STORE_VERSION;
  model: string;
  chunkFormat: string;
  /** The profile's `embedding` when the last complete build finished. */
  embedding: number;
  /** The size of the extra pieces of long notes when the last complete build finished; 0 for none. */
  pieces: number;
  dims: number;
  complete: boolean;
  /** When the pass that last completed started; edits after it are picked up by the next build. */
  checkpoint: number;
  /** When the current (possibly interrupted) pass started. */
  passStartedAt: number | null;
  shards: number[];
  pages: Record<string, PageRecord>;
  updatedAt: number;
};

export function shardKey(location: IndexLocation, id: number): string {
  return `${storeDirectory(location)}/shard-${String(id).padStart(SHARD_NAME_DIGITS, '0')}.json`;
}

const isInteger = (value: unknown): value is number => Number.isSafeInteger(value);
const isCount = (value: unknown): value is number => isInteger(value) && value >= 0;

type ManifestFields = Pick<Manifest, 'model' | 'chunkFormat' | 'dims' | 'complete' | 'checkpoint' | 'shards'>;

function hasManifestFields(value: Record<string, unknown>): value is Record<string, unknown> & ManifestFields {
  return (
    value.version === RAG_STORE_VERSION &&
    typeof value.model === 'string' &&
    typeof value.chunkFormat === 'string' &&
    isCount(value.dims) &&
    typeof value.complete === 'boolean' &&
    isInteger(value.checkpoint) &&
    Array.isArray(value.shards) &&
    value.shards.every(isCount)
  );
}

/** The page table, or null when any entry is damaged. */
function parsePages(value: Record<string, unknown>): Record<string, PageRecord> | null {
  const pages: Record<string, PageRecord> = {};

  for (const [key, page] of Object.entries(value)) {
    if (!POSITIVE_INTEGER_KEY.test(key) || !isRecord(page)) return null;

    const { shard, policy, count } = page;
    if (!isInteger(shard) || typeof policy !== 'number' || !Number.isFinite(policy) || !isInteger(count)) return null;

    pages[key] = { shard, policy, count };
  }

  return pages;
}

export function parseManifest(raw: string): Manifest | null {
  const value = parseJson(raw);
  if (!isRecord(value) || !isRecord(value.pages) || !hasManifestFields(value)) return null;

  const pages = parsePages(value.pages);
  if (!pages) return null;

  return {
    version: RAG_STORE_VERSION,
    model: value.model,
    chunkFormat: value.chunkFormat,
    embedding: isInteger(value.embedding) ? value.embedding : FIRST_EMBEDDING,
    pieces: isCount(value.pieces) ? value.pieces : 0,
    dims: value.dims,
    complete: value.complete,
    checkpoint: value.checkpoint,
    passStartedAt: isInteger(value.passStartedAt) ? value.passStartedAt : null,
    shards: [...new Set(value.shards)],
    pages,
    updatedAt: isInteger(value.updatedAt) ? value.updatedAt : 0,
  };
}

/** A new index that covers nothing yet. */
export function emptyManifest(
  { model, embedding }: Pick<EmbeddingProfile, 'model' | 'embedding'>,
  now: number,
): Manifest {
  return {
    version: RAG_STORE_VERSION,
    model,
    chunkFormat: RAG_CHUNK_FORMAT_VERSION,
    embedding,
    pieces: 0,
    dims: 0,
    complete: false,
    checkpoint: 0,
    passStartedAt: null,
    shards: [],
    pages: {},
    updatedAt: now,
  };
}

/** An index from another model or chunk format is treated as absent; the next build replaces it. */
export function usableManifest(raw: string | undefined, model: string): Manifest | null {
  const manifest = raw === undefined ? null : parseManifest(raw);
  return manifest?.model === model && manifest.chunkFormat === RAG_CHUNK_FORMAT_VERSION ? manifest : null;
}
