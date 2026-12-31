/**
 * The small part of Electron's API the helper uses, written by hand so the repo needs no `electron` package
 * (which would download Electron on install). Checked against Electron 45's documentation; the Orchestrator pins the
 * Electron the helper runs on.
 */
declare module 'electron' {
  type Listener = (...args: never[]) => void;

  interface EventEmitterLike<Self> {
    on(event: string, listener: Listener): Self;
    once(event: string, listener: Listener): Self;
  }

  interface ElectronEvent {
    preventDefault(): void;
  }

  interface Rectangle {
    x: number;
    y: number;
    width: number;
    height: number;
  }

  interface Display {
    workArea: Rectangle;
  }

  interface App extends EventEmitterLike<App> {
    on(event: 'second-instance', listener: (event: ElectronEvent, argv: string[]) => void): App;
    on(event: 'window-all-closed' | 'before-quit' | 'will-quit', listener: (event: ElectronEvent) => void): App;
    requestSingleInstanceLock(): boolean;
    whenReady(): Promise<void>;
    quit(): void;
    exit(code?: number): void;
    getAppPath(): string;
    getPath(name: 'userData' | 'temp' | 'home'): string;
    getVersion(): string;
    setAppUserModelId(id: string): void;
  }

  interface WebPreferences {
    preload?: string;
    contextIsolation?: boolean;
    sandbox?: boolean;
    nodeIntegration?: boolean;
    webSecurity?: boolean;
    spellcheck?: boolean;
    backgroundThrottling?: boolean;
  }

  interface BrowserWindowOptions {
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    minWidth?: number;
    minHeight?: number;
    show?: boolean;
    frame?: boolean;
    resizable?: boolean;
    alwaysOnTop?: boolean;
    skipTaskbar?: boolean;
    fullscreenable?: boolean;
    minimizable?: boolean;
    maximizable?: boolean;
    title?: string;
    backgroundColor?: string;
    webPreferences?: WebPreferences;
  }

  interface HandlerDetails {
    url: string;
  }

  interface WebContents extends EventEmitterLike<WebContents> {
    on(event: 'will-navigate' | 'will-redirect', listener: (event: ElectronEvent, url: string) => void): WebContents;
    on(
      event: 'render-process-gone',
      listener: (event: ElectronEvent, details: { reason: string }) => void,
    ): WebContents;
    setWindowOpenHandler(handler: (details: HandlerDetails) => { action: 'deny' } | { action: 'allow' }): void;
    send(channel: string, ...args: unknown[]): void;
    reload(): void;
    getURL(): string;
    readonly id: number;
  }

  class BrowserWindow implements EventEmitterLike<BrowserWindow> {
    constructor(options?: BrowserWindowOptions);
    on(event: 'close', listener: (event: ElectronEvent) => void): this;
    on(event: 'blur' | 'focus' | 'closed' | 'move' | 'resize' | 'show' | 'hide', listener: () => void): this;
    on(event: string, listener: Listener): this;
    once(event: 'ready-to-show' | 'closed', listener: () => void): this;
    once(event: string, listener: Listener): this;
    readonly webContents: WebContents;
    loadURL(url: string): Promise<void>;
    show(): void;
    showInactive(): void;
    hide(): void;
    focus(): void;
    close(): void;
    destroy(): void;
    isDestroyed(): boolean;
    isVisible(): boolean;
    isFocused(): boolean;
    setOpacity(opacity: number): void;
    setAlwaysOnTop(flag: boolean, level?: 'normal' | 'floating' | 'pop-up-menu' | 'screen-saver'): void;
    setVisibleOnAllWorkspaces(visible: boolean, options?: { visibleOnFullScreen?: boolean }): void;
    getBounds(): Rectangle;
    setBounds(bounds: Partial<Rectangle>): void;
  }

  interface NativeImage {
    setTemplateImage(option: boolean): void;
    addRepresentation(options: { scaleFactor: number; width: number; height: number; buffer: Buffer }): void;
  }

  const nativeImage: {
    createFromBitmap(buffer: Buffer, options: { width: number; height: number; scaleFactor?: number }): NativeImage;
  };

  interface MenuItemOptions {
    label?: string;
    type?: 'normal' | 'separator';
    accelerator?: string;
    enabled?: boolean;
    click?: () => void;
  }

  class Menu {
    static buildFromTemplate(template: MenuItemOptions[]): Menu;
  }

  class Tray {
    constructor(image: NativeImage);
    setToolTip(toolTip: string): void;
    setContextMenu(menu: Menu | null): void;
    on(event: 'click', listener: () => void): this;
    destroy(): void;
  }

  const globalShortcut: {
    register(accelerator: string, callback: () => void): boolean;
    unregisterAll(): void;
  };

  interface CustomScheme {
    scheme: string;
    privileges?: {
      standard?: boolean;
      secure?: boolean;
      supportFetchAPI?: boolean;
      corsEnabled?: boolean;
      stream?: boolean;
      codeCache?: boolean;
    };
  }

  const protocol: {
    registerSchemesAsPrivileged(schemes: CustomScheme[]): void;
    handle(scheme: string, handler: (request: Request) => Response | Promise<Response>): void;
  };

  interface PermissionRequestDetails {
    requestingUrl?: string;
    mediaTypes?: ('video' | 'audio')[];
  }

  interface PermissionCheckDetails {
    requestingUrl?: string;
    mediaType?: 'video' | 'audio' | 'unknown';
  }

  interface Session {
    setPermissionRequestHandler(
      handler:
        | ((
            ...request: [
              webContents: WebContents,
              permission: string,
              callback: (granted: boolean) => void,
              details: PermissionRequestDetails,
            ]
          ) => void)
        | null,
    ): void;
    setPermissionCheckHandler(
      handler:
        | ((
            ...check: [
              webContents: WebContents | null,
              permission: string,
              requestingOrigin: string,
              details: PermissionCheckDetails,
            ]
          ) => boolean)
        | null,
    ): void;
  }

  const session: { defaultSession: Session };

  const shell: { openExternal(url: string): Promise<void> };

  interface IpcMainEvent {
    readonly senderFrame: { url: string } | null;
  }

  const ipcMain: {
    handle(channel: string, listener: (event: IpcMainEvent, ...args: unknown[]) => unknown): void;
    on(channel: string, listener: (event: IpcMainEvent, ...args: unknown[]) => void): void;
  };

  const ipcRenderer: {
    invoke(channel: string, ...args: unknown[]): Promise<unknown>;
    send(channel: string, ...args: unknown[]): void;
    on(channel: string, listener: (event: unknown, ...args: unknown[]) => void): void;
  };

  const contextBridge: { exposeInMainWorld(apiKey: string, api: unknown): void };

  const screen: {
    getDisplayMatching(rect: Rectangle): Display;
    getPrimaryDisplay(): Display;
  };

  const dialog: { showErrorBox(title: string, content: string): void };

  const nativeTheme: { readonly shouldUseDarkColors: boolean };

  const systemPreferences: {
    getMediaAccessStatus(mediaType: 'microphone'): 'not-determined' | 'granted' | 'denied' | 'restricted' | 'unknown';
    askForMediaAccess(mediaType: 'microphone'): Promise<boolean>;
  };

  const app: App;
}
