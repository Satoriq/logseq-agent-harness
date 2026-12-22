import { BYTES_PER_KIB } from '../../../../core/src/shared/units.ts';

/**
 * Splits a single-file ONNX model into a small graph and its weights, without copying the weights.
 *
 * ONNX Runtime copies a model file into its WebAssembly memory, and that memory never shrinks: a
 * 567 MB file left Logseq about 3 GB larger. Weights in a separate file go straight to the GPU. So
 * each large weight here becomes a reference (offset and length) into the original file's bytes.
 *
 * An ONNX file is one protobuf message; the numbers below are its published field numbers.
 */
const FIELD = {
  modelGraph: 7,
  graphInitializer: 5,
  tensorRawData: 9,
  tensorExternalData: 13,
  tensorDataLocation: 14,
  entryKey: 1,
  entryValue: 2,
} as const;
const WIRE = { varint: 0, fixed64: 1, bytes: 2, fixed32: 5 } as const;
const FIXED_BYTES: Readonly<Record<number, number>> = { [WIRE.fixed64]: 8, [WIRE.fixed32]: 4 };
const WIRE_TYPES = 8;
const DATA_LOCATION_EXTERNAL = 1;
const VARINT_BASE = 128;
const MAX_VARINT_BYTES = 10;
/** Smaller values are shapes and constants the runtime reads while it plans the graph. */
const MIN_SEPARATE_BYTES = BYTES_PER_KIB;

type Field = { number: number; wire: number; start: number; contentStart: number; end: number };

export type SeparatedModel = { graph: Uint8Array<ArrayBuffer>; separatedWeights: number };

function readVarint(bytes: Uint8Array, start: number): { value: number; end: number } {
  let value = 0;
  let scale = 1;

  for (let index = 0; index < MAX_VARINT_BYTES; index += 1) {
    const byte = bytes[start + index];
    if (byte === undefined) break;

    value += (byte % VARINT_BASE) * scale;
    scale *= VARINT_BASE;
    if (byte < VARINT_BASE) return { value, end: start + index + 1 };
  }

  throw new Error('ONNX model: a number is cut off');
}

function readField(bytes: Uint8Array, start: number): Field {
  const tag = readVarint(bytes, start);
  const number = Math.floor(tag.value / WIRE_TYPES);
  const wire = tag.value % WIRE_TYPES;

  if (wire === WIRE.varint) {
    return { number, wire, start, contentStart: tag.end, end: readVarint(bytes, tag.end).end };
  }

  if (wire === WIRE.bytes) {
    const length = readVarint(bytes, tag.end);
    return { number, wire, start, contentStart: length.end, end: length.end + length.value };
  }

  const size = FIXED_BYTES[wire];
  if (size === undefined) throw new Error('ONNX model: unknown field type');

  return { number, wire, start, contentStart: tag.end, end: tag.end + size };
}

function readFields(bytes: Uint8Array, start: number, end: number): Field[] {
  const fields: Field[] = [];

  for (let position = start; position < end;) {
    const field = readField(bytes, position);
    if (field.end > end) throw new Error('ONNX model: a field is cut off');

    fields.push(field);
    position = field.end;
  }

  return fields;
}

function varint(value: number): Uint8Array {
  const bytes: number[] = [];
  let rest = value;

  while (rest >= VARINT_BASE) {
    bytes.push((rest % VARINT_BASE) + VARINT_BASE);
    rest = Math.floor(rest / VARINT_BASE);
  }

  return Uint8Array.from([...bytes, rest]);
}

const byteLength = (parts: readonly Uint8Array[]): number => parts.reduce((sum, part) => sum + part.byteLength, 0);

function message(number: number, content: readonly Uint8Array[]): Uint8Array[] {
  return [varint(number * WIRE_TYPES + WIRE.bytes), varint(byteLength(content)), ...content];
}

function externalEntry(key: string, value: string): Uint8Array[] {
  const encoder = new TextEncoder();
  return message(FIELD.tensorExternalData, [
    ...message(FIELD.entryKey, [encoder.encode(key)]),
    ...message(FIELD.entryValue, [encoder.encode(value)]),
  ]);
}

/** The same weight, pointing at its bytes in the original file; undefined keeps it as it is. */
function separatedTensor(bytes: Uint8Array, tensor: Field, location: string): Uint8Array[] | undefined {
  const fields = readFields(bytes, tensor.contentStart, tensor.end);
  const raw = fields.find((field) => field.number === FIELD.tensorRawData);
  if (raw === undefined || raw.end - raw.contentStart < MIN_SEPARATE_BYTES) return undefined;

  return message(FIELD.graphInitializer, [
    ...fields.filter((field) => field !== raw).map((field) => bytes.subarray(field.start, field.end)),
    ...externalEntry('location', location),
    ...externalEntry('offset', String(raw.contentStart)),
    ...externalEntry('length', String(raw.end - raw.contentStart)),
    varint(FIELD.tensorDataLocation * WIRE_TYPES + WIRE.varint),
    varint(DATA_LOCATION_EXTERNAL),
  ]);
}

function joined(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const result = new Uint8Array(byteLength(parts));
  let offset = 0;

  for (const part of parts) {
    result.set(part, offset);
    offset += part.byteLength;
  }

  return result;
}

/** `location` is the name under which the caller gives the runtime the original file's bytes. */
export function separateOnnxWeights(bytes: Uint8Array, location: string): SeparatedModel {
  let separatedWeights = 0;

  const graphField = (field: Field): Uint8Array[] => {
    const separated = field.number === FIELD.graphInitializer ? separatedTensor(bytes, field, location) : undefined;
    if (separated === undefined) return [bytes.subarray(field.start, field.end)];

    separatedWeights += 1;
    return separated;
  };

  const parts = readFields(bytes, 0, bytes.byteLength).flatMap((field) =>
    field.number === FIELD.modelGraph
      ? message(FIELD.modelGraph, readFields(bytes, field.contentStart, field.end).flatMap(graphField))
      : [bytes.subarray(field.start, field.end)],
  );
  return { graph: joined(parts), separatedWeights };
}
