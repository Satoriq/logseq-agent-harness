import type { PieceSize } from '../../engine/native-rag/note-pieces.ts';

export type NativeModelState = 'idle' | 'working' | 'ready' | 'error';
export type NativeModelPhase = 'download' | 'prepare' | 'index' | 'ready';
export type NativeModelTaskStatus = { state: NativeModelState; phase: NativeModelPhase; detail: string };
export type NativeModelStatus = { chat: NativeModelTaskStatus; rag: NativeModelTaskStatus };

/** One chat model in the install list. */
export type LocalModelInfo = { id: string; label: string; note: string; bytes: number };
/** Where a model is: not on this Mac, fully downloaded, or on its way in or out. */
export type LocalModelState =
  | { state: 'missing' | 'installed' | 'removing' }
  | { state: 'partial'; bytes: number }
  | { state: 'installing'; bytes: number }
  | { state: 'error'; detail: string };

/** Downloads and deletes models, and tells how far each one is. */
export type ModelInstaller = {
  subscribeModels: (listener: (states: ReadonlyMap<string, LocalModelState>) => void) => () => void;
  install: (id: string) => void;
  cancel: (id: string) => void;
  remove: (id: string) => void;
};

/** Builds this graph's note-search index, and tells how far it is. */
export type NoteSearchOptions = {
  subscribe: (listener: (status: NativeModelStatus) => void) => () => void;
  pieceSize: number | undefined;
  savePieceSize: (size: PieceSize) => void;
  buildRag: () => Promise<void>;
  reinstallRag: () => Promise<void>;
};

export type NativeModelSettingsOptions = ModelInstaller &
  NoteSearchOptions & {
    models: readonly LocalModelInfo[];
    /** The speech-to-text models behind the composer's mic. */
    speechModels: readonly LocalModelInfo[];
  };
