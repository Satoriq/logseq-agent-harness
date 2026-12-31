import type { AppAccess } from '../../../core/src/contracts/orchestrator-settings.ts';

/** `oldSetting` was a list with "Ask" and "Allow" before 0.1.216. */
export const APP_ACCESS_RULES = [
  {
    key: 'add',
    setting: 'appAutoAdd',
    oldSetting: 'appAdd',
    label: 'Add without asking',
    hint: 'New blocks, tasks, pages and project records.',
  },
  {
    key: 'edit',
    setting: 'appAutoEdit',
    oldSetting: 'appEdit',
    label: 'Edit without asking',
    hint: 'Text, tags, properties, moving and renaming.',
  },
  {
    key: 'delete',
    setting: 'appAutoDelete',
    oldSetting: 'appDelete',
    label: 'Delete without asking',
    hint: 'Removing blocks and pages.',
  },
  {
    key: 'import',
    setting: 'appAutoImport',
    oldSetting: 'appImport',
    label: 'Import without asking',
    hint: 'Meetings and documents added to a project.',
  },
] as const satisfies readonly {
  key: keyof AppAccess;
  setting: string;
  oldSetting: string;
  label: string;
  hint: string;
}[];

export const OLD_APP_ACCESS_ALLOW = 'Allow';
