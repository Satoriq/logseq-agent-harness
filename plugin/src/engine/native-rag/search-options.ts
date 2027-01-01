import { MAX_FOUND_NOTES, SCORED_CANDIDATES } from '../../../../core/src/contracts/found-notes.ts';
import type { Locality } from '../../../../core/src/policy/privacy-policy.ts';
import type { RagSearchPurpose } from './native-rag-constants.ts';

/** Which saved chats a search may show. */
export type ChatFilter = {
  /** The block that starts the saved copy of the chat that asks. A chat never finds itself. */
  askingChat?: string | undefined;
  /** Only these chats, by the lower-case id of the block that each starts with. A search inside a project needs them. */
  projectChats?: readonly string[] | undefined;
};

/** How many notes, for which model's privacy view, and why (which minimum score applies). */
export type NativeRagSearchOptions = ChatFilter & {
  hybridWords?: number;
  hybridVectors?: number;
  bm25Cutoff?: number;
  gemmaCutoff?: number;
  rrfLimit?: number;
  rrf?: boolean;
  allowLexical?: boolean;
  limit?: number;
  /** How many pictures this search may add, when the chat has a number of its own. */
  pictures?: number;
  locality?: Locality;
  purpose?: RagSearchPurpose;
  project?: string | undefined;
  /** How many AI answers from saved chats this search may add. The Orchestrator picks from more by itself. */
  chatAnswers?: number;
  /** Looks in the saved chats too. */
  pastChats?: boolean;
};

/** Without a list of its chats, a search inside a project finds none, never those of the whole graph. */
export function mayFindChats(
  { pastChats, projectChats }: NativeRagSearchOptions,
  project: string | undefined,
): boolean {
  return pastChats === true && (project === undefined || projectChats !== undefined);
}

/** Scoped searches still honor the Gemma field. Pictures and chat answers keep their own limits. */
export function resultLimit({ limit, hybridVectors }: NativeRagSearchOptions, notes: boolean) {
  if (notes && hybridVectors !== undefined) return hybridVectors || Number.MAX_SAFE_INTEGER;

  return Math.min(Math.max(1, limit ?? MAX_FOUND_NOTES), SCORED_CANDIDATES);
}
