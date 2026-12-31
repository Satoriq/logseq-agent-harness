import type { ModelChoice } from '../../shared/popup-menu/index.ts';
import type { Tab } from '../../workspace/tab-layout/index.ts';
import { ModelControls } from '../model-controls/index.ts';
import type { ChatDialogs } from './chat-dialogs.ts';
import { settingsMenuRows } from './composer-menus.ts';
import type { ViewDeps } from './types.ts';

export function createModelControls(
  tab: Tab,
  { services, callbacks }: ViewDeps,
  actions: {
    dialogs: () => ChatDialogs;
    pick: (choice: ModelChoice) => void;
    fast: (isOn: boolean) => void;
    prepare: () => void;
    tell: (message: string) => HTMLElement;
    ask: (question: string) => void;
  },
): ModelControls {
  const { doc, editor, prefs, providers } = services;
  return new ModelControls({
    doc,
    tab,
    isBrowserLocal: services.engine === 'plugin',
    providers,
    refreshModels: services.refreshModels,
    preferences: prefs.get,
    onPickModel: actions.pick,
    onFastChange: actions.fast,
    onChange: () => {
      callbacks.onChange();
      actions.prepare();
    },
    openPluginSettings: () => editor.openPluginSettings(),
    openEngineControls: () => actions.dialogs().openEngineControls(),
    openSearchSettings: () => actions.dialogs().openSearchSettings(),
    settingsMenu: () =>
      settingsMenuRows(actions.dialogs(), {
        ...{ editor, isBrowserLocal: services.engine === 'plugin', openRules: callbacks.openRules },
        ...{ tell: actions.tell, ask: actions.ask },
      }),
  });
}
