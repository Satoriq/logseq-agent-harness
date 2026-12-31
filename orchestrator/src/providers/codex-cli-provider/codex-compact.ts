import { toMilliseconds } from '../../../../core/src/shared/units.ts';
import type { CodexSession } from '../../chats/chat-store/index.ts';
import type { CompactRequest } from '../provider-types.ts';
import { AppServerTurn } from './app-server.ts';
import { MAX_STDERR_CHARS } from './codex-cli-provider-constants.ts';
import { createCodexProcessEnvironment, withCodexHome } from './codex-process.ts';
import type { KeptCodexHome } from './kept-codex-home.ts';

const COMPACT_TIMEOUT_MS = toMilliseconds({ minutes: 9 });

type CompactOptions = Pick<CompactRequest, 'model' | 'signal'> & {
  binaryPath: string;
  cwd: string;
  home: KeptCodexHome;
  session: CodexSession;
};

/** Summarizes a saved thread without starting a new user turn or granting access to Logseq. */
export async function compactCodexSession(options: CompactOptions): Promise<void> {
  const environment = createCodexProcessEnvironment();
  const { home, release } = await options.home.borrow();
  if (!home) throw new Error('Manual compaction needs the Codex App Server and a local Codex login.');

  try {
    const server = createCompaction(options, withCodexHome(environment, home));
    let isCompleted = false;
    await server.run((event) => {
      if (event.type === 'turn.completed') isCompleted = true;
    });
    if (server.resumeFailed) throw new Error('Codex could not find this chat’s saved session.');

    if (server.failure || !isCompleted) {
      throw new Error(server.failure ?? 'Codex stopped before compaction finished.');
    }
  } finally {
    await release();
  }
}

function createCompaction(
  { binaryPath, cwd, session, model, signal }: CompactOptions,
  environment: NodeJS.ProcessEnv,
): AppServerTurn {
  return new AppServerTurn(
    {
      name: 'codex',
      binaryPath,
      cwd,
      environment,
      input: '',
      signal: AbortSignal.any([signal, AbortSignal.timeout(COMPACT_TIMEOUT_MS)]),
      maxStderrCharacters: MAX_STDERR_CHARS,
    },
    {
      compactOnly: true,
      resumeSessionId: session.id,
      model,
      resetModel: session.model !== 'default' && model === 'default',
      effort: 'auto',
      web: false,
      imageGeneration: false,
      allowedTools: [],
      orchestratorUrl: '',
      systemPromptFile: '',
    },
  );
}
