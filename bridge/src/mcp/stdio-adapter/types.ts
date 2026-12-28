import type { Readable, Writable } from 'node:stream';

export type StdioAnswer = { status: number; text: string };
export type StdioOptions = {
  port: number;
  token: () => Promise<string | undefined>;
  input: Readable;
  output: Writable;
  /** An open app keeps a Bridge that ends with Logseq running. Not for an app that the Bridge started itself. */
  keepsBridgeRunning?: boolean;
};
