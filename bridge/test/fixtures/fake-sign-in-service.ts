import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingHttpHeaders, IncomingMessage, Server, ServerResponse } from 'node:http';

type FormRequest = { headers: IncomingHttpHeaders; form: Record<string, string> };

/** An OAuth 2.1 sign-in service. `visit` plays the browser: it opens the page, agrees, and goes back. */
export class FakeSignInService {
  readonly registrations: any[] = [];
  readonly tokenRequests: FormRequest[] = [];
  /** Changes to its own description. An undefined field is left out. */
  description: Record<string, unknown> = {};
  /** The client that `register` hands out. */
  client: Record<string, unknown> = { client_id: 'registered-app' };
  expiresIn: number | undefined = 3600;
  /** Sent instead of tokens. */
  refusal: { status: number; body: unknown } | null = null;
  accessToken = 'access-1';
  /** Changes to the browser's return. */
  returned: Record<string, string | null> = {};
  issuer = '';
  #challenge = '';
  #refreshToken = 'refresh-1';
  #serial = 1;
  #server: Server | null = null;

  async start(): Promise<string> {
    this.#server = createServer((request, response) => void this.#handle(request, response));
    await new Promise<void>((resolve) => this.#server?.listen(0, '127.0.0.1', resolve));
    const address = this.#server.address();
    if (address === null || typeof address === 'string') throw new Error('no port');
    this.issuer = `http://127.0.0.1:${address.port}/tenant`;
    return this.issuer;
  }

  async stop(): Promise<void> {
    this.#server?.closeAllConnections();
    await new Promise((resolve) => this.#server?.close(resolve));
  }

  async visit(page: string): Promise<{ status: number; asked: URLSearchParams }> {
    const { searchParams: asked } = new URL(page);
    this.#challenge = asked.get('code_challenge') ?? '';
    const back = new URL(asked.get('redirect_uri') ?? '');
    const answer = { code: 'code-1', state: asked.get('state'), iss: this.issuer, ...this.returned };
    for (const [name, value] of Object.entries(answer)) if (value !== null) back.searchParams.set(name, value);
    const { status } = await fetch(back);
    return { status, asked };
  }

  async #handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    let text = '';
    for await (const chunk of request) text += String(chunk);
    const { status = 200, body } = this.#reply(request, text);
    response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  }

  #reply({ url, headers }: IncomingMessage, text: string): { status?: number; body: unknown } {
    const { origin } = new URL(this.issuer);
    if (url === '/.well-known/oauth-authorization-server/tenant') {
      const description = {
        issuer: this.issuer,
        authorization_endpoint: `${this.issuer}/authorize?theme=dark`,
        token_endpoint: `${origin}/token`,
        registration_endpoint: `${origin}/register`,
        code_challenge_methods_supported: ['S256'],
        authorization_response_iss_parameter_supported: true,
        scopes_supported: ['offline_access'],
      };
      return { body: { ...description, ...this.description } };
    }
    if (url === '/register') {
      this.registrations.push(JSON.parse(text));
      return { status: 201, body: this.client };
    }
    if (url !== '/token') return { status: 404, body: {} };

    const form = Object.fromEntries(new URLSearchParams(text));
    this.tokenRequests.push({ headers, form });
    return this.refusal ?? this.#tokens(form);
  }

  #tokens(form: Record<string, string>): { status?: number; body: unknown } {
    const isRenewal = form.grant_type === 'refresh_token' && form.refresh_token === this.#refreshToken;
    const verifier = createHash('sha256')
      .update(form.code_verifier ?? '')
      .digest('base64url');
    const isCode = form.grant_type === 'authorization_code' && form.code === 'code-1' && verifier === this.#challenge;
    if (!isRenewal && !isCode) return { status: 400, body: { error: 'invalid_grant' } };

    if (isRenewal) this.#serial += 1;
    this.accessToken = `access-${this.#serial}-${'x'.repeat(3000)}`;
    this.#refreshToken = `refresh-${this.#serial}`;
    return {
      body: {
        access_token: this.accessToken,
        refresh_token: this.#refreshToken,
        token_type: 'Bearer',
        ...(this.expiresIn === undefined ? {} : { expires_in: this.expiresIn }),
      },
    };
  }
}
