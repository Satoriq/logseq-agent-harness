import { MCP_SIGN_IN_ADDRESS } from '../../../../core/src/contracts/mcp-servers.ts';

export const MCP_DIALOG_CLASS = {
  form: 'lsai-dialog-form',
  primaryButton: 'lsai-primary',
  otherButton: 'lsai-btn2',
  services: 'lsai-mcp-services',
} as const;

export const MCP_DIALOG_KEY = 'mcp-server';
/** While the browser page is open, the panel asks the Orchestrator this often. */
export const SIGN_IN_POLL_MS = 1_500;

export const MCP_MENU_TEXT = {
  heading: 'MCP servers',
  title: 'Tools of other services, for all Orchestrator chats. Every call asks you first.',
  note: (count: number) => (count === 0 ? '' : `${count} on`),
  loading: 'Reading the servers…',
  none: 'No servers yet. Add one to use its tools in Orchestrator chats.',
  browserLocal: 'The browser-local models can’t use these. Choose an Orchestrator model for that.',
  add: 'Add server…',
  addTitle: 'Connect a service by its address',
  manage: 'Manage servers…',
  manageTitle: 'Check or remove servers in the plugin settings',
  signInAgain: 'Sign in again',
  signInAgainTitle: (name: string) => `${name} needs you to sign in again`,
  connect: (name: string) => `Connect ${name}`,
  disconnect: (name: string) => `Disconnect ${name}. It stays in the list.`,
  tools: (count: number) => `${count} ${count === 1 ? 'tool' : 'tools'}`,
  failed: 'That did not work.',
} as const;

const field = (label: string, placeholder: string, type: 'text' | 'url' | 'password') =>
  ({ label, placeholder, type }) as const;

export const MCP_FIELD = {
  name: field('Name', 'For example: Linear', 'text'),
  url: field('Address', 'https://example.com/mcp', 'url'),
  token: field('Token', 'Leave empty to sign in, or if none is needed', 'password'),
  clientId: field('Client ID', '', 'text'),
  clientSecret: field('Client secret', 'If the service gave you one', 'password'),
} as const;

export const MCP_DIALOG_TEXT = {
  title: 'Add an MCP server',
  signInTitle: (name: string) => `Sign in to ${name}`,
  close: 'Close',
  about:
    'Add only servers you trust. Each call shows a card with the exact text before anything is sent. Tokens and sign-ins are kept in your system’s password store, or in a private file if it has none.',
  services: 'Known services',
  useService: (name: string) => `Fill in the address of ${name}`,
  accessHint: {
    'sign-in': 'Leave the token empty. Press Connect and you sign in in your browser.',
    token: 'This one needs a token. For GitHub, create one at github.com under Settings, Developer settings.',
    open: 'Open to everyone. No token or sign-in is needed.',
  },
  fix: 'Fix and connect',
  ignore: 'Connect anyway',
  more: 'More',
  moreHint: `Some services, such as GitHub, want you to register an app before you can sign in. Give it this return address: ${MCP_SIGN_IN_ADDRESS}`,
  connect: 'Connect',
  connectTitle: 'Asks the server for its tools. It is saved only when it answers.',
  incomplete: 'Fill in a name and an address.',
  connecting: 'Connecting…',
  signIn: (host: string) =>
    `You sign in at ${host}, in your browser. Continue only if you know this address. Come back here when you are done.`,
  openPage: (host: string) => `Open ${host}`,
  openAgain: 'Open the page again',
  waiting: 'Waiting for your browser…',
  failed: 'The Orchestrator did not answer.',
} as const;

/** Likely mistakes in the window, found before anything is sent. */
export const MCP_INPUT_PROBLEM = {
  tokenElsewhere: (owner: string, fieldLabel: string) =>
    `The field "${fieldLabel}" has a ${owner} token in it. Move it to the field "Token". Nothing was sent.`,
  addressAsToken: 'The field "Token" has an address in it. Nothing was sent.',
  otherAddress: (name: string, url: string) => `This is not the address of ${name}'s MCP server. That is ${url}`,
  noScheme: (address: string) => `The address needs its start: ${address}`,
  otherOwner: (owner: string, host: string) =>
    `This looks like a ${owner} token, but the address is ${host}. It was not sent, because ${host} could then use it.`,
  otherApi: (owner: string) =>
    `This looks like a token for ${owner}'s normal API. Its MCP server wants you to sign in in the browser instead. "Fix and connect" clears the token and the fields under "More".`,
  needsToken: (name: string) =>
    `${name} needs a token. Or register an app there and fill in its client ID and secret under "More".`,
  noClientNeeded: (name: string) =>
    `${name} needs no client ID or secret: you sign in in the browser. "Fix and connect" clears them.`,
  isOpen: (name: string) =>
    `${name} is open to everyone. "Fix and connect" clears the token and the fields under "More".`,
} as const;
