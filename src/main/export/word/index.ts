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
import { LIST_LEVEL_MAX } from '../../../shared/schema/limits.js';
import { BODY_FONT, BODY_SIZE_HALF_PT, INDENT_STEP_TWIPS, LETTER_HEIGHT_TWIPS, LETTER_WIDTH_TWIPS } from './constants.js';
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

function listNumberingLevels(
  format: (typeof LevelFormat)[keyof typeof LevelFormat],
  textForLevel: (level: number) => string,
): Array<{
  level: number;
  format: (typeof LevelFormat)[keyof typeof LevelFormat];
  text: string;
  alignment: (typeof AlignmentType)[keyof typeof AlignmentType];
  style: { paragraph: { indent: { left: number; hanging: number } } };
}> {
  const hanging = Math.round(INDENT_STEP_TWIPS / 2);
  const levels = [];
  for (let level = 0; level <= LIST_LEVEL_MAX; level += 1) {
    levels.push({
      level,
      format,
      text: textForLevel(level),
      alignment: AlignmentType.LEFT,
      style: {
        paragraph: {
          indent: {
            left: (level + 1) * INDENT_STEP_TWIPS,
            hanging,
          },
        },
      },
    });
  }
  return levels;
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
          levels: listNumberingLevels(LevelFormat.BULLET, () => '\u2022'),
        },
        {
          reference: 'obelisk-numbers',
          levels: listNumberingLevels(LevelFormat.DECIMAL, (level) => `%${level + 1}.`),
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