import type { AppAccess } from '../../../core/src/contracts/orchestrator-settings.ts';
import { APP_ACCESS_RULES, OLD_APP_ACCESS_ALLOW } from './app-access-constants.ts';

type AppAccessRule = (typeof APP_ACCESS_RULES)[number];

export type AppAccessSettings = Partial<Record<AppAccessRule['setting'], boolean>> &
  Partial<Record<AppAccessRule['oldSetting'], string | null>>;

/** Only a ticked box lets an app change notes without a card. */
export function appAccessFrom(settings: AppAccessSettings): AppAccess {
  return {
    add: settings.appAutoAdd === true,
    edit: settings.appAutoEdit === true,
    delete: settings.appAutoDelete === true,
    import: settings.appAutoImport === true,
  };
}

/** The older lists' choices as ticks, once; null when there are none left to move. */
export function movedAppAccess(settings: AppAccessSettings): AppAccessSettings | null {
  const old = APP_ACCESS_RULES.filter(({ oldSetting }) => typeof settings[oldSetting] === 'string');
  if (old.length === 0) return null;

  return Object.assign(
    {},
    ...old.map(({ setting, oldSetting }) => ({
      [setting]: settings[oldSetting] === OLD_APP_ACCESS_ALLOW,
      [oldSetting]: null,
    })),
  ) as AppAccessSettings;
}
