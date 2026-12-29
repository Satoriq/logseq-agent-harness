export {
  NATIVE_RAG_LEGACY_INDEX_KEY,
  NATIVE_RAG_LOCK,
  NATIVE_RAG_MANIFEST_KEY,
  NativeRag,
} from './native-rag/index.ts';
export type {
  NativeRagBuildProgress,
  NativeRagContext,
  NativeRagOptions,
  NativeRagResult,
  NativeRagSearchOptions,
} from './native-rag/index.ts';
export { NativeRagRefreshScheduler } from './native-rag/refresh-scheduler.ts';
export type { NativeRagRefreshSchedulerOptions } from './native-rag/refresh-scheduler.ts';
export { RagStoreConnection, startRagStoreConnection } from './native-rag/rag-store-client.ts';
export { NoteSearch } from './native-rag/note-search.ts';
export { pictureContent } from './native-rag/picture-notes.ts';
export { chatAnswerContent, noteContent } from './native-rag/past-chats.ts';
export type { PastChatParts } from './native-rag/past-chats.ts';
export {
  GEMMA_CHAT_ANSWERS_PROFILE,
  GEMMA_NOTES_PROFILE,
  GEMMA_PICTURES_PROFILE,
  QWEN_NOTES_PROFILE,
} from './native-rag/embedding-profiles.ts';
export type { EmbeddingProfile, MinScores } from './native-rag/embedding-profiles.ts';
export { NATIVE_RAG_QUERY_INSTRUCTION } from './native-rag/native-rag-constants.ts';
