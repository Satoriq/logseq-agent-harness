import { globalShortcut } from 'electron';
import { acceleratorProblem } from '../../../core/src/contracts/helper-app.ts';
import type { HelperReport } from '../../../core/src/contracts/helper-app.ts';

import { HELPER_TEXT } from './helper-main-constants.ts';

const TAKEN = HELPER_TEXT.shortcutTaken;

/**
 * The shortcut that shows and hides the chat from any app. A combination the system or another app holds
 * fails to register; the Bridge hears why, and the panel shows it.
 */
export function registerShortcut(shortcut: string, onPress: () => void): HelperReport {
  globalShortcut.unregisterAll();
  if (shortcut === '') return { shortcut: 'none' };

  const problem = acceleratorProblem(shortcut, process.platform);
  if (problem) return { shortcut: 'failed', shortcutProblem: problem };

  try {
    return globalShortcut.register(shortcut, onPress)
      ? { shortcut: 'registered' }
      : { shortcut: 'failed', shortcutProblem: TAKEN };
  } catch (error) {
    return { shortcut: 'failed', shortcutProblem: error instanceof Error ? error.message : TAKEN };
  }
}
