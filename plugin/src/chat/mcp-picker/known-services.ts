/**
 * How the Orchestrator gets in. `sign-in`: in the browser, with nothing to fill in. `token`: the service registers no
 * apps by itself. `open`: for everyone. Checked against each server on 2026-12-24.
 */
type ServiceAccess = 'sign-in' | 'token' | 'open';

export type KnownService = {
  name: string;
  /** The address of its MCP server. */
  url: string;
  access: ServiceAccess;
  /** Its website and normal API, which people paste by mistake. Subdomains count too. */
  sites: readonly string[];
};

export const KNOWN_SERVICES: readonly KnownService[] = [
  { name: 'Notion', url: 'https://mcp.notion.com/mcp', access: 'sign-in', sites: ['notion.com', 'notion.so'] },
  { name: 'Linear', url: 'https://mcp.linear.app/mcp', access: 'sign-in', sites: ['linear.app'] },
  { name: 'Sentry', url: 'https://mcp.sentry.dev/mcp', access: 'sign-in', sites: ['sentry.io', 'sentry.dev'] },
  { name: 'GitHub', url: 'https://api.githubcopilot.com/mcp/', access: 'token', sites: ['github.com'] },
  { name: 'DeepWiki', url: 'https://mcp.deepwiki.com/mcp', access: 'open', sites: ['deepwiki.com'] },
];

export type TokenKind = {
  owner: string;
  prefix: RegExp;
  /** Where such a token may go. */
  domains: readonly string[];
  /** The owner's MCP server wants something else. */
  isForOtherApi?: boolean;
};

/** Only formats that name their service. Any other token is left to the server. */
export const TOKEN_KINDS: readonly TokenKind[] = [
  { owner: 'Notion', prefix: /^ntn_/u, domains: ['notion.com'], isForOtherApi: true },
  { owner: 'Linear', prefix: /^lin_(?:api|oauth)_/u, domains: ['linear.app'] },
  {
    owner: 'GitHub',
    prefix: /^(?:gh[pousr]_|github_pat_)/u,
    domains: ['githubcopilot.com', 'github.com', 'ghe.com'],
  },
  { owner: 'Hugging Face', prefix: /^hf_/u, domains: ['huggingface.co', 'hf.space'] },
  { owner: 'Anthropic', prefix: /^sk-ant-/u, domains: ['anthropic.com'] },
  { owner: 'OpenRouter', prefix: /^sk-or-/u, domains: ['openrouter.ai'] },
  { owner: 'OpenAI', prefix: /^sk-proj-/u, domains: ['openai.com'] },
];

export function isWithinDomain(host: string, domains: readonly string[]): boolean {
  return domains.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

/** The service whose MCP server is at this address. */
export function serviceAt(address: string): KnownService | undefined {
  if (!URL.canParse(address)) return undefined;

  const { host } = new URL(address);
  return KNOWN_SERVICES.find(({ url }) => new URL(url).host === host);
}
