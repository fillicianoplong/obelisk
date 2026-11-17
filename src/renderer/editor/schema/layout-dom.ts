import { DEFAULT_SPACE_AFTER_PT } from '../../../shared/schema/limits.js';

export function parseSpacingLayoutFromDom(dom: HTMLElement): {
  align: string;
  lineSpacing: string | null;
  lineSpacingAt: number | null;
  spaceBefore: number;
  spaceAfter: number | null;
} {
  const lineSpacingAt = dom.dataset.lineSpacingAt;
  return {
    align: dom.dataset.align ?? 'left',
    lineSpacing: dom.dataset.lineSpacing ?? null,
    lineSpacingAt: lineSpacingAt === undefined || lineSpacingAt === '' ? null : Number(lineSpacingAt),
    spaceBefore: Number(dom.dataset.spaceBefore ?? 0),
    spaceAfter: dom.dataset.spaceAfter === undefined ? null : Number(dom.dataset.spaceAfter),
  };
}

export function spacingLayoutDomAttrs(attrs: {
  align?: unknown;
  lineSpacing?: unknown;
  lineSpacingAt?: unknown;
  spaceBefore?: unknown;
  spaceAfter?: unknown;
}): Record<string, string | number> {
  const align = typeof attrs.align === 'string' ? attrs.align : 'left';
  const spaceBefore = Number(attrs.spaceBefore ?? 0);
  const spaceAfter = attrs.spaceAfter !== null && attrs.spaceAfter !== undefined
    ? Number(attrs.spaceAfter)
    : null;
  const effectiveAfter = spaceAfter !== null ? spaceAfter : DEFAULT_SPACE_AFTER_PT;
  const dom: Record<string, string | number> = {
    'data-align': align,
    'data-space-before': spaceBefore,
    ...(spaceAfter !== null ? { 'data-space-after': spaceAfter } : {}),
    'data-effective-space-before': spaceBefore,
    'data-effective-space-after': effectiveAfter,
  };
  const lineSpacing = attrs.lineSpacing;
  if (lineSpacing !== null && lineSpacing !== undefined && typeof lineSpacing === 'string') {
    dom['data-line-spacing'] = lineSpacing;
  }
  const lineSpacingAt = attrs.lineSpacingAt;
  if (lineSpacingAt !== null && lineSpacingAt !== undefined && Number.isFinite(Number(lineSpacingAt))) {
    dom['data-line-spacing-at'] = Number(lineSpacingAt);
  }
  return dom;
}