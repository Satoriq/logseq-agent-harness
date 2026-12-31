/** How each of the shell's settings reads on Logseq's settings page. */
export const SHELL_SETTING_TEXT = {
  orchestratorUrl: {
    title: 'Orchestrator URL',
    description: 'Where the local orchestrator listens. Only http://127.0.0.1:<port> is accepted.',
  },
  orchestratorToken: {
    title: 'Orchestrator token',
    description:
      'The Orchestrator service buttons fill this in. If you set the Orchestrator up in a terminal, paste the token it prints.',
  },
  panelSide: {
    title: 'Panel side',
    description: 'Right and left sit next to the page (the page gets narrower). Top and bottom float over the page.',
  },
  panelSize: {
    title: 'Panel size (px)',
    description: 'Width for right/left, height for top/bottom. You can also drag the panel edge.',
  },
} as const;
