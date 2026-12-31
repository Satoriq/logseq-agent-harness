import type { ToolAutoApprove } from '../../../../core/src/contracts/tool.ts';
import type { AppAccess } from '../../../../core/src/contracts/orchestrator-settings.ts';
import type { WriteToolDeps } from './types.ts';

const ADDITIONS = new Set([
  'insert_blocks',
  'link_notes',
  'record_in_project',
  'save_image',
  'import_to_project',
  'create_task',
  'start_plan',
  'create_page',
]);
const DELETIONS = new Set(['remove_blocks', 'remove_pages']);

/** The auto-apply setting that covers a tool, or null when only a card can approve it. */
export function autoApproveCategoryOf(toolName: string): 'writes' | 'edits' | 'deletes' | null {
  if (ADDITIONS.has(toolName)) return 'writes';
  if (toolName === 'update_blocks') return 'edits';

  return DELETIONS.has(toolName) ? 'deletes' : null;
}

const APP_CATEGORIES: ReadonlyMap<string, keyof AppAccess> = new Map([
  ['insert_blocks', 'add'],
  ['link_notes', 'add'],
  ['record_in_project', 'add'],
  ['create_task', 'add'],
  ['start_plan', 'add'],
  ['create_page', 'add'],
  ['import_to_project', 'import'],
  ['update_blocks', 'edit'],
  ['update_page', 'edit'],
  ['move_blocks', 'edit'],
  ['rename_page', 'edit'],
  ['remove_blocks', 'delete'],
  ['remove_pages', 'delete'],
]);

export function appCategoryOf(toolName: string): keyof AppAccess | undefined {
  return APP_CATEGORIES.get(toolName);
}

/**
 * Whether a connected app's change skips its card. Changes to a tag or property for the whole graph have no
 * category, so they always ask, and so does anything with a warning.
 */
export function appMayApply(category: keyof AppAccess | undefined, hasWarnings: boolean, access: AppAccess): boolean {
  return category !== undefined && !hasWarnings && access[category];
}

export function approvalPolicy(options: {
  toolName: string;
  hasWarnings: boolean;
  panel: ToolAutoApprove | null;
  mode: WriteToolDeps['autoApply'];
}): boolean | 'check-ownership' {
  const { toolName, hasWarnings, panel, mode } = options;
  const category = autoApproveCategoryOf(toolName);
  if (panel) return category !== null && panel[category] && !hasWarnings;
  if (mode === 'all') return true;
  if (hasWarnings) return false;
  if (category === 'writes') return mode === 'additions' || mode === 'own';

  return mode === 'own' ? 'check-ownership' : false;
}
