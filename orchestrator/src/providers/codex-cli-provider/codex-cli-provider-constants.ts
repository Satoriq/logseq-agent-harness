import type { ModelInfo } from '../provider-types.ts';

/** A reliable fallback when an older CLI has no bundled model catalog. */
export const CODEX_DEFAULT_MODEL: ModelInfo = { id: 'default', label: 'Codex (Automatic)', efforts: ['auto'] };

/** Why `/steer` is refused on a Windows computer that doesn't let the Orchestrator make symbolic links. */
export const STEER_NEEDS_DEVELOPER_MODE =
  'on this computer Codex can’t take a correction while it answers, because Windows blocks the links the Orchestrator needs for it. To allow them, search for “Developer Mode” in Windows Settings and turn it on. /steer then works from the next Codex reply. For now, remove /steer and send the text as a normal message: it waits until this reply is finished.';

export const IMAGE_STEP_LABEL = 'Generate image';

export const MAX_STDERR_CHARS = 4_000;

/** What a Codex turn says when the chosen Codex program isn't installed. */
export const CODEX_MISSING =
  'Codex is set up but its program is missing. Open Engine in the panel to pick the other Codex or see how to install it.';

/**
 * Codex's own system prompt asks for these notes, and the Orchestrator replaces that prompt. The panel shows them between the
 * steps and folds them away once the answer is there.
 */
export const NOTES_RULE =
  'When a request needs tools, write short notes in the `commentary` channel while you work: one or two sentences on what you are about to look for, then on what you found and what that changes. The user sees them between your steps, and they fold away when the answer comes, so the final answer has to make sense without them.';
