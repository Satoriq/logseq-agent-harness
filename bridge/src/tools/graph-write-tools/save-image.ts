import { randomUUID } from 'node:crypto';
import { unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ImageAttachment, ImageMediaType } from '../../../../core/src/contracts/chat-records.ts';
import { PROJECT_HEADING } from '../../../../core/src/contracts/projects.ts';
import { objectInput } from '../../../../core/src/tools/input-schema.ts';
import { imageTypeFromBytes } from '../../shared/image-signatures.ts';
import { oneLine, quoteText, tagsEdn } from '../graph-write-text.ts';
import { argInt, argString, ToolInputError } from '../tool-contracts/index.ts';
import type { ToolDef } from '../tool-contracts/index.ts';
import type { ApprovalFlow, WriteCall } from './approval-flow.ts';
import { accessOptions, targetWithAccess } from './graph-tags.ts';
import { WRITE_CARD_TITLE } from './graph-write-tools-constants.ts';
import { headingPlace } from './insert-place.ts';
import type { InsertPlace } from './insert-place.ts';
import type { Applied, Prepared, WriteToolDeps } from './types.ts';
import { refuseLooseningTags, textWarnings } from './written-content.ts';

const SAVE_IMAGE_TOOL = 'save_image';
const MAX_DESCRIPTION_CHARS = 1000;
const MAX_IMAGE_NUMBER = 100;
const FILE_EXTENSIONS: Readonly<Record<ImageMediaType, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

type ChatImages = NonNullable<WriteToolDeps['chatImages']>;
type ImageFile = { bytes: Buffer; extension: string; name: string };
type ImageInsert = { place: InsertPlace; description: string; file: ImageFile };

/** The bytes decide the file's type. The name is only for the user's card. */
function imageFile({ data, name }: ImageAttachment): ImageFile {
  const bytes = Buffer.from(data, 'base64');
  const type = imageTypeFromBytes(bytes);
  if (!type) throw new ToolInputError('This image can not be saved.');

  return { bytes, extension: FILE_EXTENSIONS[type], name };
}

async function chosenImage({ toolArguments, toolContext }: WriteCall, chatImages: ChatImages): Promise<ImageFile> {
  const number = argInt(toolArguments, 'image', { min: 1, max: MAX_IMAGE_NUMBER, fallback: 1 });
  const images = toolContext.chatId === undefined ? [] : await chatImages(toolContext.chatId);
  const image = images.at(-number);
  if (!image) throw new ToolInputError('There is no such image in this chat. The user can attach it with +.');

  return imageFile(image);
}

type ImageTarget = { options: Record<string, string>; box: string | null };

/**
 * The command for images can't mark one. So an image from a local chat goes into a block that is marked
 * already, and no cloud model can read it at any moment.
 */
async function imageTarget(call: WriteCall, { place, description }: ImageInsert): Promise<ImageTarget> {
  const { writer, toolContext } = call;
  const options = (await place.finalOptions?.(writer)) ?? place.options;
  if (toolContext.locality !== 'local') return { options, box: null };

  const added = await writer.apply(['upsert', 'block'], {
    ...{ ...options, pos: 'last-child', content: description },
    ...(await accessOptions(call)),
  });
  const [box] = await writer.resultUuids(added);
  if (!box) throw new Error('the image could not be saved');

  return { options: { 'target-uuid': box.toLowerCase() }, box };
}

/** Logseq copies the file into the graph, so ours is needed only while the command runs. */
async function applyImage(call: WriteCall, insert: ImageInsert): Promise<Applied> {
  const { writer } = call;
  const { place, description, file } = insert;
  const { options: target, box } = await imageTarget(call, insert);
  const path = join(writer.dependencies.runDir, `image-${randomUUID()}-1.${file.extension}`);
  await writeFile(path, file.bytes, { mode: 0o600 });

  try {
    const saved = await writer.apply(['upsert', 'asset'], { path, ...target, pos: 'last-child', content: description });
    const uuids = await writer.resultUuids(saved);

    for (const uuid of place.aiTagTitle ? uuids : []) {
      await writer.apply(['upsert', 'block'], { uuid, 'update-tags': tagsEdn([place.aiTagTitle as string]) });
    }

    return {
      summary: `saved the image${uuids.map((uuid) => ` [id:${uuid}]`).join('')}`,
      short: 'saved the image',
      targetUuids: [...place.targetUuids, ...uuids],
      created: uuids,
    };
  } catch (error) {
    if (box) await writer.run(['remove', 'block'], { uuid: box });

    throw error;
  } finally {
    await unlink(path).catch(() => undefined);
  }
}

async function prepareImage(call: WriteCall, chatImages: ChatImages): Promise<Prepared> {
  const { toolArguments, notes } = call;
  const description = oneLine(argString(toolArguments, 'description', { required: true, max: MAX_DESCRIPTION_CHARS }));
  if (description === '') throw new ToolInputError('"description" is empty');

  refuseLooseningTags(notes.policy, description);
  const file = await chosenImage(call, chatImages);
  const place = await headingPlace(call, PROJECT_HEADING.designs);
  return {
    approval: {
      tool: SAVE_IMAGE_TOOL,
      title: WRITE_CARD_TITLE.saveImage,
      target: targetWithAccess(call, `${quoteText(file.name)} ${place.target}`),
      body: { kind: 'text', text: description },
      warnings: await textWarnings(notes, description),
    },
    targetUuids: place.targetUuids,
    apply: () => applyImage(call, { place, description, file }),
  };
}

export function saveImageTool(approvals: ApprovalFlow, chatImages: ChatImages): ToolDef {
  return {
    name: SAVE_IMAGE_TOOL,
    kind: 'write',
    // An app can't pass on a picture that was pasted into it.
    chatOnly: true,
    description:
      'Propose saving an image that the user attached to this chat, under "Designs" of the project. ' +
      'Search finds it by its description, so say what it shows. The user must approve it.',
    inputSchema: objectInput(
      {
        description: { type: 'string', description: 'What the image shows, in one or two sentences' },
        image: {
          type: 'integer',
          minimum: 1,
          description: '1 is the newest image in this chat (default), 2 the one before',
        },
        project: { type: 'string', description: 'Name of the project, if this chat has none' },
      },
      ['description'],
    ),
    label: () => 'proposing to save an image',
    run: approvals.runner(SAVE_IMAGE_TOOL, (call) => prepareImage(call, chatImages)),
  };
}
