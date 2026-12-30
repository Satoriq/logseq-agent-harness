/** A small TeX subset. Only fixed MathML element names and plain text reach the DOM. */
const MATH_NS = 'http://www.w3.org/1998/Math/MathML';
const MAX_LENGTH = 4096;
const MAX_DEPTH = 32;
const symbols = new Map(Object.entries({
  times: '×', cdot: '⋅', div: '÷', pm: '±', approx: '≈', equiv: '≡', neq: '≠', ne: '≠',
  le: '≤', leq: '≤', ge: '≥', geq: '≥', to: '→', rightarrow: '→', implies: '⇒',
  propto: '∝', infty: '∞', sum: '∑', prod: '∏', int: '∫', partial: '∂', nabla: '∇',
  circ: '∘', '%': '%', '{': '{', '}': '}', degree: '°', ldots: '…',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε',
  zeta: 'ζ', eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ',
  nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ',
  phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ',
  Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
}));
const spacing = new Map(Object.entries({ ' ': '0.33em', ',': '0.17em', ';': '0.28em', quad: '1em', qquad: '2em' }));

type Tag = 'math' | 'mrow' | 'mi' | 'mn' | 'mo' | 'mtext' | 'mspace' | 'mfrac' | 'msqrt' | 'msub' | 'msup' | 'msubsup';

export function formula(doc: Document, source: string, display: boolean): Element | null {
  if (!source.trim() || source.length > MAX_LENGTH) return null;

  let pos = 0;
  function node(tag: Tag, ...children: (Element | string)[]): Element {
    const result = doc.createElementNS(MATH_NS, tag);
    result.append(...children);
    return result;
  }

  function peek(): string {
    while (/\s/u.test(source[pos] ?? '')) pos++;
    return source[pos] ?? '';
  }

  function invalid(): never {
    throw new SyntaxError('Unsupported formula');
  }

  function atom(depth: number, argument = false): Element {
    if (depth > MAX_DEPTH) invalid();
    const ch = peek();
    if (!ch || /[}^_$#&%]/u.test(ch)) invalid();
    pos++;
    if (ch === '{') {
      const group = row(depth + 1);
      if (peek() !== '}') invalid();
      pos++;
      return group;
    }
    if (ch === '\\') {
      const command = /^[a-zA-Z]+|^./u.exec(source.slice(pos))?.[0] ?? invalid();
      pos += command.length;
      const arg = () => atom(depth + 1, true);
      if (/^[dt]?frac$/u.test(command)) return node('mfrac', arg(), arg());
      if (command === 'sqrt') {
        if (peek() === '[') invalid();
        return node('msqrt', arg());
      }
      if (command === 'text' || command === 'mathrm') {
        const content = /^\s*\{([^{}\\]*)\}/u.exec(source.slice(pos)) ?? invalid();
        pos += content[0].length;
        return node('mtext', content[1] ?? '');
      }
      if (command === 'left' || command === 'right') return arg();
      if (/^(sin|cos|tan|ln|log|exp|lim|max|min)$/u.test(command)) return node('mi', command);
      const width = spacing.get(command);
      if (width) {
        const space = node('mspace');
        space.setAttribute('width', width);
        return space;
      }
      const symbol = symbols.get(command) ?? invalid();
      return node(/\p{L}/u.test(symbol) ? 'mi' : 'mo', symbol);
    }
    if (/\d/u.test(ch)) {
      const rest = argument ? '' : /^\d*(?:\.\d+)?/u.exec(source.slice(pos))?.[0] ?? '';
      pos += rest.length;
      return node('mn', ch + rest);
    }
    return node(/\p{L}/u.test(ch) ? 'mi' : 'mo', ch === '-' ? '−' : ch);
  }

  function row(depth: number): Element {
    const result = node('mrow');
    while (peek() && peek() !== '}') {
      const base = atom(depth);
      let sub: Element | undefined;
      let sup: Element | undefined;
      while (peek() === '_' || peek() === '^') {
        const lower = source[pos++] === '_';
        if (lower ? sub : sup) invalid();
        const script = atom(depth + 1, true);
        if (lower) sub = script;
        else sup = script;
      }
      if (sub && sup) result.append(node('msubsup', base, sub, sup));
      else if (sub) result.append(node('msub', base, sub));
      else if (sup) result.append(node('msup', base, sup));
      else result.append(base);
    }
    return result;
  }

  try {
    const math = node('math', row(0));
    if (pos !== source.length) return null;
    if (display) math.setAttribute('display', 'block');
    return math;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

