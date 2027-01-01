import { SETTINGS_CLASS } from '../settings-section/settings-section-constants.ts';
import type { NativeModelPhase } from './types.ts';

export const NATIVE_MODEL_CLASS = {
  card: SETTINGS_CLASS.card,
  checklist: `${SETTINGS_CLASS.card} lsai-local-models`,
  hint: SETTINGS_CLASS.hint,
  credits: `${SETTINGS_CLASS.hint} lsai-local-model-credits`,
  steps: 'lsai-native-model-steps',
  step: 'lsai-native-model-step',
  stepActive: 'is-active',
  stepComplete: 'is-complete',
  status: 'lsai-native-model-status',
  actions: 'lsai-native-model-actions',
  primaryButton: SETTINGS_CLASS.mainButton,
  button: SETTINGS_CLASS.button,
  deleteButton: SETTINGS_CLASS.deleteButton,
  model: 'lsai-local-model',
  modelBox: SETTINGS_CLASS.checkbox,
  modelName: 'lsai-local-model-name',
  modelMeta: 'lsai-local-model-meta',
  modelStatus: 'lsai-local-model-status',
  modelActions: 'lsai-local-model-actions',
} as const;

export function localModelBoxId(modelId: string): string {
  return `lsai-local-model-${modelId.replace(/[^a-z0-9]+/giu, '-')}`;
}

export type NoteSearchStep = Exclude<NativeModelPhase, 'ready'>;

/** The note-search steps shown as "1. Load  2. Prepare  3. Build index". */
export const NOTE_SEARCH_STEPS: readonly NoteSearchStep[] = ['download', 'prepare', 'index'];

const NOTE_SEARCH_STEP_NAME: Record<NoteSearchStep, string> = {
  download: 'Load',
  prepare: 'Prepare',
  index: 'Build index',
};

export const BYTES_PER_GB = 1e9;
export const BYTES_PER_MB = 1e6;
export const PERCENT = 100;

export const NATIVE_MODEL_TEXT = {
  speechCredits:
    'Parakeet Ultra: by Moondream, from NVIDIA Parakeet TDT 0.6B v3; ONNX conversion by maaaaat and ryusei.io; CC BY 4.0. Cohere Transcribe 2 Nano: by Cohere; ONNX conversion by onnx-community; Apache 2.0.',
  noteSearchAbout:
    'Build the index once for each graph; after that it follows your edits. The model turns each block into a list of numbers, and notes with similar meaning get similar numbers. Pictures are included and take about 3 seconds each, once. The index stays in Logseq’s plugin storage on this computer (~/.logseq/storages/logseq-agent-harness) and holds no note text. A found note is read from the graph again and checked against your privacy rules before a model sees it.',
  step: (position: number, phase: NoteSearchStep) => `${position}. ${NOTE_SEARCH_STEP_NAME[phase]}`,
  working: {
    download: 'Loading embedding…',
    prepare: 'Preparing embedding…',
    index: 'Building the index…',
    ready: 'Building the index…',
  },
  rebuild: 'Rebuild the index',
  retry: 'Retry',
  build: 'Download EmbeddingGemma 2 & build the index',
  reinstall: 'Reinstall & rebuild',
  reinstallTitle:
    'Remove this plugin’s cached embedding files, download them again, then rebuild this graph’s search index.',
  gigabytes: (amount: number) => `${amount.toFixed(1)} GB`,
  megabytes: (amount: number) => `${amount} MB`,
  meta: (size: string, note: string) => `${size} · ${note}`,
  cancel: 'Cancel',
  keep: 'Keep',
  deleteFiles: (size: string) => `Delete ${size}`,
  downloading: (percent: number, size: string) => `Downloading… ${percent}% of ${size}`,
  deleting: 'Deleting…',
  confirmDelete: 'Delete its files? You can download it again later.',
  installed: 'Installed',
  partial: (size: string) => `Partly downloaded (${size}). Tick to finish.`,
} as const;
