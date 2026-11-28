import {
  AlignmentType,
  Document,
  Footer,
  Header,
  LevelFormat,
  Packer,
  Paragraph,
  type ISectionOptions,
} from 'docx';
import type { DocumentMessage, ExportAssets } from '../../../shared/ipc/types.js';
import { createWordExportContext } from './context.js';
import { BODY_FONT, BODY_SIZE_HALF_PT, LETTER_HEIGHT_TWIPS, LETTER_WIDTH_TWIPS } from './constants.js';
import { obeliskHeadingStyles } from './heading.js';
import { headerInlineChildren } from './inline.js';
import { mapBlock } from './mapping.js';
import { pageTwipsFromDocument, sectionMargins } from './layout.js';
import { paragraphOptions } from './paragraph-style.js';
import { textLineSpacing } from './spacing.js';

export interface WordExportResult {
  bytes: Uint8Array;
  formulasAsImages: boolean;
}

export interface WordExportOptions {
  convertEquations?: boolean;
  resolveImage?: (sha256: string) => Buffer | null;
}

function regionParagraph(block: unknown): Paragraph {
  if (typeof block !== 'object' || block === null || Array.isArray(block)) {
    return new Paragraph({ children: [] });
  }
  const json = block as import('../../../shared/ipc/types.js').JsonObject;
  return new Paragraph({
    ...paragraphOptions(json),
    children: headerInlineChildren(json.content),
  });
}

function buildSections(document: DocumentMessage, context: ReturnType<typeof createWordExportContext>): ISectionOptions[] {
  const page = pageTwipsFromDocument(document.page);
  const children = document.blocks.flatMap((block) => {
    if (typeof block !== 'object' || block === null || Array.isArray(block)) {
      return [];
    }
    return mapBlock(block, context);
  });
  return [{
    properties: {
      page: {
        size: { width: page.width, height: page.height },
        margin: sectionMargins(page),
      },
    },
    headers: {
      default: new Header({ children: [regionParagraph(document.header)] }),
    },
    footers: {
      default: new Footer({ children: [regionParagraph(document.footer)] }),
    },
    children,
  }];
}

export async function exportWordDocument(
  document: DocumentMessage,
  assets: ExportAssets,
  options: WordExportOptions = {},
): Promise<WordExportResult> {
  const context = createWordExportContext(document, assets, options);
  const headingStyles = obeliskHeadingStyles();
  const doc = new Document({
    creator: 'Obelisk',
    styles: {
      default: {
        ...headingStyles.default,
        document: {
          run: { font: BODY_FONT, size: BODY_SIZE_HALF_PT, color: '1F2630' },
          paragraph: {
            spacing: textLineSpacing(),
          },
        },
      },
      paragraphStyles: headingStyles.paragraphStyles,
    },
    numbering: {
      config: [
        {
          reference: 'obelisk-bullets',
          levels: [{
            level: 0,
            format: LevelFormat.BULLET,
            text: '\u2022',
            alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 720, hanging: 360 } } },
          }],
        },
        {
          reference: 'obelisk-numbers',
          levels: [{
            level: 0,
            format: LevelFormat.DECIMAL,
            text: '%1.',
            alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 720, hanging: 360 } } },
          }],
        },
      ],
    },
    sections: buildSections(document, context),
  });
  const buffer = await Packer.toBuffer(doc);
  return {
    bytes: new Uint8Array(buffer),
    formulasAsImages: context.formulasAsImages,
  };
}

export { sanitizeWordText } from './text.js';
export { LETTER_HEIGHT_TWIPS, LETTER_WIDTH_TWIPS };
export { mapImageBlock } from './blocks/image.js';
export { mapFormulaBlock } from './blocks/formula.js';
export { WORD_BLOCK_MAPPERS } from './mapping.js';