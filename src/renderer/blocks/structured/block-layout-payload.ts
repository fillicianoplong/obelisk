import type { JsonObject } from '../../../shared/ipc/types.js';
import type { Indents } from '../../../shared/schema/types.js';
import { zoomedInches } from '../image/layout.js';

export type StructuredBlockAlign = 'left' | 'center' | 'right';

export function structuredAlignFromRecord(record: JsonObject): StructuredBlockAlign | undefined {
  if (record.align === 'center' || record.align === 'right') {
    return record.align;
  }
  return undefined;
}

export function structuredIndentsFromRecord(record: JsonObject): Indents | undefined {
  const value = record.indents;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }
  const rec = value as JsonObject;
  const left = Number(rec.left ?? 0);
  const first = Number(rec.first ?? 0);
  const hanging = Number(rec.hanging ?? 0);
  const right = Number(rec.right ?? 0);
  if (left === 0 && first === 0 && hanging === 0 && right === 0) {
    return undefined;
  }
  return {
    left,
    first,
    hanging,
    ...(right !== 0 ? { right } : {}),
  };
}

export function mergeStructuredAlign(record: JsonObject, align: StructuredBlockAlign | undefined): void {
  if (align === undefined || align === 'left') {
    delete record.align;
  } else {
    record.align = align;
  }
}

export function mergeStructuredIndents(record: JsonObject, indents: Indents | undefined): void {
  if (indents === undefined) {
    delete record.indents;
    return;
  }
  const left = Number(indents.left ?? 0);
  const first = Number(indents.first ?? 0);
  const hanging = Number(indents.hanging ?? 0);
  const right = Number(indents.right ?? 0);
  if (left === 0 && first === 0 && hanging === 0 && right === 0) {
    delete record.indents;
    return;
  }
  record.indents = {
    left,
    first,
    hanging,
    ...(right !== 0 ? { right } : {}),
  };
}

/** Horizontal alignment and left indent for image, drawing, diagram, and similar blocks. */
export function applyStructuredBlockLayoutStyles(
  dom: HTMLElement,
  layout: { align?: StructuredBlockAlign; indents?: Indents },
): void {
  dom.style.display = 'flex';
  dom.style.flexDirection = 'column';
  dom.style.boxSizing = 'border-box';
  const align = layout.align ?? 'left';
  dom.style.alignItems = align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start';
  const indentLeft = Number(layout.indents?.left ?? 0);
  dom.style.paddingInlineStart = '';
  dom.style.marginInlineStart = indentLeft > 0 ? `min(${zoomedInches(indentLeft)}, 70%)` : '';
}

export function layoutFieldsToJson(
  align: StructuredBlockAlign | undefined,
  indents: Indents | undefined,
): JsonObject {
  const json: JsonObject = {};
  mergeStructuredAlign(json, align);
  mergeStructuredIndents(json, indents);
  return json;
}