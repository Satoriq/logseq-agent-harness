import { SEARCH_MODE } from '../../../../core/src/contracts/search-settings.ts';

/** With every setting written out, this many still fit in one saved preference. */
export const MAX_CUSTOM_MODES = 20;
export const MAX_MODE_NAME_CHARS = 40;

export const BUILT_IN_MODE_NAME = {
  [SEARCH_MODE.normal]: 'Normal',
  [SEARCH_MODE.kraken]: 'Kraken',
} as const;

export const NEW_MODE_NAME = 'New mode';
