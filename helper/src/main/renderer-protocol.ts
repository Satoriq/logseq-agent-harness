import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { protocol } from 'electron';
import { HELPER_SCHEME } from '../../../core/src/contracts/helper-app.ts';
import { CONTENT_TYPE, contentSecurityPolicy, INDEX_HTML } from './helper-main-constants.ts';

const NOT_FOUND = 404;
const HTTP_STATUS_OK = 200;
const INDEX_PATHS: ReadonlySet<string> = new Set(['/', '/index.html']);
const HOST = new URL(`${HELPER_SCHEME}://app`).host;

/** Before the app is ready: a standard, secure origin with fetch, workers and storage, like https. */
export function registerHelperScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: HELPER_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
        codeCache: true,
      },
    },
  ]);
}

/** A file inside `root`, or null for anything that would leave it. */
export function fileInside(root: string, pathname: string): string | null {
  let decoded: string;

  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }

  if (decoded.includes('\0')) return null;

  const file = resolve(root, `.${decoded}`);
  return file.startsWith(root + sep) ? file : null;
}

type Reply = { body: BodyInit | null; type: string; status?: number };

function reply({ body, type, status = HTTP_STATUS_OK }: Reply, policy: string): Response {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': type,
      'Content-Security-Policy': policy,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-cache',
    },
  });
}

async function serve(request: Request, root: string, policy: string): Promise<Response> {
  const url = new URL(request.url);
  const missing = reply({ body: null, type: CONTENT_TYPE['.txt'] ?? '', status: NOT_FOUND }, policy);
  if (url.host !== HOST) return missing;
  if (INDEX_PATHS.has(url.pathname)) return reply({ body: INDEX_HTML, type: CONTENT_TYPE['.html'] ?? '' }, policy);

  const file = fileInside(root, url.pathname);
  const type = file ? CONTENT_TYPE[extname(file)] : undefined;
  if (!file || !type) return missing;

  try {
    return reply({ body: await readFile(file), type }, policy);
  } catch {
    return missing;
  }
}

/** Serves the window's page from the helper's `renderer` folder, with its content rules on every reply. */
export function serveRenderer(root: string, orchestratorUrl: string): void {
  const policy = contentSecurityPolicy(orchestratorUrl);
  const resolvedRoot = resolve(root);
  protocol.handle(HELPER_SCHEME, (request) => serve(request, resolvedRoot, policy));
}
