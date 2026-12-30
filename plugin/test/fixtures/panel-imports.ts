import { registerHooks } from 'node:module';

const STYLE_SHEET = /\.css(?:\?|$)/;

/**
 * Lets a plain Node test import the panel, as the build does: imports without an extension are found, and a style
 * sheet is an empty text. Call it before the `import()`.
 */
export function allowPanelImports(): void {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      try {
        return nextResolve(specifier, context);
      } catch (error) {
        if (!specifier.startsWith('.')) throw error;

        return nextResolve(`${specifier}.ts`, context);
      }
    },
    load(url, context, nextLoad) {
      return STYLE_SHEET.test(url)
        ? { format: 'module', source: "export default '';", shortCircuit: true }
        : nextLoad(url, context);
    },
  });
}
