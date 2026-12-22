import assert from 'node:assert/strict';
import { test } from 'node:test';
import { separateOnnxWeights } from '../src/engine/gpu/onnx-weights.ts';

/** Just enough protobuf to write a small ONNX file and read the result back. */
const varint = (value: number): number[] =>
  value < 128 ? [value] : [(value % 128) + 128, ...varint(Math.floor(value / 128))];
const field = (number: number, content: Iterable<number>): number[] => {
  const bytes = [...content];
  return [...varint(number * 8 + 2), ...varint(bytes.length), ...bytes];
};
const text = (value: string): Uint8Array => new TextEncoder().encode(value);
const tensor = (name: string, raw: Uint8Array): number[] => [...[0x10, 1], ...field(8, text(name)), ...field(9, raw)];

type Read = { number: number; value: number | Uint8Array };

function read(bytes: Uint8Array): Read[] {
  const fields: Read[] = [];
  let at = 0;
  const number = (): number => {
    let value = 0;
    for (let scale = 1; ; scale *= 128) {
      const byte = bytes[at++]!;
      value += (byte % 128) * scale;
      if (byte < 128) return value;
    }
  };
  while (at < bytes.length) {
    const tag = number();
    if (tag % 8 === 0) fields.push({ number: Math.floor(tag / 8), value: number() });
    else {
      const length = number();
      fields.push({ number: Math.floor(tag / 8), value: bytes.subarray(at, at + length) });
      at += length;
    }
  }
  return fields;
}

const all = (fields: Read[], number: number) =>
  fields.filter((item) => item.number === number).map((item) => item.value);
const inner = (value: number | Uint8Array | undefined) => read(value as Uint8Array);
const string = (value: number | Uint8Array | undefined) => new TextDecoder().decode(value as Uint8Array);

test('large weights become references into the original file; small ones and everything else stay', () => {
  const big = Uint8Array.from({ length: 5_000 }, (_, index) => index % 251);
  const small = Uint8Array.from([1, 2, 3, 4]);
  const graph = [
    ...field(1, text('node')),
    ...field(5, tensor('big', big)),
    ...field(5, tensor('small', small)),
    ...field(2, text('graph')),
  ];
  const file = Uint8Array.from([
    0x08,
    7,
    ...field(2, text('producer')),
    ...field(7, graph),
    ...field(8, text('opset')),
  ]);
  const result = separateOnnxWeights(file, 'model.onnx');
  assert.equal(result.separatedWeights, 1);
  assert.ok(result.graph.byteLength < 300, 'the weights are not in the graph');

  const model = read(result.graph);
  assert.deepEqual(
    model.map((item) => item.number),
    [1, 2, 7, 8],
  );
  const parts = inner(all(model, 7)[0]);
  assert.deepEqual(
    parts.map((item) => item.number),
    [1, 5, 5, 2],
  );
  const [first, second] = all(parts, 5).map(inner);
  assert.equal(string(all(first!, 8)[0]), 'big');
  assert.deepEqual(all(first!, 9), [], 'no inline bytes are left');
  assert.deepEqual(all(first!, 14), [1], 'marked as external');
  const entries = Object.fromEntries(
    all(first!, 13).map((entry) => [string(all(inner(entry), 1)[0]), string(all(inner(entry), 2)[0])]),
  );
  assert.equal(entries.location, 'model.onnx');
  const offset = Number(entries.offset);
  assert.deepEqual(file.subarray(offset, offset + Number(entries.length)), big);
  assert.deepEqual(all(second!, 9)[0], small);
});

test('a cut-off model file is refused instead of loaded half', () => {
  const file = Uint8Array.from(field(7, field(5, tensor('big', new Uint8Array(3_000)))));
  assert.throws(() => separateOnnxWeights(file.subarray(0, 2_000), 'model.onnx'), /cut off/);
});
