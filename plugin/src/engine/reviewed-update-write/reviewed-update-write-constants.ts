export const UPDATE_WRITE_TEXT = {
  description:
    'Replace the text of one block you read with get_page. The user sees the difference and approves it first. ' +
    '[[Page]] links and #tags work, and missing ones are created. No block references, macros or property lines.',
  text: 'The whole new text. What you leave out is gone',
  title: 'Edit a block?',
  applied: { detail: '1 block', text: 'Applied: updated 1 block.' },
} as const;
