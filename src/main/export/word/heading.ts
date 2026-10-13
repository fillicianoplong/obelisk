import { HeadingLevel, type IParagraphOptions } from 'docx';
import type { JsonObject } from '../../../shared/ipc/types.js';
import { paragraphOptions } from './paragraph-style.js';
import {
  heading1Spacing,
  heading2Spacing,
  heading3Spacing,
  headingTitleSpacing,
} from './spacing.js';

/** Half-points for Word runs (editor h1/h2/h3 on a 12 pt body). */
export const TITLE_SIZE_HALF_PT = 56;
export const HEADING1_SIZE_HALF_PT = 48;
export const HEADING2_SIZE_HALF_PT = 36;
export const HEADING3_SIZE_HALF_PT = 32;

const BODY_TEXT_COLOR = '1F2630';

export function headingLevel(level: unknown): (typeof HeadingLevel)[keyof typeof HeadingLevel] {
  const numeric = typeof level === 'number' ? Math.trunc(level) : 1;
  switch (numeric) {
    case 1:
      return HeadingLevel.TITLE;
    case 2:
      return HeadingLevel.HEADING_1;
    case 3:
      return HeadingLevel.HEADING_2;
    case 4:
      return HeadingLevel.HEADING_3;
    case 5:
      return HeadingLevel.HEADING_4;
    case 6:
      return HeadingLevel.HEADING_5;
    default:
      return HeadingLevel.HEADING_1;
  }
}

function headingStyleSpacing(level: number) {
  switch (level) {
    case 1:
      return headingTitleSpacing();
    case 2:
      return heading1Spacing();
    case 3:
      return heading2Spacing();
    case 4:
    case 5:
    case 6:
      return heading3Spacing();
    default:
      return heading1Spacing();
  }
}

export function obeliskHeadingStyles() {
  const black = BODY_TEXT_COLOR;
  return {
    default: {
      document: {
        run: { color: black },
      },
      title: {
        run: {
          font: 'Liberation Serif',
          size: TITLE_SIZE_HALF_PT,
          bold: true,
          color: black,
        },
        paragraph: {
          spacing: headingTitleSpacing(),
        },
      },
      heading1: {
        run: {
          font: 'Liberation Serif',
          size: HEADING1_SIZE_HALF_PT,
          bold: true,
          color: black,
        },
        paragraph: {
          spacing: heading1Spacing(),
        },
      },
      heading2: {
        run: {
          font: 'Liberation Serif',
          size: HEADING2_SIZE_HALF_PT,
          bold: true,
          color: black,
        },
        paragraph: {
          spacing: heading2Spacing(),
        },
      },
      heading3: {
        run: {
          font: 'Liberation Serif',
          size: HEADING3_SIZE_HALF_PT,
          bold: true,
          color: black,
        },
        paragraph: {
          spacing: heading3Spacing(),
        },
      },
    },
    paragraphStyles: [
      {
        id: 'Quote',
        name: 'Quote',
        basedOn: 'Normal',
        quickFormat: true,
        paragraph: { indent: { left: 720 } },
        run: { italics: true, color: black },
      },
    ],
  };
}

export function headingBlockFields(block: JsonObject): IParagraphOptions {
  const level = typeof block.level === 'number' ? Math.trunc(block.level) : 1;
  const layout = paragraphOptions(block);
  return {
    heading: headingLevel(block.level),
    spacing: headingStyleSpacing(level),
    alignment: layout.alignment,
    indent: layout.indent,
  };
}
}