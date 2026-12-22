import type { AppAccess } from '../../../core/src/contracts/bridge-settings.ts';

/** What a connected app may do with each kind of change. The first is the default. */
export const APP_ACCESS_CHOICE = { ask: 'Ask', allow: 'Allow' } as const;

export const APP_ACCESS_RULES = [
  { key: 'add', setting: 'appAdd', label: 'Add', hint: 'New blocks, tasks, pages and project records.' },
  { key: 'edit', setting: 'appEdit', label: 'Edit', hint: 'Text, tags, properties, moving and renaming.' },
  { key: 'delete', setting: 'appDelete', label: 'Delete', hint: 'Blocks and pages.' },
  { key: 'import', setting: 'appImport', label: 'Import', hint: 'Meetings and documents added to a project.' },
] as const satisfies readonly { key: keyof AppAccess; setting: string; label: string; hint: string }[];
