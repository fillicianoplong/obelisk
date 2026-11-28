export function scrollTopToCenterItem(
  itemTop: number,
  itemHeight: number,
  listClientHeight: number,
  scrollHeight: number,
): number {
  const maxScroll = Math.max(0, scrollHeight - listClientHeight);
  const centered = itemTop - (listClientHeight - itemHeight) / 2;
  return Math.max(0, Math.min(centered, maxScroll));
}

function rowTopInScrollContainer(list: HTMLUListElement, row: HTMLElement): number {
  const listRect = list.getBoundingClientRect();
  const rowRect = row.getBoundingClientRect();
  return rowRect.top - listRect.top + list.scrollTop;
}

export function scrollListItemToCenter(list: HTMLUListElement, item: HTMLElement): void {
  const row = item.closest('li');
  if (row === null || !list.contains(row)) {
    return;
  }
  const listHeight = list.clientHeight;
  if (listHeight <= 0) {
    return;
  }
  const itemHeight = row.offsetHeight;
  const itemTop = rowTopInScrollContainer(list, row);
  list.scrollTop = scrollTopToCenterItem(itemTop, itemHeight, listHeight, list.scrollHeight);
}

export function selectedListRowInViewport(list: HTMLUListElement): boolean {
  const item = list.querySelector<HTMLElement>('[data-selected="true"]');
  const row = item?.closest('li');
  if (item === null || row == null) {
    return false;
  }
  const listRect = list.getBoundingClientRect();
  const rowRect = row.getBoundingClientRect();
  return rowRect.top >= listRect.top - 1 && rowRect.bottom <= listRect.bottom + 1;
}

export function scrollSizeListToSelected(list: HTMLUListElement | null): void {
  if (list === null) {
    return;
  }
  const item = list.querySelector<HTMLElement>('[data-selected="true"]');
  if (item === null) {
    return;
  }
  scrollListItemToCenter(list, item);
}