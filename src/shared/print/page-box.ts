import type { DocumentMessage } from '../ipc/types.js';
import { marginsFromUnknown, pageBoxFromMargins, type PageBox } from './pagination.js';
import { DEFAULT_MARGIN_IN } from '../schema/limits.js';

function marginsFromPage(page: DocumentMessage['page'] | undefined): {
  top: number;
  right: number;
  bottom: number;
  left: number;
} {
  const margins = marginsFromUnknown(isRecord(page) ? page.margins : undefined);
  if (margins) {
    return margins;
  }
  return { top: DEFAULT_MARGIN_IN, right: DEFAULT_MARGIN_IN, bottom: DEFAULT_MARGIN_IN, left: DEFAULT_MARGIN_IN };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function printPageBox(document: DocumentMessage): PageBox {
  const orientation = isRecord(document.page) && document.page.orientation === 'landscape'
    ? 'landscape'
    : 'portrait';
  return pageBoxFromMargins(marginsFromPage(document.page), orientation);
}