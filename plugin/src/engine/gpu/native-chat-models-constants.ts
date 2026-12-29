export type NativeChatModel = {
  id: string;
  label: string;
  revision: string;
  /** Qwen3.5 needs its dedicated multimodal loader; the rest use text-generation. */
  loader: 'qwen3_5' | 'text-generation';
  dtype: 'q4f16';
  /** True for Qwen3.5: its vision encoder reads attached images. */
  images: boolean;
  /** What it is good for and the RAM it takes, shown in the install list. */
  note: string;
};

/**
 * Browser-local models are deliberately curated rather than accepting an
 * arbitrary Hub id.  Each entry is an official ONNX Community export which
 * Transformers.js can run with WebGPU, and is pinned to a reviewed revision.
 * Raw Hugging Face/PyTorch repositories cannot run in this browser runtime.
 *
 * The first one is the default. RAM is macOS's footprint of Logseq's GPU process and renderer, over an idle Logseq.
 * Qwen3.5 0.8B was measured on an M2 (2026-12-29): 2.8 GB after a short chat, 7 GB after a long prompt and a
 * long reply. The other two are estimates from its overhead and from the note-search model of the same size as Qwen3 0.6B.
 */
export const NATIVE_CHAT_MODELS: readonly [NativeChatModel, ...NativeChatModel[]] = [
  {
    id: 'onnx-community/Qwen3.5-0.8B-ONNX',
    label: 'Qwen3.5 0.8B',
    revision: '8fe9dbe',
    loader: 'qwen3_5',
    dtype: 'q4f16',
    images: true,
    note: 'about 2.8 GB of RAM, more in long chats; the default; reads notes and images',
  },
  {
    id: 'onnx-community/Qwen3-0.6B-ONNX',
    label: 'Qwen3 0.6B · Fast',
    revision: '79346d370dfae34801d26993fda9ae2372900fd0',
    loader: 'text-generation',
    dtype: 'q4f16',
    images: false,
    note: 'about 3 GB of RAM (estimate); fastest; text only',
  },
  {
    id: 'onnx-community/Qwen3.5-2B-ONNX',
    label: 'Qwen3.5 2B · Larger',
    revision: '315216e893038beefcc6eba41ac168913dd0d879',
    loader: 'qwen3_5',
    dtype: 'q4f16',
    images: true,
    note: 'about 4.5 GB of RAM (estimate); better answers, slower; reads notes and images',
  },
] as const;

/** Models that were offered before. Their files can't be used any more, so they are deleted from the cache. */
export const RETIRED_CHAT_MODELS: readonly { id: string }[] = [
  { id: 'onnx-community/Qwen2.5-Coder-0.5B-Instruct' },
  { id: 'onnx-community/LFM2-1.2B-ONNX' },
];
