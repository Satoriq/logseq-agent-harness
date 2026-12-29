export type NativeRagResult = { uuid: string; ordinal: number; label: string; text: string; score: number };

export type NativeRagContext = {
  text: string;
  sources: readonly { uuid: string; label: string }[];
  /** Most relevant first, so a prompt-size fit can drop the least relevant passage first. */
  passages: readonly { uuid: string; label: string; text: string }[];
};

export type NativeRagBuildProgress =
  | {
      phase: 'indexing';
      scanned: number;
      pages: number;
      totalPages: number;
      embedded: number;
      reused: number;
      chunks: number;
    }
  | { phase: 'saving'; pages: number; totalPages: number };
