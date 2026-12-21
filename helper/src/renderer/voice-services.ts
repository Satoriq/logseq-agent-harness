import { createSpeechSession, dictationPort } from '../../../plugin/src/app/browser-local/dictation.ts';
import type { VoiceChoice } from '../../../plugin/src/app/browser-local/dictation.ts';
import { GpuWorkerSlot } from '../../../plugin/src/app/browser-local/gpu-worker-slot.ts';
import { LocalModels } from '../../../plugin/src/app/browser-local/local-models.ts';
import type { DictationPort } from '../../../plugin/src/chat/dictation-button/types.ts';
import { DEFAULT_SPEECH_MODEL_ID, nativeSpeechModel } from '../../../plugin/src/engine/speech/speech-models.ts';
import type { SpeechModelSession } from '../../../plugin/src/engine/speech/speech-model-session.ts';
import { speechReleaseDelayForSetting } from '../../../plugin/src/settings/plugin-settings-schema/voice-settings.ts';
import { HELPER_WINDOW_TEXT } from './helper-renderer-constants.ts';

/**
 * Dictation in the helper's window, with the plugin's own speech code. The app has its own origin, so it keeps
 * its own copy of the voice model (installed from the self-check window), and uses the default voice model.
 */
export type VoiceServices = {
  localModels: LocalModels;
  dictation: DictationPort;
  modelId: string;
  modelLabel: string;
};

const VOICE: VoiceChoice = () => ({
  modelId: DEFAULT_SPEECH_MODEL_ID,
  releaseDelayMs: speechReleaseDelayForSetting(undefined),
});

export function createVoiceServices(): VoiceServices {
  const gpu = new GpuWorkerSlot();
  const session: SpeechModelSession = createSpeechSession(gpu, VOICE);
  const localModels = new LocalModels({
    unload: () => session.release(),
    onInstalledChange: () => undefined,
  });
  const modelId = VOICE().modelId;
  return {
    localModels,
    dictation: dictationPort({ session, localModels, voice: VOICE }, HELPER_WINDOW_TEXT.voiceNotInstalled),
    modelId,
    modelLabel: nativeSpeechModel(modelId)?.label ?? modelId,
  };
}
