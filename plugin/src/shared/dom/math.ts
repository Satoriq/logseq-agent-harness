const MATH_NS = 'http://www.w3.org/1998/Math/MathML';
export type MathTag =
  'math' | 'mrow' | 'mi' | 'mn' | 'mo' | 'mtext' | 'mspace' | 'mfrac' | 'msqrt' | 'msub' | 'msup' | 'msubsup';

export function createMathElement(doc: Document, tag: MathTag) {
  return doc.createElementNS(MATH_NS, tag);
}
