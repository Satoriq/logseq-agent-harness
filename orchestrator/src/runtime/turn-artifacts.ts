import { UUID_PATTERN as TURN, isUuid } from '../../../core/src/shared/guards.ts';
import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

const TURN_ARTIFACT_NAME = /^(?:mcp-|system-|image-|blocks-)([0-9a-f-]{36})(?:[.-]|$)/i;

/**
 * Files in `run/` contain short-lived prompts, MCP tokens, image bytes, or a pending write.
 * Their names are entirely orchestrator-generated, so cleanup never follows a user-controlled path.
 */
const TURN_ARTIFACT = new RegExp(
  `^(?:mcp-${TURN}\\.json|system-${TURN}\\.md|image-${TURN}-\\d+\\.(?:jpg|png|gif|webp)|blocks-${TURN}-${TURN}\\.md)$`,
  'i',
);
const LEGACY_BLOCKS = new RegExp(`^blocks-${TURN}\\.md$`, 'i');

/** `codex-<process id>-<random>`. Earlier Orchestrators left the process id out. */
const CODEX_HOME = /^codex-(?:(\d+)-)?[a-z0-9]{6}$/i;

/** Codex's private folders carry the Orchestrator's process id, so another Orchestrator can tell which ones are in use. */
export function codexHomePrefix(): string {
  return `codex-${process.pid}-`;
}

function isRunning(processId: number): boolean {
  try {
    return process.kill(processId, 0);
  } catch (error) {
    // EPERM: it runs, under another user.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function isAbandonedCodexHome(name: string): boolean {
  const match = CODEX_HOME.exec(name);
  if (!match) return false;

  const [, owner] = match;
  return owner === undefined || Number(owner) === process.pid || !isRunning(Number(owner));
}

function turnFromArtifact(artifactName: string): string | null {
  const match = TURN_ARTIFACT_NAME.exec(artifactName);
  return match?.[1] && isUuid(match[1]) ? match[1].toLowerCase() : null;
}

async function artifactNamesIn(directoryPath: string): Promise<string[]> {
  try {
    return await readdir(directoryPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];

    throw error;
  }
}

/** Erases artifacts whose turn belongs to a chat being deleted. */
export async function removeRunArtifactsForTurns(directoryPath: string, turnIds: readonly string[]): Promise<void> {
  const normalizedTurnIds = new Set(turnIds.filter((turnId) => isUuid(turnId)).map((turnId) => turnId.toLowerCase()));
  if (normalizedTurnIds.size === 0) return;

  const artifactNames = await artifactNamesIn(directoryPath);
  await Promise.all(
    artifactNames
      .filter(
        (artifactName) =>
          TURN_ARTIFACT.test(artifactName) && normalizedTurnIds.has(turnFromArtifact(artifactName) ?? ''),
      )
      .map((artifactName) => rm(join(directoryPath, artifactName), { force: true })),
  );
}

/** A crash cannot run normal finally blocks. Before accepting work after restart, remove only known orchestrator temporary names. */
export async function removeStaleRunArtifacts(directoryPath: string): Promise<void> {
  const artifactNames = await artifactNamesIn(directoryPath);
  await Promise.all(
    artifactNames
      .filter((artifactName) => TURN_ARTIFACT.test(artifactName) || LEGACY_BLOCKS.test(artifactName))
      .map((artifactName) => rm(join(directoryPath, artifactName), { force: true })),
  );
  // The login inside is a link: removing the folder leaves the user's own file alone.
  await Promise.all(
    artifactNames
      .filter(isAbandonedCodexHome)
      .map((artifactName) => rm(join(directoryPath, artifactName), { recursive: true, force: true })),
  );
}
