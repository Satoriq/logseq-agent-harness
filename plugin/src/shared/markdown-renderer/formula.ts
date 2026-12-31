/** A small TeX subset. Only fixed MathML element names and plain text reach the DOM. */
import { createMathElement, type MathTag as Tag } from '../dom/math.ts';
import { setAttributes } from '../dom/element.ts';

const DECIMALS = /^\d*(?:\.\d+)?/u;
const DIGIT = /\d/u;
const LETTER = /\p{L}/u;
const OPERATOR = /^(sin|cos|tan|ln|log|exp|lim|max|min)$/u;
const TEXT_GROUP = /^\s*\{([^{}\\]*)\}/u;
const FRACTION = /^[dt]?frac$/u;
const COMMAND = /^[a-zA-Z]+|^./u;
const INVALID_ATOM = /[}^_$#&%]/u;
const SPACE = /\s/u;

export const MAX_LENGTH = 4096;
const MAX_DEPTH = 32;
const symbols = new Map(
  Object.entries({
    times: '×',
    cdot: '⋅',
    div: '÷',
    pm: '±',
    approx: '≈',
    equiv: '≡',
    neq: '≠',
    ne: '≠',
    le: '≤',
    leq: '≤',
    ge: '≥',
    geq: '≥',
    to: '→',
    rightarrow: '→',
    implies: '⇒',
    propto: '∝',
    infty: '∞',
    sum: '∑',
    prod: '∏',
    int: '∫',
    partial: '∂',
    nabla: '∇',
    circ: '∘',
    '%': '%',
    '{': '{',
    '}': '}',
    degree: '°',
    ldots: '…',
    alpha: 'α',
    beta: 'β',
    gamma: 'γ',
    delta: 'δ',
    epsilon: 'ϵ',
    varepsilon: 'ε',
    zeta: 'ζ',
    eta: 'η',
    theta: 'θ',
    iota: 'ι',
    kappa: 'κ',
    lambda: 'λ',
    mu: 'μ',
    nu: 'ν',
    xi: 'ξ',
    pi: 'π',
    rho: 'ρ',
    sigma: 'σ',
    tau: 'τ',
    upsilon: 'υ',
    phi: 'ϕ',
    varphi: 'φ',
    chi: 'χ',
    psi: 'ψ',
    omega: 'ω',
  }),
);
symbols.set('Gamma', 'Γ');
symbols.set('Delta', 'Δ');
symbols.set('Theta', 'Θ');
symbols.set('Lambda', 'Λ');
symbols.set('Xi', 'Ξ');
symbols.set('Pi', 'Π');
symbols.set('Sigma', 'Σ');
symbols.set('Phi', 'Φ');
symbols.set('Psi', 'Ψ');
symbols.set('Omega', 'Ω');

const spacing = new Map(Object.entries({ ' ': '0.33em', ',': '0.17em', ';': '0.28em', quad: '1em', qquad: '2em' }));

export function formula(doc: Document, source: string, display: boolean): Element | null {
  if (!source.trim() || source.length > MAX_LENGTH) return null;

  return new FormulaParser(doc, source).render(display);
}

class FormulaParser {
  #pos = 0;
  readonly #source: string;
  readonly #doc: Document;
  constructor(doc: Document, source: string) {
    this.#doc = doc;
    this.#source = source;
  }

  #node(tag: Tag, ...children: (Element | string)[]): Element {
    const result = createMathElement(this.#doc, tag);
    result.append(...children);
    return result;
  }

  #peek(): string {
    while (SPACE.test(this.#source[this.#pos] ?? '')) this.#pos++;
    return this.#source[this.#pos] ?? '';
  }

  #invalid(): never {
    throw new SyntaxError('Unsupported formula');
  }

  #atom(depth: number, argument = false): Element {
    if (depth > MAX_DEPTH) this.#invalid();

    const ch = this.#peek();
    if (!ch || INVALID_ATOM.test(ch)) this.#invalid();

    this.#pos++;

    if (ch === '{') {
      const group = this.#row(depth + 1);
      if (this.#peek() !== '}') this.#invalid();

      this.#pos++;
      return group;
    }

    if (ch === '\\') {
      return this.#parseCommand(depth);
    }

    return this.#literal(ch, argument);
  }

  #row(depth: number): Element {
    const result = this.#node('mrow');

    while (this.#peek() && this.#peek() !== '}') {
      const base = this.#atom(depth);
      result.append(this.#scripted(base, depth));
    }

    return result;
  }

  #parseCommand(depth: number): Element {
    const command = COMMAND.exec(this.#source.slice(this.#pos))?.[0] ?? this.#invalid();
    this.#pos += command.length;
    const arg = () => this.#atom(depth + 1, true);
    if (FRACTION.test(command)) return this.#node('mfrac', arg(), arg());

    if (command === 'sqrt') {
      if (this.#peek() === '[') this.#invalid();

      return this.#node('msqrt', arg());
    }

    return this.#namedCommand(command, arg);
  }
  #symbolNode(command: string): Element {
    const width = spacing.get(command);

    if (width) {
      const space = this.#node('mspace');
      setAttributes(space, { width });
      return space;
    }

    const symbol = symbols.get(command) ?? this.#invalid();
    return this.#node(LETTER.test(symbol) ? 'mi' : 'mo', symbol);
  }

  #scripted(base: Element, depth: number): Element {
    let sub: Element | undefined;
    let sup: Element | undefined;

    while (this.#peek() === '_' || this.#peek() === '^') {
      const lower = this.#source[this.#pos++] === '_';
      if (lower ? sub : sup) this.#invalid();

      const script = this.#atom(depth + 1, true);
      if (lower) sub = script;
      else sup = script;
    }

    if (sub && sup) return this.#node('msubsup', base, sub, sup);
    else if (sub) return this.#node('msub', base, sub);
    else if (sup) return this.#node('msup', base, sup);

    return base;
  }
  render(display: boolean): Element | null {
    try {
      const math = this.#node('math', this.#row(0));
      if (this.#pos !== this.#source.length) return null;
      if (display) setAttributes(math, { display: 'block' });

      return math;
    } catch (error) {
      if (error instanceof SyntaxError) return null;

      throw error;
    }
  }
  #literal(ch: string, argument: boolean): Element {
    if (DIGIT.test(ch)) {
      const rest = argument ? '' : (DECIMALS.exec(this.#source.slice(this.#pos))?.[0] ?? '');
      this.#pos += rest.length;
      return this.#node('mn', ch + rest);
    }

    return this.#node(LETTER.test(ch) ? 'mi' : 'mo', ch === '-' ? '−' : ch);
  }
  #namedCommand(command: string, arg: () => Element): Element {
    if (command === 'text' || command === 'mathrm') {
      const content = TEXT_GROUP.exec(this.#source.slice(this.#pos)) ?? this.#invalid();
      this.#pos += content[0].length;
      return this.#node('mtext', content[1] ?? '');
    }

    if (command === 'left' || command === 'right') return arg();
    if (OPERATOR.test(command)) return this.#node('mi', command);

    return this.#symbolNode(command);
  }
}
