import type { KeyAction, Prefs } from '../../contracts/plugin-contracts.ts';
import { actionFor, chatTabNumber, cleanKeys } from '../../settings/keyboard-shortcuts/index.ts';
import { updateElement } from '../../shared/dom/element.ts';
import { MODAL_DIALOG_CLASS } from '../../shared/modal-dialog/modal-dialog-constants.ts';
import type { Sidebar } from './sidebar.ts';
import type { TabWorkspace } from './tab-workspace.ts';

const SINGLE_PRESS_ACTIONS: readonly KeyAction[] = ['microphone', 'closeTab', 'newChat'];
const KEYBOARD_EVENT_TYPES = ['keydown', 'keyup', 'keypress'] as const;

export type PanelKeysOptions = {
  panelRoot: HTMLElement;
  signal: AbortSignal;
  /** Your shortcuts as saved; read for each key, so a change works at once. */
  preferences: () => Prefs;
  /** False while something is open that the tabs wait for. */
  canRun: () => boolean;
  run: (action: KeyAction | number) => void;
  /** Applies the waiting card. False if there is none. */
  applyCard: () => boolean;
};

/** What the tab shortcuts act on. */
export type ShortcutTargets = {
  workspace: Pick<TabWorkspace, 'newTab' | 'focusedView' | 'closeFocused' | 'cycle' | 'showTabAt'>;
  sidebar: Pick<Sidebar, 'closeIfNarrow'>;
};

export function runPanelShortcut(action: KeyAction | number, { workspace, sidebar }: ShortcutTargets): void {
  if (typeof action === 'number') {
    workspace.showTabAt(action - 1);
    sidebar.closeIfNarrow();
    return;
  }

  const shortcuts: Record<KeyAction, () => void> = {
    newChat: () => {
      workspace.newTab();
      sidebar.closeIfNarrow();
    },
    microphone: () => void workspace.focusedView?.toggleMicrophone(),
    closeTab: () => workspace.closeFocused(),
    nextTab: () => workspace.cycle(1),
    prevTab: () => workspace.cycle(-1),
  };
  shortcuts[action]();
}

function claim(event: KeyboardEvent): void {
  event.preventDefault();
  event.stopPropagation();
}

// Distinguish our native-action guard from a shortcut already handled elsewhere.
const guarded = new WeakSet<KeyboardEvent>();

function isCloseOrQuit(event: KeyboardEvent): boolean {
  return (
    (event.metaKey || event.ctrlKey) &&
    !event.altKey &&
    !event.shiftKey &&
    (event.code === 'KeyW' || event.code === 'KeyQ')
  );
}

/** Lives as long as the Logseq plugin, including before the panel first opens.
 * Cancel the window action but let the focused plugin receive the event. */
export function protectLogseqWindow(doc: Document, signal: AbortSignal): void {
  doc.defaultView?.addEventListener(
    'keydown',
    (event) => {
      if (!isCloseOrQuit(event) || event.defaultPrevented) return;

      guarded.add(event);
      event.preventDefault();
    },
    { capture: true, signal },
  );
}

function panelAction(event: KeyboardEvent, panelRoot: HTMLElement, preferences: PanelKeysOptions['preferences']) {
  if (!hasShortcutModifier(event)) return;

  const { keys, numberedChatTabs, chatTabModifier } = preferences();
  const action = actionFor(event, cleanKeys(keys)) ?? (numberedChatTabs ? chatTabNumber(event, chatTabModifier) : null);
  if ((!action && !isCloseOrQuit(event)) || !panelRoot.getClientRects().length) return;

  const alreadyHandled = event.defaultPrevented && !guarded.has(event);
  event.preventDefault();
  event.stopImmediatePropagation();
  if (event.type !== 'keydown' || alreadyHandled) return;

  return action;
}

/** Only the focused chat owns its shortcuts. */
export function catchPanelKeys({ panelRoot, signal, preferences, canRun, run, applyCard }: PanelKeysOptions): void {
  const doc = panelRoot.ownerDocument;
  updateElement(panelRoot, { tabIndex: -1 });
  const hasDialog = () => panelRoot.querySelector(`.${MODAL_DIALOG_CLASS.wrapper}:not([inert])`);

  const ownsFocus = () => doc.hasFocus() && panelRoot.contains(doc.activeElement);

  const handleShortcut = (event: KeyboardEvent): void => {
    if (!event.composedPath().includes(panelRoot)) return;

    const action = panelAction(event, panelRoot, preferences);
    if (!action || event.isComposing || !ownsFocus()) return;
    if (event.repeat && (typeof action === 'number' || SINGLE_PRESS_ACTIONS.includes(action))) return;

    // A dialog may have temporarily lost its own focused control.
    if (!hasDialog() && canRun()) run(action);
  };

  for (const type of KEYBOARD_EVENT_TYPES) {
    doc.defaultView?.addEventListener(type, handleShortcut, { capture: true, signal });
  }

  // ⌘↩ answers a waiting card, before the chat input takes it for Send.
  panelRoot.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !hasDialog() && applyCard()) claim(event);
    },
    { capture: true, signal },
  );

  // Typing in the panel must not trigger Logseq's keyboard shortcuts.
  for (const type of KEYBOARD_EVENT_TYPES) {
    panelRoot.addEventListener(type, (event) => event.stopPropagation(), { signal });
  }
}

function hasShortcutModifier(event: KeyboardEvent) {
  return event.metaKey || event.ctrlKey || event.altKey || (event.shiftKey && event.code.startsWith('Digit'));
}
