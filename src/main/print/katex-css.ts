import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

let cached: string | null = null;

const FONT_MIME: Record<string, string> = {
  woff2: 'font/woff2',
  woff: 'font/woff',
  ttf: 'font/ttf',
};

function inlineKatexFonts(css: string, fontDir: string): string {
  return css.replace(/url\(fonts\/([^)]+)\)/g, (_match, filename: string) => {
    try {
      const ext = filename.split('.').pop()?.toLowerCase() ?? '';
      const mime = FONT_MIME[ext];
      if (mime === undefined) {
        return `url(fonts/${filename})`;
      }
      const bytes = readFileSync(resolve(fontDir, filename));
      return `url(data:${mime};base64,${bytes.toString('base64')})`;
    } catch {
      return `url(fonts/${filename})`;
    }
  });
}

export function katexPrintCss(): string {
  if (cached !== null) {
    return cached;
  }
  try {
    const fontDir = resolve('node_modules/katex/dist/fonts');
    const css = readFileSync(resolve('node_modules/katex/dist/katex.min.css'), 'utf8');
    cached = inlineKatexFonts(css, fontDir);
  } catch {
    cached = '';
  }
  return cached;
}