import { globalShortcut } from 'electron';
import { acceleratorProblem } from '../../../core/src/contracts/helper-app.ts';
import type { HelperReport, HelperSettings, ShortcutState } from '../../../core/src/contracts/helper-app.ts';

import { HELPER_TEXT } from './helper-main-constants.ts';

const TAKEN = HELPER_TEXT.shortcutTaken;

type Registration = { state: ShortcutState; problem?: string };

/** A combination the system or another app holds fails to register. */
function register(shortcut: string, onPress: () => void): Registration {
  if (shortcut === '') return { state: 'none' };

  const problem = acceleratorProblem(shortcut, process.platform);
  if (problem) return { state: 'failed', problem };

  try {
    return globalShortcut.register(shortcut, onPress) ? { state: 'registered' } : { state: 'failed', problem: TAKEN };
  } catch (error) {
    return { state: 'failed', problem: error instanceof Error ? error.message : TAKEN };
  }
}

export type ShortcutActions = { toggle: () => void; voice: () => void };

/**
 * The shortcuts that work in any app: one shows and hides the chat, one opens it with the mic on. The Orchestrator hears
 * why one fails, and the panel shows it.
 */
export function registerShortcuts(
  settings: Pick<HelperSettings, 'shortcut' | 'voiceShortcut'>,
  { toggle, voice }: ShortcutActions,
): HelperReport {
  globalShortcut.unregisterAll();
  const window = register(settings.shortcut, toggle);
  const microphone = register(settings.voiceShortcut, voice);
  return {
    shortcut: window.state,
    ...(window.problem === undefined ? {} : { shortcutProblem: window.problem }),
    voiceShortcut: microphone.state,
    ...(microphone.problem === undefined ? {} : { voiceShortcutProblem: microphone.problem }),
  };
}
