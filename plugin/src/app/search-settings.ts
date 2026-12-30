import { NATIVE_CHAT_MODELS } from '../engine/gpu/native-huggingface-runtime.ts';
import { NATIVE_SPEECH_MODELS } from '../engine/speech/speech-models.ts';
import { lexical } from '../engine/lexical/service.ts';
import { SdkGraphPort } from '../engine/sdk-graph/index.ts';
import type { IndexNotice } from '../settings/lexical.ts';
import type { NativeModelSettingsOptions } from '../settings/native-model-settings/types.ts';
import { createLogger } from '../shared/logger.ts';
import { type LocalModels, localModelInfo, localModelsBySize } from './browser-local/local-models.ts';
import type { NoteIndex } from './browser-local/note-index.ts';
import type { ModelStatusBoard } from './browser-local/model-status.ts';
import { activeGraphName, loadPrivacySnapshot, currentSettings } from './logseq-host.ts';

export function watchIndexVisibility(doc: Document, status: ModelStatusBoard, signal: AbortSignal) {
  const nativeLog = createLogger('native');
  doc.addEventListener(
    'visibilitychange',
    () => {
      const { state, detail } = status.current.rag;
      if (state === 'working') nativeLog.info('rag:visibility', { state: doc.visibilityState, detail });
    },
    { signal },
  );
}

export function startLexical(notice: IndexNotice) {
  lexical.start({
    status: (state) => notice.update(state),
    weights: () => logseq.settings?.bm25Weights,
    open: async () => {
      const graph = await activeGraphName();
      if (!graph) return null;

      const snapshot = await loadPrivacySnapshot(graph);
      const reader = new SdkGraphPort({ db: logseq.DB, graph });
      if (!(await reader.readiness()).supported) return null;

      return {
        reader,
        snapshot,
        current: async () =>
          (await activeGraphName()) === graph &&
          JSON.stringify(snapshot) === JSON.stringify(await loadPrivacySnapshot(graph)),
      };
    },
  });
}

export function modelSettingsOptions(
  status: ModelStatusBoard,
  localModels: LocalModels,
  noteIndex: NoteIndex,
): NativeModelSettingsOptions {
  return {
    subscribe: (listener) => status.subscribe(listener),
    models: localModelsBySize(NATIVE_CHAT_MODELS),
    speechModels: NATIVE_SPEECH_MODELS.map(localModelInfo),
    subscribeModels: (listener) => localModels.subscribe(listener),
    install: (id) => localModels.install(id),
    cancel: (id) => localModels.cancelInstall(id),
    remove: (id) => localModels.remove(id),
    pieceSize: currentSettings().ragPieceSize,
    savePieceSize: (ragPieceSize) => logseq.updateSettings({ ragPieceSize }),
    buildRag: () => noteIndex.build(),
    reinstallRag: () => noteIndex.reinstallModel(),
  };
}
