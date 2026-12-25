export const PROJECT_APPS = ['claude-code', 'codex'] as const;

/** An app that can be tied to one project. Each has its own token there, so one can be cut off alone. */
export type ProjectApp = (typeof PROJECT_APPS)[number];

export function isProjectApp(value: unknown): value is ProjectApp {
  return PROJECT_APPS.some((app) => app === value);
}

/** Which saved chats the apps tied to a project find. `unassigned` adds the chats that belong to no project. */
export const SAVED_CHAT_SCOPES = ['none', 'project', 'unassigned', 'all'] as const;
export type SavedChatScope = (typeof SAVED_CHAT_SCOPES)[number];

export function isSavedChatScope(value: unknown): value is SavedChatScope {
  return SAVED_CHAT_SCOPES.some((scope) => scope === value);
}

/** How connected apps reach one project (`/v1/project-access/:id`). */
export type ProjectAppSettings = {
  /** A connection tied to the project sees only this project and its sub-projects. */
  isLimited: boolean;
  /** With `none`, the chats of this project also stay hidden from apps that are tied to another one. */
  savedChats: SavedChatScope;
};

export const DEFAULT_PROJECT_APP_SETTINGS: ProjectAppSettings = { isLimited: true, savedChats: 'project' };

export type ProjectAppConnection = {
  isConnected: boolean;
  /** What to run once in the terminal. Holds no secret. */
  command: string;
};

export type ProjectAppState = ProjectAppSettings & { apps: Record<ProjectApp, ProjectAppConnection> };

/** One change at a time, on the user's click. */
export type ProjectAppChange =
  | { action: 'connect'; app: ProjectApp }
  | { action: 'disconnect'; app: ProjectApp }
  /** The project was taken off the list: its connection and settings go. */
  | { action: 'remove' }
  | ({ action: 'save' } & Partial<ProjectAppSettings>);
