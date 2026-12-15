/** Snap width to full text column when within a few pixels of the max. */
export function snapWidthToColumn(widthPx: number, columnMaxPx: number, thresholdPx = 10): number {
  if (columnMaxPx <= 0) {
    return widthPx;
  }
  const rounded = Math.round(widthPx);
  if (Math.abs(rounded - columnMaxPx) <= thresholdPx) {
    return columnMaxPx;
  }
  return rounded;
}