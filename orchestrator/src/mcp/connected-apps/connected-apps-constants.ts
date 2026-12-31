import { toMilliseconds } from '../../../../core/src/shared/units.ts';

/** An open app sends a sign of life every minute (`stdio-adapter/`), so two may go missing. */
export const RUNNING_WINDOW_MS = toMilliseconds({ minutes: 2.5 });
export const TOOL_CALL_METHOD = 'tools/call';

export const CONNECTED_APP_ERROR = {
  tunnelId: 'That is not a tunnel id. Copy it from the tunnel page: tunnel_ and 32 letters and numbers.',
  key: 'That does not look like an OpenAI key.',
  noGraph: 'Open a graph in Logseq first.',
  otherGraph: 'Logseq shows another graph now. Look at the page again and press the button once more.',
  noId: "Paste the tunnel's id first.",
  noKey: 'Paste the OpenAI key first.',
  noProgram: "OpenAI's tunnel-client is not installed on this computer.",
} as const;
