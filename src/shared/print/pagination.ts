import {
  DEFAULT_MARGIN_IN,
  LETTER_HEIGHT_IN,
  LETTER_WIDTH_IN,
} from '../schema/limits.js';

export const CSS_PX_PER_INCH = 96;
export const PAGE_GAP_PX = 24;

export interface PageBox {
  pageWidth: number;
  pageHeight: number;
  marginTop: number;
  marginRight: number;
  marginBottom: number;
  marginLeft: number;
  gap: number;
}

export interface PageMargins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface FlowUnit {
  pos: number;
  blockPos: number;
  height: number;
  kind: 'line' | 'page-break';
  startsBlock: boolean;
}

export interface LayoutSpacer {
  pos: number;
  height: number;
  where: 'widget' | 'break';
}

export interface PageLayout {
  pageCount: number;
  spacers: LayoutSpacer[];
  unitPage: number[];
}

const TEXT_SLACK_PX = 1;
const PAGE_MARGIN_IN = DEFAULT_MARGIN_IN;

function cssPixelsAt96Dpi(inches: number): number {
  return inches * CSS_PX_PER_INCH;
}

export function pageBoxFromMargins(
  margins: PageMargins,
  orientation: 'portrait' | 'landscape' = 'portrait',
): PageBox {
  const landscape = orientation === 'landscape';
  return {
    pageWidth: cssPixelsAt96Dpi(landscape ? LETTER_HEIGHT_IN : LETTER_WIDTH_IN),
    pageHeight: cssPixelsAt96Dpi(landscape ? LETTER_WIDTH_IN : LETTER_HEIGHT_IN),
    marginTop: cssPixelsAt96Dpi(margins.top),
    marginRight: cssPixelsAt96Dpi(margins.right),
    marginBottom: cssPixelsAt96Dpi(margins.bottom),
    marginLeft: cssPixelsAt96Dpi(margins.left),
    gap: PAGE_GAP_PX,
  };
}

export function marginsFromUnknown(margins: unknown): PageMargins {
  const record = margins !== null && typeof margins === 'object'
    ? margins as Record<string, unknown>
    : {};
  const side = (key: string) => {
    const value = record[key];
    return typeof value === 'number' && Number.isFinite(value) ? value : PAGE_MARGIN_IN;
  };
  return {
    top: side('top'),
    right: side('right'),
    bottom: side('bottom'),
    left: side('left'),
  };
}

export function textAreaHeight(box: PageBox): number {
  return Math.max(1, box.pageHeight - box.marginTop - box.marginBottom);
}

function gapAfterUsed(used: number, box: PageBox): number {
  const remain = Math.max(0, textAreaHeight(box) - used);
  return remain + box.marginBottom + box.gap + box.marginTop;
}

export function paginateFlow(units: readonly FlowUnit[], box: PageBox): PageLayout {
  const limit = textAreaHeight(box);
  const spacers: LayoutSpacer[] = [];
  const unitPage: number[] = [];
  let page = 0;
  let used = 0;

  const advance = (pos: number, where: LayoutSpacer['where']) => {
    spacers.push({ pos, height: gapAfterUsed(used, box), where });
    page += 1;
    used = 0;
  };

  for (const unit of units) {
    if (unit.kind === 'page-break') {
      advance(unit.pos, 'break');
      unitPage.push(page);
      continue;
    }
    const height = Math.max(0, unit.height);
    if (height <= TEXT_SLACK_PX) {
      unitPage.push(page);
      continue;
    }
    if (used > TEXT_SLACK_PX && used + height > limit + TEXT_SLACK_PX) {
      advance(unit.startsBlock ? unit.blockPos : unit.pos, 'widget');
    }
    unitPage.push(page);
    used += height;
  }

  return {
    pageCount: page + 1,
    spacers,
    unitPage,
  };
}