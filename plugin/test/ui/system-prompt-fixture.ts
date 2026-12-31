import type { SystemPromptId } from '../../../core/src/contracts/system-prompts';
import type { InstructionsState, SettingsState } from '../../src/contracts/plugin-contracts';
import { SystemPromptCard } from '../../src/settings/system-prompt-card/index';

export type SystemPromptFixture = {
  /** What the Orchestrator has saved. Undefined: an Orchestrator from before there was a choice. */
  chosen: SystemPromptId | undefined;
  saves: SystemPromptId[];
  isOnline: boolean;
  isEdited: boolean;
  /** The Orchestrator never answers. */
  isSilent: boolean;
  /** What the settings page showed the last time. */
  lastChosen: SystemPromptId | null;
};

/** The system prompt card over an Orchestrator that the test controls. */
export function openSystemPromptCard(start: Partial<SystemPromptFixture> = {}): SystemPromptFixture {
  const fixture: SystemPromptFixture = {
    chosen: 'companion',
    saves: [],
    isOnline: true,
    isEdited: false,
    isSilent: false,
    lastChosen: null,
    ...start,
  };

  const answer = async (): Promise<SettingsState> => {
    if (fixture.isSilent) await new Promise(() => undefined);
    if (!fixture.isOnline) throw new Error('Failed to fetch');
    return { systemPrompt: fixture.chosen } as SettingsState;
  };

  const card = new SystemPromptCard({
    doc: document,
    lastChosen: fixture.lastChosen,
    orchestrator: () => ({
      settings: answer,
      saveSystemPrompt: async (id) => {
        await answer();
        fixture.saves.push(id);
        fixture.chosen = id;
        return answer();
      },
      instructions: async () => {
        const { systemPrompt } = await answer();
        const rules = `Rules of ${systemPrompt}.\n${'A line of the prompt.\n'.repeat(200)}`;
        return { systemPrompt, rules, rulesEdited: fixture.isEdited } as InstructionsState;
      },
    }),
  });
  card.root.dataset.fixture = 'system-prompt-card';
  document.querySelector('[data-fixture="system-prompt-card"]')?.remove();
  document.body.append(card.root);
  return fixture;
}
