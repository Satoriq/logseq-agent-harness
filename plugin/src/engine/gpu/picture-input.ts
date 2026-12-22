import { toBytes } from '../../../../core/src/shared/units.ts';
import { isRecord } from '../../../../core/src/shared/guards.ts';
import { NATIVE_CHAT_IMAGE_MEDIA_TYPES } from './native-models.ts';

/** One picture file to embed. */
export type PictureInput = { mediaType: string; data: ArrayBuffer };

export const MAX_PICTURE_BYTES = toBytes({ mebibytes: 16 });

export function isPictureInput(value: unknown): value is PictureInput {
  return (
    isRecord(value) &&
    typeof value.mediaType === 'string' &&
    NATIVE_CHAT_IMAGE_MEDIA_TYPES.includes(value.mediaType) &&
    value.data instanceof ArrayBuffer &&
    value.data.byteLength > 0 &&
    value.data.byteLength <= MAX_PICTURE_BYTES
  );
}
