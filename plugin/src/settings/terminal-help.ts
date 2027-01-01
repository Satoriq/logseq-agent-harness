import type { OrchestratorSetupCommands } from '../app/orchestrator-setup.ts';
import { createElement } from '../shared/dom/element.ts';

export function terminalHelp(doc: Document, setup: OrchestratorSetupCommands, target: 'service' | 'helper') {
  const { cli, install, uninstall, start, terminal } = setup;
  const helper = target === 'helper';
  const commands: [string, string | null | undefined][] = helper
    ? [
        ['Install or update the separate app', cli && `${cli} helper install`],
        ['Show or hide the app', cli && `${cli} helper toggle`],
        ['Uninstall the app', cli && `${cli} helper remove`],
      ]
    : [
        ['Install or repair the Orchestrator (bridge)', install],
        ['Start for this session only', start],
        ['Restart the installed service', cli && `${cli} agent restart`],
        ['Uninstall the service', uninstall],
      ];
  const rows = commands.flatMap(([label, command]) =>
    command
      ? [
          createElement(doc, 'strong', { text: label }),
          createElement(doc, 'code', { className: 'lsai-service-command', text: command }),
        ]
      : [],
  );
  return createElement(doc, 'details', {
    className: 'lsai-terminal-help',
    children: [
      createElement(doc, 'summary', {
        text: `Downloaded from GitHub in a browser? Buttons may fail. Use ${terminal}.`,
      }),
      createElement(doc, 'p', {
        text: 'Why use a terminal? Your operating system may mark browser downloads as untrusted. On macOS this is called quarantine. It can block the launchers these buttons rely on. Review the scripts before running them.',
      }),
      createElement(doc, 'a', {
        text: 'Review the scripts on GitHub',
        attributes: {
          href: 'https://github.com/Satoriq/logseq-agent-harness/tree/main/plugin/scripts',
          target: '_blank',
          rel: 'noopener noreferrer',
        },
      }),
      createElement(doc, 'p', {
        text: rows.length
          ? `Paste only the command you need into ${terminal}. No administrator rights required.`
          : (setup.reason ?? 'Logseq could not locate the bundled scripts.'),
      }),
      ...rows,
      !helper &&
        install !== null &&
        createElement(doc, 'p', {
          text: 'If the Orchestrator token setting is empty, paste the token printed during installation there. Keep it private.',
        }),
    ],
  });
}
