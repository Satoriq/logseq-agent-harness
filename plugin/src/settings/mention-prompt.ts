import { PROMPT_CLASS, PROMPT_TEXT } from '../chat/mode-prompt-constants.ts';
import { MENTION_PROMPT } from '../../../core/src/contracts/mode-prompts.ts';
import { editPrompt } from '../chat/mode-prompt.ts';
import { createButton } from '../shared/dom/buttons.ts';
import { alwaysShown, watchSettingsSection } from './settings-section/index.ts';

/** The plugin owns this setting so the browser model can use it without an Orchestrator. */
export function watchMentionPrompt(doc: Document, read: () => string, write: (prompt: string) => void) {
  const section = watchSettingsSection({
    doc,
    headingKey: 'headingWorker',
    identity: alwaysShown,
    create: () => {
      const controller = new AbortController();
      const root = createButton(doc, {
        className: PROMPT_CLASS.edit,
        label: PROMPT_TEXT.edit,
        title: PROMPT_TEXT.mentionTitle,
        signal: controller.signal,
        onClick: () =>
          editPrompt(doc, {
            title: PROMPT_TEXT.mention,
            read: () => Promise.resolve(read()),
            save: (text) => {
              const aiPrompt = text === MENTION_PROMPT ? '' : text;
              // SettingsSync forwards the edit when the Orchestrator is connected.
              write(aiPrompt);
              return Promise.resolve();
            },
          }),
      });
      return { root, destroy: () => controller.abort() };
    },
  });
  return () => section.stop();
}
