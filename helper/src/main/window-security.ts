import { session, shell } from 'electron';
import type { IpcMainEvent, WebContents } from 'electron';
import { HELPER_HOST, HELPER_SCHEME } from '../../../core/src/contracts/helper-app.ts';

/**
 * The helper's windows show only its own pages. They navigate nowhere, open no windows, and get the microphone
 * (audio only) and clipboard writes, nothing else. Links to the web open in the default browser.
 */

const WEB_LINK = /^https?:\/\//iu;
const ALLOWED_PERMISSIONS: ReadonlySet<string> = new Set(['media', 'clipboard-sanitized-write']);

/**
 * By scheme and host: Node's `URL` gives every custom scheme the origin "null", so comparing origins rejected
 * the app's own page and it got no configuration (a blank window).
 */
function isOwnUrl(url: string | undefined): boolean {
  if (!url) return false;

  try {
    const parsed = new URL(url);

    return parsed.protocol === `${HELPER_SCHEME}:` && parsed.host === HELPER_HOST;
  } catch {
    return false;
  }
}

/** An IPC message from one of the helper's own pages, never from a frame it does not serve. */
export function isOwnSender(event: IpcMainEvent): boolean {
  return isOwnUrl(event.senderFrame?.url);
}

/** http(s) only: no `file:`, no custom schemes, no `javascript:`. */
export function openWebLink(url: unknown): void {
  if (typeof url === 'string' && WEB_LINK.test(url)) void shell.openExternal(url);
}

export function guardContents(contents: WebContents): void {
  contents.setWindowOpenHandler(({ url }) => {
    openWebLink(url);
    return { action: 'deny' };
  });

  const stay = (event: { preventDefault(): void }, url: string) => {
    if (!isOwnUrl(url)) event.preventDefault();
  };

  contents.on('will-navigate', stay);
  contents.on('will-redirect', stay);
}

function isAudioOnly(mediaTypes: readonly string[] | undefined): boolean {
  return mediaTypes !== undefined && mediaTypes.length > 0 && mediaTypes.every((type) => type === 'audio');
}

export function restrictPermissions(): void {
  const { defaultSession } = session;
  defaultSession.setPermissionRequestHandler((...request) => {
    const [, permission, callback, details] = request;
    const isAllowed = ALLOWED_PERMISSIONS.has(permission) && isOwnUrl(details.requestingUrl);
    callback(isAllowed && (permission !== 'media' || isAudioOnly(details.mediaTypes)));
  });
  defaultSession.setPermissionCheckHandler((...check) => {
    const [, permission, origin, details] = check;
    const isAllowed = ALLOWED_PERMISSIONS.has(permission) && isOwnUrl(origin);
    return isAllowed && (permission !== 'media' || details.mediaType !== 'video');
  });
}
