import { nativeError } from './transformers-runtime.ts';

function parseVector(value: unknown): number[] {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    !value.every((item) => typeof item === 'number' && Number.isFinite(item))
  ) {
    throw nativeError('embedding model returned an invalid vector');
  }

  return value as number[];
}

/** Checks a model's output: one finite vector per input, all of one size. */
export function parseVectors(value: unknown, count: number): number[][] {
  if (!Array.isArray(value) || value.length !== count) {
    throw nativeError('embedding model returned an unexpected vector count');
  }

  const output = value.map(parseVector);
  const dimension = output[0]?.length ?? 0;

  if (dimension === 0 || output.some((item) => item.length !== dimension)) {
    throw nativeError('embedding model returned inconsistent vector dimensions');
  }

  return output;
}
