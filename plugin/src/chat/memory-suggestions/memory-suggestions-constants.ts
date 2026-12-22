export const COUNT_HOOK = 'data-lsai-memory-count';
export const COUNT_TITLE = 'Review memory suggestions';
const STYLE =
  'position:fixed;bottom:24px;right:24px;z-index:2147483646;box-sizing:border-box;width:min(410px,90vw);max-height:70vh;overflow:auto;background:var(--ls-primary-background-color,#fff);color:var(--ls-primary-text-color,#222);border:1px solid var(--ls-border-color,#bbb);border-radius:14px;padding:18px;box-shadow:0 8px 36px #0003;font:14px/1.5 system-ui;overflow-wrap:anywhere';
const BUTTON = 'padding:5px 12px;border:1px solid currentColor;border-radius:7px;cursor:pointer;margin-right:8px';
export const labels = {
  add: 'Add a memory',
  update: 'Update a memory',
  remove: 'Forget a memory',
  compact: 'Shorten AI Memory',
};

/** Where a suggestion goes. A memory counts in every chat, a project's record only in that project. */
export const HOME = {
  title: 'Add to the project',
  project: (name: string) => `Project: ${name}`,
  everywhere: 'Everywhere: AI Memory',
} as const;

export const HOOK = 'data-lsai-memory-suggestions';
export const CLOSE = '×';
const ROOT = `[${HOOK}]`;
export const POPUP_STYLE = `
${ROOT}{${STYLE}}
${ROOT} button{${BUTTON}}
${ROOT} button:first-of-type{float:right;font-size:22px;cursor:pointer;border:none;margin:0;padding:0 6px}
${ROOT} button:nth-of-type(2){background:#176e61;color:white}
${ROOT} button:disabled{opacity:.55;cursor:wait}
${ROOT} p{font-weight:600;margin:12px 0 3px}
${ROOT} div{white-space:pre-wrap}
`;
