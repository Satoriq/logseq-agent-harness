import { PROJECT_HEADING, PROJECTS_PAGE } from '../../../../core/src/contracts/projects.ts';

export const PROJECT_CLASS = {
  chip: 'lsai-pinned lsai-project',
  name: 'lsai-project-name',
  /** The open graph doesn't have the chat's project. */
  elsewhere: 'lsai-project-elsewhere',
} as const;

export const PROJECT_CHIP_ICON_PX = { folder: 12, chevron: 10 } as const;

export const PROJECT_TEXT = {
  heading: 'Projects',
  menuRow: 'Project…',
  menuRowFor: (name: string) => `Project: ${name}`,
  menuRowTitle: 'Choose which project this chat belongs to',
  search: 'Search projects…',
  loading: 'Reading your projects…',
  about: `A project is a page in your notes. In each of its chats the AI gets the goals, current state, decisions and open questions on it. The page “${PROJECTS_PAGE}” lists your projects.`,
  noMatch: 'No project matches.',
  listFailed: 'Could not read your projects.',
  create: 'New project…',
  createTitle: 'Makes a page for it in this graph',
  name: 'Name of the project',
  nameHint: `Makes a page with this name and adds it to “${PROJECTS_PAGE}”.`,
  confirm: 'Create project',
  confirmTitle: 'Makes the page, opens it, and puts this chat into the project',
  working: 'Working…',
  createFailed: 'Could not make the project.',
  adopt: (name: string) => `Use “${name}” as a project`,
  adoptTitle: `Adds the page you have open to “${PROJECTS_PAGE}”. Its text stays as it is.`,
  adoptInstructions: (name: string) =>
    `“${name}” has the heading “${PROJECT_HEADING.instructions}”. The AI will follow what is under it.`,
  adoptFailed: 'Could not use this page as a project.',
  open: (name: string) => `Open “${name}”`,
  openTitle: 'Opens the project’s page in Logseq',
  apps: 'Connect Claude Code…',
  appsTitle: 'Lets Claude Code in VS Code or the terminal work with this project',
  files: 'Import meetings or documents…',
  filesTitle: 'Adds transcripts, Notion exports and other files to this project',
  investigations: 'Investigations…',
  investigationsTitle: 'Reads many notes for one question, in parts, and keeps what it finds',
  review: 'Look for newer notes…',
  reviewTitle: 'Shows notes written after a decision about the same thing',
  remove: 'Remove project…',
  removeTitle: 'Takes it off the list. Its pages stay.',
  removeHint: (name: string) =>
    `Takes “${name}” off “${PROJECTS_PAGE}”, and cuts off Claude Code. Its pages and notes stay in your graph.`,
  confirmRemove: (name: string) => `Remove “${name}”`,
  keep: 'Keep it',
  removeFailed: 'Could not remove the project.',
  none: 'No project',
  noneTitle: 'The next messages of this chat get nothing from the project',
  inLogseq: 'New projects are made in Logseq.',
  /** The list couldn't be read, so the name isn't known. */
  unnamed: 'Project',
  chipTitle: 'This chat belongs to this project. Click to open or change it.',
  elsewhere: 'Project not in this graph',
  elsewhereTitle: `The page “${PROJECTS_PAGE}” of the open graph doesn’t list this chat’s project, so nothing about it is sent.`,
} as const;
