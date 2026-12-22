import type { DictationPort } from '../../chat/dictation-button/types.ts';
import { SpeechModelSession } from '../../engine/speech/speech-model-session.ts';
import {
  speechModelIdForSetting,
  speechReleaseDelayForSetting,
} from '../../settings/plugin-settings-schema/voice-settings.ts';
import { createLogger } from '../../shared/logger.ts';
import type { GpuWorkerSlot } from './gpu-worker-slot.ts';
import type { LocalModels } from './local-models.ts';

const nativeLog = createLogger('native');

/** Which voice model the mic uses and how long it stays loaded, read each time it is needed. */
export type VoiceChoice = () => { modelId: string; releaseDelayMs: number | null };

/** The voice settings as the plugin settings store them. */
export function voiceChoiceFromSettings(
  read: () => { voiceInputModel?: string; voiceInputKeepFor?: string },
): VoiceChoice {
  return () => {
    const settings = read();
    return {
      modelId: speechModelIdForSetting(settings.voiceInputModel),
      releaseDelayMs: speechReleaseDelayForSetting(settings.voiceInputKeepFor),
    };
  };
}

/** The mic's model, as the settings pick it: loaded while you dictate, freed when the settings say. */
export function createSpeechSession(gpu: GpuWorkerSlot, voice: VoiceChoice): SpeechModelSession {
  return new SpeechModelSession({
    worker: gpu.get,
    model: () => voice().modelId,
    releaseDelayMs: () => voice().releaseDelayMs,
    onReleaseError: (error) => nativeLog.warn('could not release the speech model', error),
    onWorkerEmpty: (emptied) => gpu.releaseIdle(emptied),
  });
}

export type DictationParts = { session: SpeechModelSession; localModels: LocalModels; voice: VoiceChoice };

export function dictationPort(
  { session, localModels, voice }: DictationParts,
  notInstalledHint?: string,
): DictationPort {
  return {
    isInstalled: async () => {
      await localModels.refresh();
      return localModels.isInstalled(voice().modelId);
    },
    prepare: () => session.prepare(),
    transcribe: (samples) => session.transcribe(samples),
    cancel: () => session.scheduleRelease(),
    ...(notInstalledHint ? { notInstalledHint } : {}),
  };
}
