import type { WordExportContext } from './context.js';

export interface FormulaAsset {
  mathml: string | null;
  png: Buffer | null;
}

export function takeFormulaAsset(context: WordExportContext): FormulaAsset {
  const index = context.formulaIndex;
  context.formulaIndex += 1;
  const mathmlEntry = context.assets.mathml[index];
  const mathml = typeof mathmlEntry === 'string' && mathmlEntry.trim().length > 0
    ? mathmlEntry
    : null;
  const pngEntry = context.assets.formulaPngs[index];
  const png = typeof pngEntry === 'string' && pngEntry.length > 0
    ? Buffer.from(pngEntry, 'base64')
    : null;
  return { mathml, png };
}