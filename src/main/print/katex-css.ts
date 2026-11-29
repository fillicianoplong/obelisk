import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

let cached: string | null = null;

export function katexPrintCss(): string {
  if (cached !== null) {
    return cached;
  }
  try {
    const fontDir = resolve('node_modules/katex/dist/fonts').replace(/\\/g, '/');
    const css = readFileSync(resolve('node_modules/katex/dist/katex.min.css'), 'utf8');
    cached = css.replace(/url\((fonts\/)/g, `url(file://${fontDir}/`);
  } catch {
    cached = '';
  }
  return cached;
}