/** The panel's keyboard shortcuts. They work while the focus is in the panel, and can be changed on the plugin's settings page. */

import type { KeyAction } from '../../contracts/plugin-contracts';
import type { KeyMap, KeyPress } from './types';

const TAB_DIGIT = /^Digit([1-9])$/;

export const DEFAULT_TAB_MODIFIER = 'Cmd/Ctrl';
export const TAB_MODIFIERS = [
  DEFAULT_TAB_MODIFIER,
  'Meta',
  'Ctrl',
  'Alt',
  'Shift',
  'Meta+Ctrl',
  'Meta+Alt',
  'Meta+Shift',
  'Ctrl+Alt',
  'Ctrl+Shift',
  'Alt+Shift',
  'Meta+Ctrl+Alt',
  'Meta+Ctrl+Shift',
  'Meta+Alt+Shift',
  'Ctrl+Alt+Shift',
  'Meta+Ctrl+Alt+Shift',
];

export function chatTabNumber(event: KeyPress, modifier = DEFAULT_TAB_MODIFIER): number | null {
  const digit = TAB_DIGIT.exec(event.code)?.[1];
  if (!digit) return null;

  const held = [event.metaKey && 'Meta', event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift']
    .filter(Boolean)
    .join('+');
  const matches = modifier === DEFAULT_TAB_MODIFIER ? ['Meta', 'Ctrl'].includes(held) : held === modifier;
  return matches ? Number(digit) : null;
}

const SHORTCUT_KEY_CODE =
  /^(Key[A-Z]|Digit[0-9]|Arrow(Left|Right|Up|Down)|Bracket(Left|Right)|Comma|Period|Slash|Semicolon|Quote|Backquote|Minus|Equal)$/;
const SHORTCUT_SEPARATOR = /\s*\+\s*/;
const SINGLE_LETTER = /^[a-z]$/;
const SINGLE_DIGIT = /^[0-9]$/;

export type { KeyAction } from '../../contracts/plugin-contracts';
export type { KeyMap } from './types';

/** Kept for a shortcut you cleared: an empty setting means the default. */
const KEY_OFF = 'Off';

export const DEFAULT_KEYS: KeyMap = {
  newChat: 'Mod+KeyT',
  prevTab: 'Mod+KeyQ',
  nextTab: 'Mod+KeyE',
  closeTab: 'Mod+KeyW',
  microphone: 'Mod+KeyM',
};

/** By the key's place, not its letter, so ⌘Q is still ⌘Q on a Ukrainian layout. Null if it can't be a shortcut. */
export function keyName(keyPress: KeyPress): string | null {
  if (!SHORTCUT_KEY_CODE.test(keyPress.code)) {
    return null;
  }

  // Without one of these it would take over ordinary typing.
  if (!keyPress.metaKey && !keyPress.ctrlKey && !keyPress.altKey) return null;

  return [
    keyPress.metaKey || keyPress.ctrlKey ? 'Mod' : '',
    keyPress.altKey ? 'Alt' : '',
    keyPress.shiftKey ? 'Shift' : '',
    keyPress.code,
  ]
    .filter(Boolean)
    .join('+');
}

const MODIFIERS: Record<string, string> = {
  cmd: 'Mod',
  command: 'Mod',
  '⌘': 'Mod',
  mod: 'Mod',
  ctrl: 'Mod',
  control: 'Mod',
  alt: 'Alt',
  option: 'Alt',
  opt: 'Alt',
  '⌥': 'Alt',
  shift: 'Shift',
  '⇧': 'Shift',
};
const NAMED: Record<string, string> = {
  left: 'ArrowLeft',
  right: 'ArrowRight',
  up: 'ArrowUp',
  down: 'ArrowDown',
  '[': 'BracketLeft',
  ']': 'BracketRight',
  ',': 'Comma',
  '.': 'Period',
  '/': 'Slash',
  ';': 'Semicolon',
  "'": 'Quote',
  '`': 'Backquote',
  '-': 'Minus',
  '=': 'Equal',
};

function keyCode(key: string): string | undefined {
  if (SINGLE_LETTER.test(key)) return `Key${key.toUpperCase()}`;

  return SINGLE_DIGIT.test(key) ? `Digit${key}` : NAMED[key];
}

/** "Cmd+Shift+J", as written on the settings page. Null if that can't be a shortcut. */
export function parseKeyText(text: string): string | null {
  const words = text.trim().toLowerCase().split(SHORTCUT_SEPARATOR).filter(Boolean);
  const last = words.pop();
  if (!last) return null;

  const modifiers = new Set(words.map((word) => MODIFIERS[word]));
  if (modifiers.has(undefined) || (!modifiers.has('Mod') && !modifiers.has('Alt'))) return null;

  const code = keyCode(last);
  return code
    ? ['Mod', 'Alt', 'Shift']
        .filter((modifier) => modifiers.has(modifier))
        .concat(code)
        .join('+')
    : null;
}

export function actionFor(keyPress: KeyPress, keys: KeyMap): KeyAction | null {
  const keyNameValue = keyName(keyPress);
  return keyNameValue === null
    ? null
    : ((Object.keys(keys) as KeyAction[]).find((action) => keys[action] === keyNameValue) ?? null);
}

const NAME_BY_CODE: ReadonlyMap<string, string> = new Map(Object.entries(NAMED).map(([name, code]) => [code, name]));
const LETTER_OR_DIGIT_CODE = /^(?:Key|Digit)(.)$/;

/** "Mod+Shift+KeyJ" as "Command + Shift + J", with this system's name for the main key. */
export function readableKeyName(keyNameValue: string, isMac: boolean): string {
  const mainKey = isMac ? 'Command' : 'Control';
  return keyNameValue
    .split('+')
    .map((part) => (part === 'Mod' ? mainKey : readableKey(part)))
    .join(' + ');
}

function readableKey(code: string): string {
  const name = LETTER_OR_DIGIT_CODE.exec(code)?.[1] ?? NAME_BY_CODE.get(code) ?? code;
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

/** How a shortcut is kept in Logseq's settings: "Cmd+Shift+J", "Off", or nothing for the default. */
export function settingForKeyName(action: KeyAction, keyNameValue: string): string {
  if (keyNameValue === '') return KEY_OFF;
  if (keyNameValue === DEFAULT_KEYS[action]) return '';

  return keyNameValue
    .split('+')
    .map((part) => (part === 'Mod' ? 'Cmd' : readableKey(part)))
    .join('+');
}

/** What the settings hold. Anything that isn't a shortcut keeps its default; "Off" is a shortcut no key gives. */
export function cleanKeys(raw: Partial<Record<KeyAction, unknown>> | undefined): KeyMap {
  const keyMap = { ...DEFAULT_KEYS };

  for (const action of Object.keys(keyMap) as KeyAction[]) {
    const text = raw?.[action];

    if (text === KEY_OFF) {
      keyMap[action] = '';
      continue;
    }

    const key = typeof text === 'string' ? parseKeyText(text) : null;
    if (key) keyMap[action] = key;
  }

  return keyMap;
}
