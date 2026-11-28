import {
  ExternalHyperlink,
  ImageRun,
  PageNumber,
  TextRun,
  type ParagraphChild,
} from 'docx';
import type { JsonObject } from '../../../shared/ipc/types.js';
import type { WordExportContext } from './context.js';
import { takeFormulaAsset } from './formula-assets.js';
import { mathmlToOmml } from './omml/convert.js';
import { mathParagraphChild } from './omml/insert.js';
import { formulaPixels } from './png-layout.js';
import { formatDateChip } from './date-format.js';
import { BODY_FONT, BODY_SIZE_HALF_PT, CODE_FONT } from './constants.js';
import { sanitizeWordText } from './text.js';

function textRun(text: string, marks?: JsonObject, inheritStyle = false, headingBold = false): TextRun {
  let font = inheritStyle ? undefined : BODY_FONT;
  let size = inheritStyle ? undefined : BODY_SIZE_HALF_PT;
  if (marks?.code === true) {
    font = CODE_FONT;
  }
  if (typeof marks?.font === 'string' && marks.font.length > 0) {
    font = marks.font;
  }
  if (typeof marks?.size === 'number') {
    size = marks.size * 2;
  }
  return new TextRun({
    text: sanitizeWordText(text),
    font,
    size,
    bold: headingBold ? true : marks?.bold === true,
    italics: marks?.italic === true,
    underline: marks?.underline === true ? {} : undefined,
    strike: marks?.strike === true,
    superScript: marks?.superscript === true,
    subScript: marks?.subscript === true,
    color: typeof marks?.color === 'string' && marks.color.length > 0
      ? marks.color.replace('#', '')
      : undefined,
    shading: typeof marks?.highlight === 'string' && marks.highlight.length > 0
      ? { fill: marks.highlight.replace('#', '') }
      : undefined,
  });
}

function headerFieldRuns(field: JsonObject): TextRun[] {
  const kind = field.kind;
  if (kind === 'pages') {
    if (field.format === 'page-of-n') {
      return [
        new TextRun({ children: [PageNumber.CURRENT] }),
        new TextRun(' of '),
        new TextRun({ children: [PageNumber.TOTAL_PAGES] }),
      ];
    }
    return [new TextRun({ children: [PageNumber.TOTAL_PAGES] })];
  }
  return [new TextRun({ children: [PageNumber.CURRENT] })];
}

export function bodyInlineChildren(
  content: unknown,
  context: WordExportContext,
  options: { inheritStyle?: boolean; headingBold?: boolean } = {},
): ParagraphChild[] {
  const inheritStyle = options.inheritStyle === true;
  const headingBold = options.headingBold === true;
  if (!Array.isArray(content)) {
    return [];
  }
  const children: ParagraphChild[] = [];
  for (const item of content) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      continue;
    }
    const inline = item as JsonObject;
  switch (inline.type) {
    case 'text':
      if (typeof inline.text === 'string') {
        const marks = (typeof inline.marks === 'object' && inline.marks !== null && !Array.isArray(inline.marks))
          ? inline.marks as JsonObject
          : undefined;
        children.push(textRun(inline.text, marks, inheritStyle, headingBold));
      }
      break;
    case 'link':
      if (typeof inline.address === 'string' && typeof inline.text === 'string') {
        children.push(new ExternalHyperlink({
          link: inline.address,
          children: [new TextRun({
            text: sanitizeWordText(inline.text),
            style: 'Hyperlink',
          })],
        }));
      }
      break;
    case 'dateChip':
      if (typeof inline.dateTime === 'string' && typeof inline.format === 'string') {
        children.push(textRun(formatDateChip(inline.dateTime, inline.format), undefined, inheritStyle, headingBold));
      }
      break;
    case 'inlineFormula': {
      const latex = typeof inline.latex === 'string' ? inline.latex : 'formula';
      const { mathml, png } = takeFormulaAsset(context);
      if (context.convertEquations && mathml !== null) {
        try {
          const omml = mathmlToOmml(mathml, false);
          children.push(mathParagraphChild(omml) as unknown as ParagraphChild);
          break;
        } catch {
          // fall through
        }
      }
      if (png !== null) {
        context.formulasAsImages = true;
        const size = formulaPixels(png, false);
        children.push(new ImageRun({
          type: 'png',
          data: png,
          transformation: { width: size.width, height: size.height },
          altText: {
            name: 'equation',
            description: sanitizeWordText(latex),
            title: 'equation',
          },
        }));
      } else {
        children.push(textRun(latex, { code: true }, inheritStyle, headingBold));
      }
      break;
    }
    default:
      break;
  }
  }
  return children;
}

export function headerInlineChildren(content: unknown): ParagraphChild[] {
  if (!Array.isArray(content)) {
    return [];
  }
  const children: ParagraphChild[] = [];
  for (const item of content) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      continue;
    }
    const inline = item as JsonObject;
    if (inline.type === 'text' && typeof inline.text === 'string') {
      const marks = (typeof inline.marks === 'object' && inline.marks !== null && !Array.isArray(inline.marks))
        ? inline.marks as JsonObject
        : undefined;
      children.push(textRun(inline.text, marks));
      continue;
    }
    if (inline.type === 'pageField') {
      children.push(...headerFieldRuns(inline));
    }
  }
  return children;
}