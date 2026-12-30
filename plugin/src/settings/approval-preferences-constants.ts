/** The kinds of change chats may apply without asking, with the plugin setting each one follows. */
export const CHAT_APPROVAL_RULES = [
  { key: 'writes', setting: 'chatAutoWrites', label: 'Add without asking', hint: 'New blocks, tasks and pages.' },
  { key: 'edits', setting: 'chatAutoEdits', label: 'Edit without asking', hint: 'Changes to existing blocks.' },
  { key: 'deletes', setting: 'chatAutoDeletes', label: 'Delete without asking', hint: 'Removing blocks and pages.' },
] as const;

const AI_SETTINGS = { writes: 'aiAutoWrites', edits: 'aiAutoEdits', deletes: 'aiAutoDeletes' } as const;

export const AI_APPROVAL_RULES = CHAT_APPROVAL_RULES.map((rule) => ({
  ...rule,
  setting: AI_SETTINGS[rule.key],
}));
