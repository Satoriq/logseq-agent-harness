import type { Prefs } from '../../contracts/plugin-contracts.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { DOM_ATTRIBUTE, setAttributes, updateElement } from '../../shared/dom/element.ts';
import { icon } from '../../shared/icon-library/index.ts';
import { openMenu } from '../../shared/popup-menu/index.ts';
import type { MenuRow } from '../../shared/popup-menu/index.ts';
import { POPUP_MENU_ROLE } from '../../shared/popup-menu/popup-menu-constants.ts';
import { ACTIVITY_SETTINGS_TEXT, ACTIVITY_SWITCHES } from './activity-settings-constants.ts';
import { CHAT_ICON_SIZE_PX, CHAT_VIEW_CLASS, RUN_CLASS, STEPS_CLASS } from './chat-view-constants.ts';

export type ActivitySettingsOptions = {
  prefs: { get: () => Prefs; set: (preferences: Partial<Prefs>) => void };
  /** A switch changed: every open chat shows it at once. */
  onChange: () => void;
};

export function activitySettingsRows({ prefs, onChange }: ActivitySettingsOptions): MenuRow[] {
  const switches = ACTIVITY_SWITCHES.map(({ label, detail, isOn, change }): MenuRow => ({
    ...{ kind: 'item', label, detail, toggle: true, on: isOn(prefs.get()) },
    pick: () => {
      prefs.set(change(!isOn(prefs.get())));
      onChange();
    },
  }));
  return [{ kind: 'group', label: ACTIVITY_SETTINGS_TEXT.title }, ...switches];
}

/** Marks a chat with what its replies show; the styles hide the rest. */
export function markActivityPreferences(chatRoot: HTMLElement, preferences: Prefs): void {
  const { activityDetail, showThinking, showActions, showTokenUsage, showTurnInspector } = preferences;
  updateElement(chatRoot, {
    dataset: {
      inspector: String(showTurnInspector === true),
      thinking: String(showThinking !== false),
      actions: String(showActions !== false),
      tokenUsage: String(showTokenUsage !== false),
    },
  });

  // Finished replies no longer have a live RunView to update their disclosure buttons.
  for (const head of chatRoot.querySelectorAll<HTMLButtonElement>(`.${STEPS_CLASS.head}`)) {
    const steps = head.parentElement;
    const thoughts = showThinking !== false && steps?.querySelector(`.${STEPS_CLASS.thought}`);
    const actions = showActions !== false && steps?.querySelector(`.${STEPS_CLASS.group}:not([hidden])`);
    head.disabled = !thoughts && !actions;
  }

  chatRoot.classList.toggle(CHAT_VIEW_CLASS.detailedActivity, activityDetail === 'detailed');
}

/** The gear in the header of a reply's card. */
export function createActivitySettingsButton(doc: Document, options: ActivitySettingsOptions): HTMLButtonElement {
  const button = createButton(doc, {
    className: RUN_CLASS.settings,
    title: ACTIVITY_SETTINGS_TEXT.title,
    icon: icon(doc, 'settings', CHAT_ICON_SIZE_PX.runSettings),
    onClick: () => openMenu(button, activitySettingsRows(options)),
  });
  setAttributes(button, { [DOM_ATTRIBUTE.ariaHasPopup]: POPUP_MENU_ROLE.menu });
  return button;
}
