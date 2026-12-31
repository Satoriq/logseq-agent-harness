import { MAX_LENGTH } from './formula.ts';

function closingMarker(first: string) {
  if (first.startsWith('\\[')) return '\\]';

  return first.startsWith('$$') ? '$$' : null;
}

export function displayMath(lines: readonly string[], start: number, fence: RegExp) {
  const first = (lines[start] ?? '').trim();
  const close = closingMarker(first);
  if (!close) return null;

  let source = first.slice(2);
  let end = start + 1;

  while (!source.includes(close)) {
    const continuation = lines[end]?.trim();
    if (!continuation || fence.test(continuation) || source.length > MAX_LENGTH) return null;

    source += `\n${continuation}`;
    end++;
  }

  if (!source.endsWith(close) || source.indexOf(close) !== source.length - 2) return null;

  return { source, end };
}
