import { lexicalCard } from '../lexical.ts';
import {
  NATIVE_MODELS_HEADING_KEY,
  NOTE_SEARCH_HEADING_KEY,
  VOICE_SETTING_KEY,
} from '../plugin-settings-schema/index.ts';
import { alwaysShown, watchSettingsSection } from '../settings-section/index.ts';
import type { SettingsCard } from '../settings-section/index.ts';
import { ModelChecklist } from './model-checklist.ts';
import { NATIVE_MODEL_TEXT } from './native-model-settings-constants.ts';
import { NoteSearchCard } from './note-search-card.ts';
import type { NativeModelSettingsOptions } from './types.ts';

export type {
  LocalModelInfo,
  LocalModelState,
  NativeModelPhase,
  NativeModelSettingsOptions,
  NativeModelState,
  NativeModelStatus,
  NativeModelTaskStatus,
} from './types.ts';
export { formatBytes } from './native-model-status.ts';

/** Mounts what runs on this computer, each card below its own heading: chat models, note search, voice models. */
export function watchNativeModelSettings(doc: Document, options: NativeModelSettingsOptions): () => void {
  const cards: readonly [headingKey: string, create: () => SettingsCard][] = [
    [NATIVE_MODELS_HEADING_KEY, () => new ModelChecklist(doc, options, { models: options.models })],
    ['headingLexical', () => lexicalCard(doc)],
    [NOTE_SEARCH_HEADING_KEY, () => new NoteSearchCard(doc, options)],
    [
      VOICE_SETTING_KEY.heading,
      () =>
        new ModelChecklist(doc, options, { models: options.speechModels, credits: NATIVE_MODEL_TEXT.speechCredits }),
    ],
  ];
  const sections = cards.map(([headingKey, create]) =>
    watchSettingsSection({ doc, headingKey, identity: alwaysShown, create }),
  );

  return () => {
    for (const section of sections) section.stop();
  };
}
