import { errorMessage } from '../../../../core/src/shared/errors.ts';
import type { EditorPort } from '../../contracts/plugin-contracts.ts';
import type { MenuRow } from '../../shared/popup-menu/index.ts';
import type { IconName } from '../../shared/icon-library/index.ts';
import type { ChatDialogs } from './chat-dialogs.ts';
import { CHAT_VIEW_TEXT, COMPOSER_TEXT, SETTINGS_ROW_TEXT } from './chat-view-constants.ts';

export type ChatMenuActions = {
  isBrowserLocal: boolean;
  isPreviewDisabled: boolean;
  /** There is no chat yet, or a reply is running. */
  isChatDisabled: boolean;
  preview: () => void;
  saveChat: () => void;
  reviewMemory: () => void;
};

/** The + menu's actions. A browser-local chat has only the preview. */
export function chatMenuRows(actions: ChatMenuActions): MenuRow[] {
  const preview: MenuRow = {
    kind: 'item',
    label: COMPOSER_TEXT.preview,
    name: 'page',
    disabled: actions.isPreviewDisabled,
    pick: actions.preview,
  };
  if (actions.isBrowserLocal) return [preview];

  return [
    preview,
    {
      kind: 'item',
      label: COMPOSER_TEXT.saveChat,
      name: 'save',
      title: COMPOSER_TEXT.saveChatTitle,
      disabled: actions.isChatDisabled,
      pick: actions.saveChat,
    },
    {
      kind: 'item',
      name: 'page',
      label: COMPOSER_TEXT.reviewMemory,
      title: COMPOSER_TEXT.reviewMemoryTitle,
      disabled: actions.isChatDisabled,
      pick: actions.reviewMemory,
    },
  ];
}

/** Opens the goals page, and tells the chat when Logseq could not. Undefined where there is no Logseq to open it. */
export function goalsOpener(
  { openGoals }: Pick<EditorPort, 'openGoals'>,
  tell: (message: string) => void,
): (() => void) | undefined {
  if (!openGoals) return undefined;

  return () =>
    void openGoals().catch((error: unknown) =>
      tell(COMPOSER_TEXT.goalsFailed(errorMessage(error, CHAT_VIEW_TEXT.unknownError))),
    );
}

type SettingsMenu = {
  editor: Pick<EditorPort, 'openPluginSettings' | 'openGoals'>;
  isBrowserLocal: boolean;
  openRules: () => void;
  /** Puts a question into the message box. */
  ask: (question: string) => void;
  tell: (message: string) => void;
};

/** What opens is in the user's graph or on this Mac. The browser-local engine has only the first two. */
export function settingsMenuRows(
  dialogs: Pick<ChatDialogs, 'openInstructions' | 'openPinnedAnswers' | 'openJournalSummaries'>,
  { editor, isBrowserLocal, openRules, ask, tell }: SettingsMenu,
): MenuRow[] {
  const openGoals = goalsOpener(editor, tell);
  const own = [
    menuItem('instructions', 'page', () => dialogs.openInstructions()),
    ...(openGoals ? [menuItem('goals', 'list', openGoals)] : []),
  ];
  if (isBrowserLocal) return own;

  return [
    ...own,
    menuItem('pinned', 'pin', () => dialogs.openPinnedAnswers(ask)),
    // The Logseq AI app may not start writing to the graph. It can't open the goals page either.
    ...(openGoals ? [menuItem('summaries', 'list', () => dialogs.openJournalSummaries())] : []),
    menuItem('plugin', 'settings', () => editor.openPluginSettings()),
    menuItem('rules', 'pencil', openRules),
  ];
}

function menuItem(value: keyof typeof SETTINGS_ROW_TEXT, name: IconName, pick: () => void): MenuRow {
  return { kind: 'item', ...SETTINGS_ROW_TEXT[value], value, name, pick };
}
