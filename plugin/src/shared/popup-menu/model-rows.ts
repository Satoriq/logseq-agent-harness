import type { ModelChoice, MenuRow } from './types';
import type { ModelInfo, ProviderInfo } from '../../contracts/plugin-contracts';
import { shortLabel } from '../../settings/plugin-settings-schema/index.ts';
import { POPUP_MENU_TEXT } from './popup-menu-constants.ts';
const CLI_PROVIDER_ID = /^(?:claude|codex)$/iu;

/** The source is a group label only; model choices stay in one picker. */
function modelSourceLabel(provider: ProviderInfo): string {
  if (provider.id === 'native-huggingface') return POPUP_MENU_TEXT.browserLocalSource;
  if (provider.id === 'ollama') return POPUP_MENU_TEXT.ollamaSource;
  if (CLI_PROVIDER_ID.test(provider.id)) return POPUP_MENU_TEXT.cliSource(shortLabel(provider));

  return POPUP_MENU_TEXT.orchestratorSource(shortLabel(provider));
}

export type ModelRowOptions = {
  current: ModelChoice | null;
  choose: (choice: ModelChoice) => void;
  installLocal?: () => void;
};

function installLocalRow(installLocal: () => void): MenuRow {
  return {
    kind: 'item',
    label: POPUP_MENU_TEXT.installLocal,
    value: 'install-local',
    name: 'settings',
    title: POPUP_MENU_TEXT.installLocalTitle,
    pick: installLocal,
  };
}

/** Older generations, which a CLI still lists. */
const OLD_CODEX_MODEL = /^(?:openai[/:])?(?:gpt|codex)[ -]?5(?!\d)/iu;
const OLD_CLAUDE_MODEL = /^(?:claude[ -])?(?:(?:opus|sonnet|haiku|fable)[ -])?4(?!\d)/iu;

export function menuModels(provider: ProviderInfo): ModelInfo[] {
  const id = provider.id.toLowerCase();
  if (!CLI_PROVIDER_ID.test(id)) return provider.models;

  // CLI aliases can expose the version only in their display name.
  const hidden = id === 'codex' ? OLD_CODEX_MODEL : OLD_CLAUDE_MODEL;

  return provider.models.filter((model) => !hidden.test(model.id) && !hidden.test(model.label));
}

export function modelRows(providers: ProviderInfo[], options: ModelRowOptions): MenuRow[] {
  const { current, choose, installLocal } = options;

  return providers.flatMap((provider): MenuRow[] => {
    const models = menuModels(provider);
    if (!models.length && CLI_PROVIDER_ID.test(provider.id)) return [];

    return [
      { kind: 'group', label: modelSourceLabel(provider) },
      ...(provider.id === 'native-huggingface' && provider.models.length === 0 && installLocal
        ? [installLocalRow(installLocal)]
        : []),
      ...models.map((model): MenuRow => ({
        kind: 'item',
        label: model.label,
        value: `${provider.id}/${model.id}`,
        on: current?.provider === provider.id && current.model === model.id,
        pick: () => choose({ provider: provider.id, model: model.id }),
      })),
    ];
  });
}
