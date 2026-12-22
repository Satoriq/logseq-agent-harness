import type { AppAccess } from '../../../core/src/contracts/bridge-settings.ts';
import { APP_ACCESS_CHOICE, type APP_ACCESS_RULES } from './app-access-constants.ts';

export type AppAccessSettings = Partial<Record<(typeof APP_ACCESS_RULES)[number]['setting'], string>>;

/** Only an explicit "Allow" lets an app change notes without a card. */
export function appAccessFrom(settings: AppAccessSettings): AppAccess {
  return {
    add: settings.appAdd === APP_ACCESS_CHOICE.allow,
    edit: settings.appEdit === APP_ACCESS_CHOICE.allow,
    delete: settings.appDelete === APP_ACCESS_CHOICE.allow,
    import: settings.appImport === APP_ACCESS_CHOICE.allow,
  };
}
