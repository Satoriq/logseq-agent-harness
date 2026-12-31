import { labels } from './font-properties-constants.ts';
import type { Appearance } from '../../contracts/plugin-contracts';
import { APPEARANCE_ATTRIBUTE, APPEARANCE_VARIABLE } from './appearance-settings-constants.ts';
import type { AppearanceInput } from './types';

const CSS_UNSAFE_CHARACTER = /[;{}<>]/;
const HEX_COLOR = /^#[0-9a-f]{3,8}$/i;

const MAX_FONT_NAME_CHARS = 160;
const FONT_SIZE_PX = { min: 10, max: 32 } as const;
/** Font sizes keep one decimal. */
const FONT_SIZE_STEPS_PER_PX = 10;

/** Empty colour and font strings mean "use the carefully tuned built-in theme". */
export const DEFAULT_APPEARANCE: Appearance = {
  fontFamily: '',
  fontSize: 14,
  lightBackground: '',
  lightText: '',
  darkBackground: '',
  darkText: '',
};

export const APPEARANCE_KEYS = [
  'appearanceFont',
  'appearanceSize',
  'appearanceFloatingFont',
  'appearanceFloatingSize',
  'appearanceFloatingLabelSize',
  'appearanceAppSize',
  'appearanceAppLabelSize',
  'appearanceLightBackground',
  'appearanceLightText',
  'appearanceDarkBackground',
  'appearanceDarkText',
] as const;

function normalizeFont(value: unknown): string {
  if (typeof value !== 'string') return '';

  const name = value.trim();
  // This is passed through CSSStyleDeclaration, never injected into a stylesheet. Keep it a font
  // family or stack nevertheless, so a pasted declaration cannot affect other panel styles.
  return name.length <= MAX_FONT_NAME_CHARS && !CSS_UNSAFE_CHARACTER.test(name) ? name : '';
}

function normalizeSize(value: unknown): number {
  const typedSize = typeof value === 'string' ? Number(value.trim()) : value;
  const parsedSize = typeof typedSize === 'number' ? typedSize : Number.NaN;
  return Number.isFinite(parsedSize) && parsedSize >= FONT_SIZE_PX.min && parsedSize <= FONT_SIZE_PX.max
    ? Math.round(parsedSize * FONT_SIZE_STEPS_PER_PX) / FONT_SIZE_STEPS_PER_PX
    : DEFAULT_APPEARANCE.fontSize;
}

const MAX_LABEL_SIZE = 18;

function normalizeColor(value: unknown): string {
  if (typeof value !== 'string') return '';

  const trimmedValue = value.trim();
  return HEX_COLOR.test(trimmedValue) ? trimmedValue : '';
}

/** Normalizes settings input so an invalid colour or size safely falls back to the theme. */
export function cleanAppearance(raw: AppearanceInput): Appearance {
  const floatingFont = normalizeFont(raw.floatingFont);
  return {
    ...(floatingFont ? { floatingFont } : {}),
    ...(raw.floatingSize ? { floatingSize: normalizeSize(raw.floatingSize) } : {}),
    ...(raw.floatingLabelSize
      ? { floatingLabelSize: Math.min(MAX_LABEL_SIZE, normalizeSize(raw.floatingLabelSize)) }
      : {}),
    ...(raw.appSize ? { appSize: normalizeSize(raw.appSize) } : {}),
    ...(raw.appLabelSize ? { appLabelSize: Math.min(MAX_LABEL_SIZE, normalizeSize(raw.appLabelSize)) } : {}),
    fontFamily: normalizeFont(raw.fontFamily),
    fontSize: normalizeSize(raw.fontSize),
    lightBackground: normalizeColor(raw.lightBackground),
    lightText: normalizeColor(raw.lightText),
    darkBackground: normalizeColor(raw.darkBackground),
    darkText: normalizeColor(raw.darkText),
  };
}

export type AppearanceSettings = Record<(typeof APPEARANCE_KEYS)[number], string>;

/** The strings Logseq's settings form reads and writes. */
export function appearanceSettings(value: Appearance): AppearanceSettings {
  return {
    appearanceFloatingFont: value.floatingFont ?? '',
    appearanceFloatingSize: String(value.floatingSize ?? ''),
    appearanceFloatingLabelSize: String(value.floatingLabelSize ?? ''),
    appearanceAppSize: String(value.appSize ?? ''),
    appearanceAppLabelSize: String(value.appLabelSize ?? ''),
    appearanceFont: value.fontFamily,
    appearanceSize: String(value.fontSize),
    appearanceLightBackground: value.lightBackground,
    appearanceLightText: value.lightText,
    appearanceDarkBackground: value.darkBackground,
    appearanceDarkText: value.darkText,
  };
}

/** Reads the form's strings back; what the form left out falls back to the theme. */
export function appearanceFromSettings(settings: Partial<AppearanceSettings>): Appearance {
  return cleanAppearance({
    floatingFont: settings.appearanceFloatingFont,
    floatingSize: settings.appearanceFloatingSize,
    floatingLabelSize: settings.appearanceFloatingLabelSize,
    appSize: settings.appearanceAppSize,
    appLabelSize: settings.appearanceAppLabelSize,
    fontFamily: settings.appearanceFont,
    fontSize: settings.appearanceSize,
    lightBackground: settings.appearanceLightBackground,
    lightText: settings.appearanceLightText,
    darkBackground: settings.appearanceDarkBackground,
    darkText: settings.appearanceDarkText,
  });
}

/** Apply appearance to one mounted panel without touching Logseq outside it. */
export function applyAppearance(root: HTMLElement, value: Appearance): void {
  const prop = (name: string, propertyValue: string): void => {
    if (propertyValue) root.style.setProperty(name, propertyValue);
    else root.style.removeProperty(name);
  };

  prop(labels.floatingFont, value.floatingFont ?? '');
  prop(labels.floatingSize, value.floatingSize ? `${value.floatingSize}px` : '');
  prop(labels.floatingLabel, value.floatingLabelSize ? `${value.floatingLabelSize}px` : '');
  prop(labels.appSize, value.appSize ? `${value.appSize}px` : '');
  prop(labels.appLabel, value.appLabelSize ? `${value.appLabelSize}px` : '');
  prop(APPEARANCE_VARIABLE.fontFamily, value.fontFamily);
  root.style.setProperty(APPEARANCE_VARIABLE.fontSize, `${value.fontSize}px`);
  prop(APPEARANCE_VARIABLE.lightBackground, value.lightBackground);
  prop(APPEARANCE_VARIABLE.lightText, value.lightText);
  prop(APPEARANCE_VARIABLE.darkBackground, value.darkBackground);
  prop(APPEARANCE_VARIABLE.darkText, value.darkText);
  root.toggleAttribute(APPEARANCE_ATTRIBUTE.lightBackground, value.lightBackground !== '');
  root.toggleAttribute(APPEARANCE_ATTRIBUTE.lightText, value.lightText !== '');
  root.toggleAttribute(APPEARANCE_ATTRIBUTE.darkBackground, value.darkBackground !== '');
  root.toggleAttribute(APPEARANCE_ATTRIBUTE.darkText, value.darkText !== '');
}
