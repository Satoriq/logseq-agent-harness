import { acceleratorProblem } from '../../../../core/src/contracts/helper-app.ts';
import type { RecordedKeys } from './index.ts';

const KEY_CODES = /^(?:Key|Digit)([A-Z0-9])$/u;

/** Electron's name for a key, by the `KeyboardEvent.code` of keys whose code is not already that name. */
const ELECTRON_KEYS: ReadonlyMap<string, string> = new Map([
  ['Minus', '-'],
  ['Equal', '='],
  ['BracketLeft', '['],
  ['BracketRight', ']'],
  ['Backslash', '\\'],
  ['Semicolon', ';'],
  ['Quote', "'"],
  ['Comma', ','],
  ['Period', '.'],
  ['Slash', '/'],
  ['Backquote', '`'],
  ['ArrowUp', 'Up'],
  ['ArrowDown', 'Down'],
  ['ArrowLeft', 'Left'],
  ['ArrowRight', 'Right'],
]);

/** Shortcuts that work in every program, in Electron's own form ("Command+Shift+Space"). */
export function recordedShortcut(event: KeyboardEvent, mac: boolean): string {
  const key = KEY_CODES.exec(event.code)?.[1] ?? ELECTRON_KEYS.get(event.code) ?? event.code;
  const meta = mac ? 'Command' : 'Super';
  return [event.metaKey && meta, event.ctrlKey && 'Control', event.altKey && 'Alt', event.shiftKey && 'Shift', key]
    .filter(Boolean)
    .join('+');
}

export function readGlobalShortcut(event: KeyboardEvent, mac: boolean): RecordedKeys {
  const shortcut = recordedShortcut(event, mac);
  const problem = acceleratorProblem(shortcut, mac ? 'darwin' : 'other');
  return problem === null ? { shortcut } : { problem };
}

export function readableGlobalShortcut(shortcut: string, mac: boolean): string {
  return shortcut
    .replace('CommandOrControl', mac ? 'Command' : 'Control')
    .split('+')
    .join(' + ');
}
