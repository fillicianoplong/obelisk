/** Per-tab scroll position for the page region (OBL-352). */
export interface TabViewScroll {
  scrollTop: number;
  scrollLeft: number;
}

export function emptyTabViewScroll(): TabViewScroll {
  return { scrollTop: 0, scrollLeft: 0 };
}