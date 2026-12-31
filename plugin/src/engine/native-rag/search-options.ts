import type { Locality } from '../../../../core/src/policy/privacy-policy.ts';
import type { RagSearchPurpose } from './native-rag-constants.ts';

/** How many notes, for which model's privacy view, and why (which minimum score applies). */
export type NativeRagSearchOptions = {
  limit?: number;
  locality?: Locality;
  purpose?: RagSearchPurpose;
  project?: string | undefined;
  /** What the user asked in this chat before, oldest first. A follow-up is also searched with it. */
  earlier?: readonly string[] | undefined;
};

/** What a browser-local chat says about a question. */
export type NativeRagContextOptions = Pick<NativeRagSearchOptions, 'project' | 'earlier'>;
