import { objectInput } from '../../../../core/src/tools/input-schema.ts';
import { chainOf } from '../../../../core/src/graph/graph-entities.ts';
import type { GNode } from '../../../../core/src/graph/graph-entities.ts';
import { mentionsTag } from '../../../../core/src/tools/graph-write-text.ts';
import { renderReferenceText } from '../../../../core/src/tools/graph-read-rendering.ts';
import { projectReaderWarnings } from '../../../../core/src/projects/project-readers.ts';
import { plural } from '../../../../core/src/shared/text-format.ts';

import { normalizeBlockText, reviewProposedText } from '../proposed-text/index.ts';
import { BLOCK_REF_DESCRIPTION } from '../read-only/block-ref-constants.ts';
import {
  assertOnlyFields,
  declinedText,
  hasMethods,
  hasWritePorts,
  requireApproval,
  runReviewedWrite,
  VisibleNotes,
  WriteStopped,
} from '../reviewed-write/index.ts';
import type { ReviewedWritePorts } from '../reviewed-write/index.ts';
import { argString, ToolInputError } from '../tool-runner/index.ts';
import type { ToolContext, ToolDef, ToolOutput } from '../tool-runner/index.ts';
import { UPDATE_WRITE_TEXT } from './reviewed-update-write-constants.ts';

export const PLUGIN_ENGINE_UPDATE_BLOCK_TOOL = 'update_block';

const MAX_REFERENCE_CHARS = 64;
const MAX_TEXT_CHARS = 10_000;

export type SdkUpdateBlockEditor = {
  updateBlock(uuid: string, content: string): Promise<void>;
};

export type PluginEngineReviewedUpdateWriteOptions = ReviewedWritePorts & {
  editor: SdkUpdateBlockEditor;
  resolveBlockRef: (reference: string, context: ToolContext) => string;
};

class UpdateBlock {
  readonly #options: PluginEngineReviewedUpdateWriteOptions;
  readonly #notes: VisibleNotes;

  constructor(options: PluginEngineReviewedUpdateWriteOptions) {
    this.#options = options;
    this.#notes = new VisibleNotes(options);
  }

  async run(args: Record<string, unknown>, context: ToolContext): Promise<ToolOutput> {
    assertOnlyFields(args, ['block_ref', 'text'], (field) => `"${field}" is not supported by native update_block`);
    requireApproval(context);
    const reference = argString(args, 'block_ref', { required: true, max: MAX_REFERENCE_CHARS });
    const uuid = this.#options.resolveBlockRef(reference, context);
    const after = normalizeBlockText(argString(args, 'text', { required: true, max: MAX_TEXT_CHARS }));
    const node = await this.#target(uuid, context);
    // Logseq stores links as [[uuid]]; the card and the tag checks use titles.
    const before = renderReferenceText(node.title, node.refs, new Map());
    if (before === after) throw new ToolInputError('The block already has that text.');

    await this.#assertKeepsReferences(node, context);
    this.#assertKeepsPrivacyTags(node, before, after);
    const warnings = await reviewProposedText(after, {
      reader: this.#options.reader,
      policy: this.#options.policy,
      locality: context.locality,
      existingTags: node.tags.map((tag) => tag.title),
    });
    const readers = await projectReaderWarnings(this.#options, { notes: [node], locality: context.locality });
    return runReviewedWrite(context, this.#options.audit, {
      tool: PLUGIN_ENGINE_UPDATE_BLOCK_TOOL,
      noun: 'edit',
      card: this.#notes.cardFor(
        {
          title: UPDATE_WRITE_TEXT.title,
          target: `a block on page "${chainOf(node).at(-1)?.title ?? '?'}"`,
          body: { kind: 'diff', before, after },
          warnings: [...warnings, ...readers],
        },
        { places: [node], locality: context.locality },
      ),
      targetUuids: [uuid],
      apply: async (change) => {
        const current = await this.#target(uuid, context);

        if (current.title !== node.title) {
          throw new ToolInputError('The target block changed while approval was open. Read it again first.');
        }

        if (change.isStopped()) throw new WriteStopped(declinedText({ noun: 'edit' }, true));

        await this.#options.editor.updateBlock(uuid, after);
        return UPDATE_WRITE_TEXT.applied;
      },
    });
  }

  async #target(uuid: string, context: ToolContext): Promise<GNode> {
    await this.#options.ensureGraph();
    const node = await this.#notes.block(uuid, context.locality);
    if (!node) throw new ToolInputError('The target block is unavailable.');

    return node;
  }

  /**
   * A link the model saw as [hidden] can't be kept in its new text, so an
   * edit would silently remove it: such a block is left to the user.
   */
  async #assertKeepsReferences(block: GNode, context: ToolContext): Promise<void> {
    if (block.refs.some((ref) => !ref.isPage)) {
      throw new ToolInputError(
        'This block contains block references, which native edits cannot keep yet. Ask the user to edit it.',
      );
    }

    const referenced = await this.#options.reader.byIds(block.refs.map((ref) => ref.id));
    const hiddenLinks = referenced.filter((node) => !this.#notes.canSee(node, context.locality)).length;
    if (hiddenLinks === 0) return;

    throw new ToolInputError(
      `This block links to ${hiddenLinks} ${plural(hiddenLinks, 'note')} you can't see, and an edit would remove ${hiddenLinks === 1 ? 'that link' : 'those links'}. Ask the user to edit it.`,
    );
  }

  /** Dropping #private (or another privacy tag) from the text would remove the tag. */
  #assertKeepsPrivacyTags(block: GNode, before: string, after: string): void {
    const dropped = block.tags.find(
      (tag) =>
        this.#options.policy.isProtectedTag(tag.title, tag.above) &&
        mentionsTag(before, tag.title) &&
        !mentionsTag(after, tag.title),
    );
    if (!dropped) return;

    throw new ToolInputError(
      `The new text drops #${dropped.title}, one of the user's privacy tags; only the user may remove it. Keep it in the text.`,
    );
  }
}

/** Native block text edit (links, tags, several lines), always mediated by the existing card UI. */
export function pluginEngineReviewedUpdateWriteTool(options: PluginEngineReviewedUpdateWriteOptions): ToolDef {
  if (
    !hasWritePorts(options) ||
    !hasMethods(options.editor, ['updateBlock']) ||
    !hasMethods(options, ['resolveBlockRef'])
  ) {
    throw new Error(
      'plugin-engine reviewed update write requires reader, policy, graph guard, editor, audit, and block-reference ports',
    );
  }

  const update = new UpdateBlock(options);
  return {
    name: PLUGIN_ENGINE_UPDATE_BLOCK_TOOL,
    kind: 'write',
    chatOnly: true,
    description: UPDATE_WRITE_TEXT.description,
    inputSchema: objectInput(
      {
        block_ref: { type: 'string', description: BLOCK_REF_DESCRIPTION },
        text: { type: 'string', description: UPDATE_WRITE_TEXT.text },
      },
      ['block_ref', 'text'],
    ),
    label: () => 'proposing a block edit',
    run: (args, context) => update.run(args, context),
  };
}
