import type { PagelessWidth } from '../../../shared/pageless-width.js';
import { pagelessColumnIn } from '../../../shared/pageless-width.js';
import {
  CSS_PX_PER_INCH,
  PAGE_GAP_PX,
  PAGE_HEIGHT_IN,
  PAGE_MARGIN_IN,
  PAGE_WIDTH_IN,
  cssPixelsAt96Dpi,
} from './page.js';

// One page of body text, then the next. A line that does not fit moves whole.
// Print and PDF can call this with the same measured lines (FR-62, FR-74).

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
  /** Document position of this line, or of the page-break node. */
  pos: number;
  /** Position before the block that owns the line. */
  blockPos: number;
  height: number;
  kind: 'line' | 'page-break';
  /** The line is the first line of its block, so the gap before it travels with the block. */
  startsBlock: boolean;
  /** Column row segments paginate inside the block; the sheet does not insert a spacer. */
  columnsInternal?: boolean;
  /** Table body rows paginate inside the block; gaps are applied in the table DOM. */
  tableInternal?: boolean;
  /** 0-based row index within a table block. */
  tableRowIndex?: number;
  /** First table row already sits below the page text band (margin overflow). */
  tableStartsPastPageContent?: boolean;
  /** A page break sits after the space below the block before it; that space fills the page first. */
  leadingMargin?: number;
  /** The whole block is one unit (image, table row, short code block, etc.). */
  atomic?: boolean;
  /** Page-gap widgets sit before the owning block, not mid-line (code blocks). */
  spacerAtBlock?: boolean;
  /** Set on the first unit when the block must not straddle a page gap while it fits on one page. */
  blockFitsOnePage?: boolean;
  /** Total measured height of the block; only on the first unit with blockFitsOnePage. */
  blockHeight?: number;
  /** Line belongs to a list item body; breaks must not strand markers from the first line. */
  listItemInternal?: boolean;
  /** First wrapped line of a list item (marker must stay on the same page). */
  listItemFirstLine?: boolean;
  /** Document position before the owning list_item node. */
  listItemPos?: number;
  /** Whole list item height when it fits on one page. */
  listItemFitsOnePage?: boolean;
  /** Measured list item height including margins. */
  listItemHeight?: number;
}

export interface LayoutSpacer {
  pos: number;
  height: number;
  /** A gap widget before a line, or after a page-break node (not on the break itself). */
  where: 'widget' | 'break';
}

export interface PageLayout {
  pageCount: number;
  spacers: LayoutSpacer[];
  /** 0-based page for each unit, in the same order as the input. */
  unitPage: number[];
}

// A line may land a fraction over the text area from subpixel rounding.
const TEXT_SLACK_PX = 1;

export function letterPageBox(margins?: Partial<PageMargins>): PageBox {
  const margin = cssPixelsAt96Dpi(PAGE_MARGIN_IN);
  return {
    pageWidth: cssPixelsAt96Dpi(PAGE_WIDTH_IN),
    pageHeight: cssPixelsAt96Dpi(PAGE_HEIGHT_IN),
    marginTop: margins?.top ?? margin,
    marginRight: margins?.right ?? margin,
    marginBottom: margins?.bottom ?? margin,
    marginLeft: margins?.left ?? margin,
    gap: PAGE_GAP_PX,
  };
}

export function pageBoxForPageless(
  width: PagelessWidth,
  verticalMargins: Pick<PageMargins, 'top' | 'bottom'>,
  orientation: 'portrait' | 'landscape' = 'portrait',
): PageBox {
  const columnIn = pagelessColumnIn(width);
  const landscape = orientation === 'landscape';
  return {
    pageWidth: cssPixelsAt96Dpi(columnIn),
    pageHeight: cssPixelsAt96Dpi(landscape ? PAGE_WIDTH_IN : PAGE_HEIGHT_IN),
    marginTop: cssPixelsAt96Dpi(verticalMargins.top),
    marginRight: 0,
    marginBottom: cssPixelsAt96Dpi(verticalMargins.bottom),
    marginLeft: 0,
    gap: PAGE_GAP_PX,
  };
}

export function pageBoxFromMargins(
  margins: PageMargins,
  orientation: 'portrait' | 'landscape' = 'portrait',
): PageBox {
  const landscape = orientation === 'landscape';
  return {
    pageWidth: cssPixelsAt96Dpi(landscape ? PAGE_HEIGHT_IN : PAGE_WIDTH_IN),
    pageHeight: cssPixelsAt96Dpi(landscape ? PAGE_WIDTH_IN : PAGE_HEIGHT_IN),
    marginTop: cssPixelsAt96Dpi(margins.top),
    marginRight: cssPixelsAt96Dpi(margins.right),
    marginBottom: cssPixelsAt96Dpi(margins.bottom),
    marginLeft: cssPixelsAt96Dpi(margins.left),
    gap: PAGE_GAP_PX,
  };
}

// Sheets, text, gaps, and margins grow together. 100% leaves the box unchanged.
/** Layout math at 100% zoom; measured DOM heights are divided by zoomFactor first. */
export function pageBoxAtZoom100(box: PageBox, zoomFactor: number): PageBox {
  if (!Number.isFinite(zoomFactor) || zoomFactor <= 0 || zoomFactor === 1) {
    return box;
  }
  const inv = 1 / zoomFactor;
  return {
    pageWidth: box.pageWidth * inv,
    pageHeight: box.pageHeight * inv,
    marginTop: box.marginTop * inv,
    marginRight: box.marginRight * inv,
    marginBottom: box.marginBottom * inv,
    marginLeft: box.marginLeft * inv,
    gap: box.gap * inv,
  };
}

export function scaleFlowUnitsToLayout(units: readonly FlowUnit[], zoomFactor: number): FlowUnit[] {
  if (!Number.isFinite(zoomFactor) || zoomFactor <= 0 || zoomFactor === 1) {
    return [...units];
  }
  const inv = 1 / zoomFactor;
  return units.map((unit) => ({
    ...unit,
    height: unit.height * inv,
    leadingMargin: unit.leadingMargin === undefined ? undefined : unit.leadingMargin * inv,
    blockHeight: unit.blockHeight === undefined ? undefined : unit.blockHeight * inv,
  }));
}

export function scalePageBox(box: PageBox, zoomPercent: number): PageBox {
  const factor = zoomPercent / 100;
  if (!Number.isFinite(factor) || factor === 1) {
    return box;
  }
  return {
    pageWidth: box.pageWidth * factor,
    pageHeight: box.pageHeight * factor,
    marginTop: box.marginTop * factor,
    marginRight: box.marginRight * factor,
    marginBottom: box.marginBottom * factor,
    marginLeft: box.marginLeft * factor,
    gap: box.gap * factor,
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

export function sheetStackHeight(pageCount: number, box: PageBox): number {
  const count = Math.max(1, pageCount);
  return count * box.pageHeight + (count - 1) * box.gap;
}

export function pageCountLabel(page: number, total: number): string {
  const pages = Math.max(1, Math.floor(total));
  const current = Math.min(pages, Math.max(1, Math.floor(page)));
  return `Page ${current} of ${pages}`;
}

export function gapAfterUsed(used: number, box: PageBox): number {
  const remain = Math.max(0, textAreaHeight(box) - used);
  return remain + box.marginBottom + box.gap + box.marginTop;
}

/** DOM spacer height for a layout gap (same rule for overflow widgets and manual breaks). */
export function spacerRenderHeight(spacer: LayoutSpacer, _box: PageBox): number {
  return spacer.height;
}

/** Document position for a page-gap widget before a flow unit. */
export function spacerPosForUnit(unit: FlowUnit): number {
  if (unit.spacerAtBlock === true) {
    return unit.blockPos;
  }
  return unit.startsBlock ? unit.blockPos : unit.pos;
}

export function unitOverflowsPage(used: number, height: number, limit: number): boolean {
  return used > TEXT_SLACK_PX && used + height > limit + TEXT_SLACK_PX;
}

/** Page-sized chunks apply only to normal paragraph flow, not tables, columns, or atomic blocks. */
function unitAllowsParagraphPageChunking(unit: FlowUnit): boolean {
  return unit.kind === 'line'
    && unit.atomic !== true
    && unit.tableInternal !== true
    && unit.columnsInternal !== true
    && !(unit.listItemInternal === true && unit.listItemFirstLine === true);
}

function breakPosForUnit(unit: FlowUnit): number {
  return spacerPosForUnit(unit);
}

/** Highest 0-based page index that holds substantive content or a break. */
/** For tests: substantive units grouped by assigned page index. */
export function substantiveUnitsOnPages(
  units: readonly FlowUnit[],
  unitPage: readonly number[],
): Map<number, { index: number; unit: FlowUnit }[]> {
  const map = new Map<number, { index: number; unit: FlowUnit }[]>();
  for (let index = 0; index < units.length; index += 1) {
    const unit = units[index];
    const onPage = unitPage[index];
    if (unit === undefined || onPage === undefined) {
      continue;
    }
    if (unit.kind === 'page-break' || unit.height > TEXT_SLACK_PX) {
      const list = map.get(onPage) ?? [];
      list.push({ index, unit });
      map.set(onPage, list);
    }
  }
  return map;
}

export function contentHighPage(
  units: readonly FlowUnit[],
  unitPage: readonly number[],
): number {
  let high = 0;
  for (let index = 0; index < units.length; index += 1) {
    const unit = units[index];
    const onPage = unitPage[index];
    if (unit === undefined || onPage === undefined) {
      continue;
    }
    if (unit.kind === 'page-break') {
      high = Math.max(high, onPage);
      continue;
    }
    if (unit.height > TEXT_SLACK_PX) {
      high = Math.max(high, onPage);
    }
  }
  return high;
}

export function paginateFlow(units: readonly FlowUnit[], box: PageBox): PageLayout {
  const limit = textAreaHeight(box);
  const spacers: LayoutSpacer[] = [];
  const unitPage: number[] = [];
  let page = 0;
  let used = 0;
  const advance = (pos: number) => {
    spacers.push({ pos, height: gapAfterUsed(used, box), where: 'widget' });
    page += 1;
    used = 0;
  };

  for (const unit of units) {
    if (unit.kind === 'page-break') {
      used += unit.leadingMargin ?? 0;
      spacers.push({ pos: unit.pos, height: gapAfterUsed(used, box), where: 'break' });
      page += 1;
      used = 0;
      unitPage.push(page);
      continue;
    }
    const height = Math.max(0, unit.height);
    if (height <= TEXT_SLACK_PX) {
      unitPage.push(page);
      continue;
    }
    if (unit.atomic === true
      && height > limit + TEXT_SLACK_PX
      && used > TEXT_SLACK_PX) {
      advance(breakPosForUnit(unit));
    }
    if (unit.columnsInternal === true || unit.tableInternal === true) {
      const firstTableRow = unit.tableInternal === true && unit.tableRowIndex === 0;
      const pastMarginOnSharedPage = firstTableRow
        && unit.tableStartsPastPageContent === true
        && unit.blockFitsOnePage === true
        && page === 0
        && used > TEXT_SLACK_PX;
      const moveTableBlock = firstTableRow && (
        pastMarginOnSharedPage
        || unitOverflowsPage(used, height, limit)
      );
      if (moveTableBlock) {
        advance(breakPosForUnit(unit));
      } else if (height > TEXT_SLACK_PX && unitOverflowsPage(used, height, limit)) {
        page += 1;
        used = 0;
      }
      unitPage.push(page);
      used += height;
      continue;
    }
    if (unit.listItemInternal === true) {
      const itemBreakPos = unit.listItemPos ?? breakPosForUnit(unit);
      if (unit.listItemFirstLine === true) {
        const wholeItem = unit.listItemHeight ?? height;
        if (unit.listItemFitsOnePage === true && unitOverflowsPage(used, wholeItem, limit)) {
          advance(itemBreakPos);
        } else if (unitOverflowsPage(used, height, limit)) {
          advance(itemBreakPos);
        }
      } else if (unitOverflowsPage(used, height, limit)) {
        advance(breakPosForUnit(unit));
      }
      unitPage.push(page);
      used += height;
      continue;
    }
    if (unit.blockFitsOnePage === true) {
      if (unit.startsBlock
        && unit.blockHeight !== undefined
        && unitOverflowsPage(used, unit.blockHeight, limit)) {
        advance(breakPosForUnit(unit));
      } else if ((unit.startsBlock || unit.blockHeight !== undefined)
        && unitOverflowsPage(used, height, limit)) {
        advance(breakPosForUnit(unit));
      }
      unitPage.push(page);
      used += height;
      continue;
    }
    if (unitAllowsParagraphPageChunking(unit) && height > limit + TEXT_SLACK_PX) {
      let remaining = height;
      while (remaining > TEXT_SLACK_PX) {
        if (used > TEXT_SLACK_PX && used + remaining > limit + TEXT_SLACK_PX) {
          advance(breakPosForUnit(unit));
          continue;
        }
        if (used <= TEXT_SLACK_PX && remaining > limit + TEXT_SLACK_PX) {
          used += limit;
          remaining -= limit;
          advance(breakPosForUnit(unit));
          continue;
        }
        used += remaining;
        remaining = 0;
      }
      unitPage.push(page);
      continue;
    }
    if (unitOverflowsPage(used, height, limit)) {
      advance(breakPosForUnit(unit));
    }
    unitPage.push(page);
    used += height;
  }

  const high = contentHighPage(units, unitPage);
  return {
    pageCount: high + 1,
    spacers,
    unitPage,
  };
}

/** 0-based page that holds a document position. The selection's focus end uses this. */
export function pageIndexAt(
  units: readonly FlowUnit[],
  unitPage: readonly number[],
  pos: number,
): number {
  let page = 0;
  for (let index = 0; index < units.length; index += 1) {
    const unit = units[index];
    if (unit === undefined || unitPage[index] === undefined) {
      continue;
    }
    if (unit.kind === 'page-break') {
      if (pos >= unit.pos) {
        page = unitPage[index];
      }
      continue;
    }
    if (unit.pos <= pos) {
      page = unitPage[index];
    }
  }
  return page;
}

export const PAGE_PX_PER_INCH = CSS_PX_PER_INCH;

/** Split a column row taller than one page into segment heights (FR-74). */
export function columnRowSegmentHeights(rowHeight: number, pageLimit: number): number[] {
  if (rowHeight <= pageLimit) {
    return [rowHeight];
  }
  const segments: number[] = [];
  let remain = rowHeight;
  while (remain > TEXT_SLACK_PX) {
    const slice = Math.min(pageLimit, remain);
    segments.push(slice);
    remain -= slice;
  }
  return segments.length > 0 ? segments : [rowHeight];
}
