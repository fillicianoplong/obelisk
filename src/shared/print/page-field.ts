export type PageFieldKind = 'page' | 'pages';
export type PageFieldFormat = 'decimal' | 'roman' | 'page-of-n';

const ROMAN: readonly [number, string][] = [
  [1000, 'm'],
  [900, 'cm'],
  [500, 'd'],
  [400, 'cd'],
  [100, 'c'],
  [90, 'xc'],
  [50, 'l'],
  [40, 'xl'],
  [10, 'x'],
  [9, 'ix'],
  [5, 'v'],
  [4, 'iv'],
  [1, 'i'],
];

export function romanNumeral(value: number): string {
  let remaining = Math.max(1, Math.floor(value));
  let text = '';
  for (const [amount, glyph] of ROMAN) {
    while (remaining >= amount) {
      text += glyph;
      remaining -= amount;
    }
  }
  return text;
}

export function textEndsWithPagePrefix(text: string): boolean {
  return /(?:^|\s)Page\s*$/i.test(text);
}

export function pageFieldText(
  kind: PageFieldKind,
  format: PageFieldFormat,
  page: number,
  total: number,
  options?: { suppressPagePrefix?: boolean },
): string {
  const pages = Math.max(1, Math.floor(total));
  const current = Math.min(pages, Math.max(1, Math.floor(page)));
  if (kind === 'pages') {
    return String(pages);
  }
  if (format === 'roman') {
    return romanNumeral(current);
  }
  if (format === 'page-of-n') {
    if (options?.suppressPagePrefix === true) {
      return `${current} of ${pages}`;
    }
    return `Page ${current} of ${pages}`;
  }
  return String(current);
}