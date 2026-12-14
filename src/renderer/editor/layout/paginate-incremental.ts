import type { Node as ProseNode } from 'prosemirror-model';
import type { FlowUnit, PageBox, PageLayout } from './paginate.js';
import { paginateFlow } from './paginate.js';

/** Measured lines for one top-level document block. */
export interface BlockSegment {
  blockIndex: number;
  blockPos: number;
  units: FlowUnit[];
  /** Pixel cursor after the last line in this block. */
  cursorAfter: number;
}

export function firstChangedBlockIndex(before: ProseNode, after: ProseNode): number {
  if (before.eq(after)) {
    return after.childCount;
  }
  const limit = Math.min(before.childCount, after.childCount);
  for (let index = 0; index < limit; index += 1) {
    if (!before.child(index).eq(after.child(index))) {
      return index;
    }
  }
  return limit;
}

export function concatFlowUnits(segments: readonly BlockSegment[]): FlowUnit[] {
  const units: FlowUnit[] = [];
  for (const segment of segments) {
    units.push(...segment.units);
  }
  return units;
}

export function prefixSegments(segments: readonly BlockSegment[], blockIndex: number): BlockSegment[] {
  if (blockIndex <= 0) {
    return [];
  }
  return segments.slice(0, blockIndex);
}

export function cursorBeforeBlock(
  segments: readonly BlockSegment[],
  blockIndex: number,
  contentTop: number,
): number {
  if (blockIndex <= 0 || segments.length === 0) {
    return contentTop;
  }
  const last = segments[Math.min(blockIndex, segments.length) - 1];
  return last?.cursorAfter ?? contentTop;
}

function spacerKey(spacer: PageLayout['spacers'][number]): string {
  return `${spacer.where}:${spacer.pos}:${Math.round(spacer.height)}`;
}

/** Spacer keys for units through the last included unit index (inclusive). */
export function pageBreakKeysThrough(
  units: readonly FlowUnit[],
  layout: PageLayout,
  throughUnitIndex: number,
): string[] {
  if (throughUnitIndex < 0) {
    return [];
  }
  const cutPos = units[throughUnitIndex]?.pos ?? Number.POSITIVE_INFINITY;
  const keys: string[] = [];
  for (const spacer of layout.spacers) {
    if (spacer.pos <= cutPos) {
      keys.push(spacerKey(spacer));
    }
  }
  return keys;
}

export function pageBreaksStableForPrefix(
  before: PageLayout,
  beforeUnits: readonly FlowUnit[],
  after: PageLayout,
  afterUnits: readonly FlowUnit[],
  throughUnitIndex: number,
): boolean {
  const left = pageBreakKeysThrough(beforeUnits, before, throughUnitIndex);
  const right = pageBreakKeysThrough(afterUnits, after, throughUnitIndex);
  if (left.length !== right.length) {
    return false;
  }
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) {
      return false;
    }
  }
  return true;
}

/** True when blocks after changedBlockIndex match and positions stay aligned. */
export function tailBlocksUnchanged(
  before: ProseNode,
  after: ProseNode,
  changedBlockIndex: number,
): boolean {
  if (before.childCount !== after.childCount) {
    return false;
  }
  let beforeEnd = 0;
  let afterEnd = 0;
  for (let index = 0; index <= changedBlockIndex && index < before.childCount; index += 1) {
    beforeEnd += before.child(index).nodeSize;
    afterEnd += after.child(index).nodeSize;
  }
  if (beforeEnd !== afterEnd) {
    return false;
  }
  for (let index = changedBlockIndex + 1; index < before.childCount; index += 1) {
    if (!before.child(index).eq(after.child(index))) {
      return false;
    }
  }
  return true;
}

export function caretBlockIndex(doc: ProseNode, head: number): number {
  if (head <= 0) {
    return 0;
  }
  let index = 0;
  let found = 0;
  doc.forEach((child, offset) => {
    if (head >= offset && head < offset + child.nodeSize) {
      found = index;
    }
    index += 1;
  });
  return found;
}

export interface StableMeasureResult {
  segments: BlockSegment[];
  units: FlowUnit[];
  endCursor: number;
  stoppedEarly: boolean;
}

/**
 * Measure blocks from fromBlockIndex onward. After each block, paginate and stop
 * once breaks through the caret block match the previous layout. When stopped early,
 * unchanged tail blocks from the prior cache are still spliced in.
 */
export function measureThroughStableBlock(
  box: PageBox,
  blockCount: number,
  fromBlockIndex: number,
  caretIndex: number,
  previousLayout: PageLayout | undefined,
  previousUnits: readonly FlowUnit[],
  tailSegments: readonly BlockSegment[],
  tailReusable: boolean,
  measureBlock: (blockIndex: number) => BlockSegment,
  contentTop: number,
  prefix: BlockSegment[],
): StableMeasureResult {
  const segments = [...prefix];
  let endCursor = cursorBeforeBlock(prefix, fromBlockIndex, contentTop);

  for (let blockIndex = fromBlockIndex; blockIndex < blockCount; blockIndex += 1) {
    const segment = measureBlock(blockIndex);
    endCursor = segment.cursorAfter;
    segments.push(segment);
    if (previousLayout === undefined) {
      continue;
    }
    const units = concatFlowUnits(segments);
    const layout = paginateFlow(units, box);
    const throughUnitIndex = units.length - 1;
    const breaksStable = pageBreaksStableForPrefix(
      previousLayout,
      previousUnits,
      layout,
      units,
      throughUnitIndex,
    ) && layout.pageCount === previousLayout.pageCount;
    if (blockIndex >= caretIndex && breaksStable) {
      const tail = tailReusable ? tailSegments.slice(blockIndex + 1) : [];
      if (tail.length > 0) {
        segments.push(...tail);
        endCursor = tail[tail.length - 1]?.cursorAfter ?? endCursor;
        return {
          segments,
          units: concatFlowUnits(segments),
          endCursor,
          stoppedEarly: true,
        };
      }
      if (blockIndex + 1 >= blockCount) {
        return {
          segments,
          units,
          endCursor,
          stoppedEarly: false,
        };
      }
    }
  }

  return {
    segments,
    units: concatFlowUnits(segments),
    endCursor,
    stoppedEarly: false,
  };
}