/** How connected apps reach one project (`/v1/project-access/:id`). */
export type ProjectAppSettings = {
  /** Claude Code sees only this project and its sub-projects. */
  isLimited: boolean;
  /** Connected apps may read the chats saved for this project. */
  readsChats: boolean;
};

export const DEFAULT_PROJECT_APP_SETTINGS: ProjectAppSettings = { isLimited: true, readsChats: true };

export type ProjectAppState = ProjectAppSettings & {
  isConnected: boolean;
  /** What to run once in the terminal of a repo. Holds no secret. */
  command: string;
};

/** One change at a time, on the user's click. */
export type ProjectAppChange =
  | { action: 'connect' }
  | { action: 'disconnect' }
  /** The project was taken off the list: its connection and settings go. */
  | { action: 'remove' }
  | ({ action: 'save' } & Partial<ProjectAppSettings>);
