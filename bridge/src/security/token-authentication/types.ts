export type Scope = 'plugin';
export type Tokens = Record<Scope, string>;
/** Who a request comes from: the panel, or the helper app with its own token (`helper/helper-token.json`). */
export type ClientScope = Scope | 'helper';
