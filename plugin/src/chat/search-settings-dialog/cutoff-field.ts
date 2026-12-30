import { isSearchCutoff } from '../../../../core/src/contracts/search-settings.ts';
import { listen } from '../../shared/dom/events.ts';
import { settingsField, settingsInput } from '../settings-field.ts';
import type { SearchFieldContext } from './search-fields.ts';
import {
  CUTOFF_FIELDS,
  SEARCH_SETTINGS_TEXT,
  MAX_NUMBER_CHARACTERS,
  SEARCH_SETTINGS_CLASS,
} from './search-settings-dialog-constants.ts';

const DECIMAL = /^(?:\d+(?:\.\d*)?|\.\d+)$/u;

function parseCutoff(input: string) {
  const text = input.trim().replace(',', '.');
  if (!text) return null;

  const value = Number(text);
  return DECIMAL.test(text) && isSearchCutoff(value) ? value : undefined;
}

export function cutoffField(form: SearchFieldContext, key: keyof typeof CUTOFF_FIELDS): HTMLElement {
  const { doc, signal, settings, typed, reject } = form;
  const { label, hint } = CUTOFF_FIELDS[key];
  const input = settingsInput(doc, {
    label,
    placeholder: SEARCH_SETTINGS_TEXT.pluginDefault,
    maxLength: MAX_NUMBER_CHARACTERS,
    type: 'text',
  });
  input.className = SEARCH_SETTINGS_CLASS.number;
  input.inputMode = 'decimal';
  let saved = settings[key];
  input.value = String(saved ?? '');

  const update = () => {
    const value = parseCutoff(input.value);
    if (value === undefined || value === saved) return;

    saved = value;
    typed({ [key]: value });
  };

  const restore = () => {
    const invalid = parseCutoff(input.value) === undefined;
    input.value = String(saved ?? '');
    if (invalid) reject(SEARCH_SETTINGS_TEXT.wrongCutoff(label));
  };

  listen({ target: input, type: 'input', listener: update, signal });
  listen({ target: input, type: 'blur', listener: restore, signal });
  return settingsField(doc, { label, hint, control: input });
}
