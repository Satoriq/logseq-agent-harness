export const ERROR_REPORT_CLASS = {
  link: 'lsai-report-link',
  dialog: 'lsai-report-dialog',
  log: 'lsai-report-log',
  text: 'lsai-hint',
  primaryButton: 'lsai-primary',
  secondaryButton: 'lsai-btn2',
  inlineLink: 'lsai-linkbtn',
} as const;

export const ERROR_REPORT_KEY = 'error-report';
export const ERROR_REPORT_ISSUES_URL = 'https://github.com/Satoriq/logseq-agent-harness/issues';
export const ERROR_REPORT_DISCORD = 'sani0110011';
export const ERROR_REPORT_COPIED_MS = 1_500;

export const ERROR_REPORT_FIELD = {
  when: { label: 'When it happened, about', maxLength: 100 },
  steps: {
    label: 'What you did before the error',
    placeholder: '1. Opened a page\n2. Asked Claude about it\n3. The error appeared',
    maxLength: 4_000,
    rows: 4,
  },
  log: { label: 'Error log', rows: 8 },
} as const;

export const ERROR_REPORT_TEXT = {
  link: 'How to report',
  linkTitle: 'Shows the error log and where to send it',
  title: 'Report an error',
  close: 'Close',
  about: 'Fill in the two fields, copy the report, and send it one of these ways:',
  discord: `Discord: ${ERROR_REPORT_DISCORD}`,
  discordTitle: 'Copies the Discord name',
  github: 'GitHub: create an issue',
  privacy:
    'The log has times, error types and versions. It never has the text of messages or notes. GitHub issues are public, so keep private text out of your steps.',
  loading: 'Reading the error log…',
  empty: 'No errors are in the log.',
  noOrchestrator: 'The Orchestrator did not answer, so this has only the errors the panel kept since it started.',
  copy: 'Copy report',
  copied: 'Copied',
  copyFailed: 'Could not copy. Select the error log and copy it.',
  noSteps: '(not filled in)',
} as const;
