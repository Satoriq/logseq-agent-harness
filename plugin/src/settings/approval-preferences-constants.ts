/** The kinds of change a chat may apply without asking, with the plugin setting each one follows. */
export const CHAT_APPROVAL_RULES = [
  { key: 'writes', setting: 'chatAutoWrites', label: 'Approve all writes', hint: 'New blocks, tasks and pages' },
  { key: 'edits', setting: 'chatAutoEdits', label: 'Approve all edits', hint: 'Changes to existing blocks' },
  { key: 'deletes', setting: 'chatAutoDeletes', label: 'Approve all deletes', hint: 'Removing blocks and pages' },
] as const;
