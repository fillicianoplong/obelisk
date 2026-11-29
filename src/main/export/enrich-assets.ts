import katex from 'katex';
import type { DocumentMessage, ExportAssets, JsonObject } from '../../shared/ipc/types.js';

function isRecord(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Fill export asset slots that the renderer could not produce (e.g. MathML for PDF). */
export function enrichExportAssets(document: DocumentMessage, assets: ExportAssets): ExportAssets {
  const mathml = [...assets.mathml];
  const formulaPngs = [...assets.formulaPngs];
  const firstFramePngs = [...assets.firstFramePngs];
  let formulaSlot = 0;
  for (const block of document.blocks) {
    if (!isRecord(block) || typeof block.type !== 'string') {
      continue;
    }
    if (block.type === 'formula' || block.type === 'equation') {
      const latex = typeof block.latex === 'string' ? block.latex : '';
      while (mathml.length <= formulaSlot) {
        mathml.push('');
      }
      while (formulaPngs.length <= formulaSlot) {
        formulaPngs.push('');
      }
      if (formulaPngs[formulaSlot] !== undefined && formulaPngs[formulaSlot]!.length < 256) {
        formulaPngs[formulaSlot] = '';
      }
      if (latex.length > 0 && mathml[formulaSlot]!.length < 1) {
        try {
          mathml[formulaSlot] = katex.renderToString(latex, {
            output: 'html',
            throwOnError: false,
            displayMode: true,
            trust: false,
            strict: 'ignore',
          });
        } catch {
          // Leave empty; render layer may still use latex placeholder.
        }
      }
      formulaSlot += 1;
    }
  }
  return { mathml, formulaPngs, firstFramePngs, images: assets.images };
}