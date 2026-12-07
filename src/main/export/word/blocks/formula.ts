import { AlignmentType, ImageRun, Paragraph, TextRun, type FileChild, type ParagraphChild } from 'docx';
import type { JsonObject } from '../../../../shared/ipc/types.js';
import type { WordExportContext } from '../context.js';
import { takeFormulaAsset } from '../formula-assets.js';
import { formulaPixels } from '../png-layout.js';
import { mathmlToOmml } from '../omml/convert.js';
import { mathParagraphChild } from '../omml/insert.js';
import { sanitizeWordText } from '../text.js';
import { CODE_FONT } from '../constants.js';
import { floatedBlockSpacing, textLineSpacing } from '../spacing.js';

export function formulaPictureParagraph(
  data: Buffer,
  alt: string,
  display: boolean,
): Paragraph {
  const description = sanitizeWordText(alt);
  const { width, height } = formulaPixels(data, display);
  return new Paragraph({
    alignment: display ? AlignmentType.CENTER : undefined,
    spacing: floatedBlockSpacing(80, 160),
    children: [
      new ImageRun({
        type: 'png',
        data,
        transformation: { width, height },
        altText: {
          name: description.slice(0, 40) || 'equation',
          description,
          title: description.slice(0, 40) || 'equation',
        },
      }),
    ],
  });
}

function ommlParagraph(omml: string, display: boolean): Paragraph {
  const child = mathParagraphChild(omml) as ParagraphChild;
  return new Paragraph({
    alignment: display ? AlignmentType.CENTER : undefined,
    spacing: floatedBlockSpacing(80, 160),
    children: [child],
  });
}

function latexNeedsRasterFallback(latex: string): boolean {
  return /\\begin\{(align\*?|aligned|gather\*?|multline|split|eqnarray\*?)\}/.test(latex);
}

function pngLooksRenderable(data: Buffer): boolean {
  if (data.length < 256) {
    return false;
  }
  const header = data.subarray(0, 8);
  return header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47;
}

export function mapFormulaBlock(block: JsonObject, context: WordExportContext): FileChild[] {
  const latex = typeof block.latex === 'string' ? block.latex : 'equation';
  const { mathml, png } = takeFormulaAsset(context);
  const preferPng = latexNeedsRasterFallback(latex);
  if (!preferPng && context.convertEquations && mathml !== null) {
    try {
      return [ommlParagraph(mathmlToOmml(mathml, true), true)];
    } catch {
      // Image or text fallback (FR-56).
    }
  }
  if (png !== null && pngLooksRenderable(png)) {
    context.formulasAsImages = true;
    return [formulaPictureParagraph(png, latex, true)];
  }
  return [new Paragraph({
    spacing: textLineSpacing(0, 160),
    children: [new TextRun({ text: sanitizeWordText(latex), font: CODE_FONT })],
  })];
}