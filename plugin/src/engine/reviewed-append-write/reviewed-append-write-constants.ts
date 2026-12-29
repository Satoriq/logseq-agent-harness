export const APPEND_WRITE_TEXT = {
  description:
    'Add blocks at a block you read with get_page, or on an existing page. The user sees the outline and approves it first. ' +
    '[[Page]] links and #tags work, and missing ones are created. No block references, macros or property lines.',
  page: 'Instead of a block: a page title, or a journal day such as "today" or YYYY-MM-DD',
  position:
    'last-child (default): after what is under the block, or at the end of the page. ' +
    'first-child: first under the block, or at the top of the page. before, after: beside the block',
  /** Added after "nothing was changed." */
  declinedAdvice: ' Do not retry it unless they ask.',
  cannotLocate: 'The target cannot be safely located. Read it again first.',
} as const;
