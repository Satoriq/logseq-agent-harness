/** The words of the report about privacy. */
export const PRIVACY_REPORT = {
  hiding: 'EVERY WAY TO HIDE A NOTE',
  out: 'EVERY WAY TO A MODEL',
  details: 'WHAT WENT WRONG',
  situations: 'SINGLE SITUATIONS',
  holds: 'ok',
  notAsked: '-',
  leaks: (count: number) => `${count} out`,
  missing: (count: number) => `${count} missing`,
  total: (looks: number, leaks: number, missing: number) =>
    `${looks} looks at hidden notes. In ${leaks} something got out. In ${missing} something was missing that this reader may see.`,
} as const;

/** The names of the numbers in the score sheet. */
export const PRIVACY_COST = { leaks: 'got out', missing: 'missing' } as const;
