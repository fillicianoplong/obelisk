import type { Node as ProseNode, Schema } from 'prosemirror-model';
import { formattedInlineText } from '../../../shared/date-time/format.js';
import type { BodyInline } from '../../../shared/schema/types.js';
import type { JsonObject, JsonValue } from '../../../shared/ipc/types.js';
import type { DocumentMessage } from '../../../shared/ipc/types.js';
import { repairRepeatedBlockIds, withNewBlockIds } from '../../../shared/document/block-ids.js';
import { newBlockId } from '../block-id.js';
import { editorSchema } from './index.js';
import {
  inlineContentFromJson,
  inlineJsonEqual,
  inlineRunsFromFragment,
  mergeAdjacentRuns,
} from './inline-json.js';
import { isLineSpacingRule, lineSpacingRuleNeedsAt } from '../../../shared/schema/line-spacing.js';
import { paragraphFieldsFromNode } from '../paragraph-format-commands.js';
import {
  createEquationNode,
  equationBlockJsonFromAttrs,
  formulaPayloadEqual,
} from '../../blocks/equation/commands.js';
import { formulaPayloadFromBlock } from '../../blocks/equation/document.js';
import { isStoredSha256 } from '../../../shared/images/asset.js';
import { createImageNode, imageBlockJsonFromAttrs } from '../../blocks/image/commands.js';
import { diagramBlockJsonFromAttrs, diagramPayloadEqual } from '../../blocks/diagram/commands.js';
import { diagramPayloadFromBlock } from '../../blocks/diagram/document.js';
import { createCanvasNode, canvasBlockJsonFromAttrs } from '../../blocks/canvas/commands.js';
import { createDiagramNode } from '../../blocks/diagram/commands.js';
import { createDrawingNode } from '../../blocks/drawing/commands.js';
import { createSignatureNode } from '../../blocks/signature/commands.js';
import { canvasBlockFromDocument } from '../../blocks/canvas/document.js';
import { canvasBodyFromLegacyBlock } from '../../blocks/canvas/legacy.js';
import { drawingBlockJsonFromAttrs } from '../../blocks/drawing/commands.js';
import { drawingPayloadFromBlock } from '../../blocks/drawing/document.js';
import { signatureBlockJsonFromAttrs } from '../../blocks/signature/commands.js';
import { createTableNode, tableBlockJsonFromAttrs } from '../../blocks/table/commands.js';
import { columnsBlockJsonFromAttrs, createColumnsNode } from '../../blocks/columns/commands.js';
import { columnsPayloadFromBlock } from '../../blocks/columns/document.js';
import { payloadEqual, stringifyPayload } from '../../blocks/structured/payload.js';
import { tablePayloadFromBlock } from '../../blocks/table/document.js';

const TEXT_TYPES = new Set([
  'paragraph',
  'heading',
  'list',
  'quote',
  'code',
  'divider',
  'pageBreak',
]);

export function isTextBlockType(type: unknown): boolean {
  return typeof type === 'string' && TEXT_TYPES.has(type);
}

function inlineText(content: JsonValue | undefined): string {
  if (!Array.isArray(content)) {
    return '';
  }
  const parts: BodyInline[] = [];
  for (const part of content) {
    if (typeof part !== 'object' || part === null || Array.isArray(part)) {
      continue;
    }
    parts.push(part as unknown as BodyInline);
  }
  return formattedInlineText(parts);
}

function inlineContent(content: JsonValue | undefined, schema: Schema = editorSchema) {
  const nodes = inlineContentFromJson(content, schema);
  return nodes.length > 0 ? nodes : null;
}

function textRunsFromNode(node: ProseNode): JsonObject[] {
  return mergeAdjacentRuns(inlineRunsFromFragment(node.content)).filter((run) => {
    if (run.type === 'text' || run.type === 'link') {
      return String(run.text ?? '').length > 0;
    }
    return true;
  });
}

function paragraphFieldsFrom(block: JsonObject): Record<string, JsonValue> {
  const fields: Record<string, JsonValue> = {
    align: block.align ?? 'left',
    spaceBefore: block.spaceBefore ?? 0,
    ...(block.spaceAfter !== undefined ? { spaceAfter: block.spaceAfter } : {}),
    indents: block.indents ?? { left: 0, first: 0, hanging: 0 },
  };
  if (isLineSpacingRule(block.lineSpacing)) {
    fields.lineSpacing = block.lineSpacing;
    if (lineSpacingRuleNeedsAt(block.lineSpacing) && typeof block.lineSpacingAt === 'number') {
      fields.lineSpacingAt = block.lineSpacingAt;
    }
  }
  if (block.dontAddSpaceBetweenSameStyle === true) {
    fields.dontAddSpaceBetweenSameStyle = true;
  }
  return fields;
}

function paragraphAttrsFrom(block: JsonObject, blockId: string): Record<string, JsonValue> {
  const indents = (block.indents ?? { left: 0, right: 0, first: 0, hanging: 0 }) as JsonObject;
  const lineSpacing = isLineSpacingRule(block.lineSpacing) ? block.lineSpacing : null;
  const lineSpacingAt = lineSpacing !== null && lineSpacingRuleNeedsAt(lineSpacing) && typeof block.lineSpacingAt === 'number'
    ? block.lineSpacingAt
    : null;
  return {
    blockId,
    align: block.align ?? 'left',
    lineSpacing,
    lineSpacingAt,
    spaceBefore: block.spaceBefore ?? 0,
    spaceAfter: block.spaceAfter !== undefined ? block.spaceAfter : null,
    indentLeft: indents.left ?? 0,
    indentRight: indents.right ?? 0,
    indentFirst: indents.first ?? 0,
    indentHanging: indents.hanging ?? 0,
    dontAddSpaceBetweenSameStyle: block.dontAddSpaceBetweenSameStyle === true
      ? true
      : block.dontAddSpaceBetweenSameStyle === false
        ? false
        : null,
  };
}

function createParagraphNode(schema: Schema, block: JsonObject, blockId: string, content: JsonValue | undefined): ProseNode {
  const attrs = paragraphAttrsFrom(block, blockId);
  const inline = inlineContent(content, schema);
  return schema.nodes.paragraph.create(attrs, inline);
}

function listItemSpacingAttrsFromNode(node: ProseNode): Record<string, JsonValue> {
  const json: JsonObject = {
    align: node.attrs.align ?? 'left',
    lineSpacing: node.attrs.lineSpacing,
    lineSpacingAt: node.attrs.lineSpacingAt,
    spaceBefore: node.attrs.spaceBefore ?? 0,
    spaceAfter: node.attrs.spaceAfter,
  };
  return listItemSpacingAttrs(json);
}

function listItemSpacingAttrs(item: JsonObject): Record<string, JsonValue> {
  const fields: Record<string, JsonValue> = {};
  if (typeof item.align === 'string' && item.align !== 'left') {
    fields.align = item.align;
  }
  if (isLineSpacingRule(item.lineSpacing)) {
    fields.lineSpacing = item.lineSpacing;
    if (lineSpacingRuleNeedsAt(item.lineSpacing) && typeof item.lineSpacingAt === 'number') {
      fields.lineSpacingAt = item.lineSpacingAt;
    }
  }
  if (typeof item.spaceBefore === 'number' && item.spaceBefore !== 0) {
    fields.spaceBefore = item.spaceBefore;
  }
  if (item.spaceAfter !== undefined && item.spaceAfter !== null) {
    fields.spaceAfter = item.spaceAfter;
  }
  return fields;
}

function listItemsFromBlock(block: JsonObject, schema: Schema, checklist: boolean): ProseNode[] {
  const items = Array.isArray(block.items) ? block.items : [];
  const itemType = checklist ? schema.nodes.checklist_item : schema.nodes.list_item;
  return items.map((raw) => {
    const item = raw as JsonObject;
    const level = typeof item.level === 'number' ? item.level : 0;
    const attrs = checklist
      ? { level, checked: item.checked === true, ...listItemSpacingAttrs(item) }
      : { level, ...listItemSpacingAttrs(item) };
    const inline = inlineContent(item.content, schema);
    return itemType.create(attrs, inline);
  });
}

export function blockNodeFromJson(block: JsonObject, schema: Schema = editorSchema): ProseNode | null {
  const type = block.type;
  const blockId = typeof block.id === 'string' ? block.id : '';
  if (type === 'paragraph') {
    return createParagraphNode(schema, block, blockId, block.content);
  }
  if (type === 'heading') {
    const level = typeof block.level === 'number' ? block.level : 1;
    const inline = inlineContent(block.content, schema);
    const layout = paragraphAttrsFrom(block, blockId);
    return schema.nodes.heading.create({
      blockId,
      level,
      align: layout.align,
      lineSpacing: layout.lineSpacing,
      lineSpacingAt: layout.lineSpacingAt,
      spaceBefore: layout.spaceBefore,
      spaceAfter: layout.spaceAfter,
      indentLeft: layout.indentLeft,
      indentRight: layout.indentRight,
      indentFirst: layout.indentFirst,
      indentHanging: layout.indentHanging,
    }, inline);
  }
  if (type === 'list') {
    const style = block.style;
    if (style === 'bulleted') {
      const items = listItemsFromBlock(block, schema, false);
      if (items.length === 0) {
        items.push(schema.nodes.list_item.create({ level: 0 }));
      }
      return schema.nodes.bullet_list.create({ blockId }, items);
    }
    if (style === 'numbered') {
      const items = listItemsFromBlock(block, schema, false);
      if (items.length === 0) {
        items.push(schema.nodes.list_item.create({ level: 0 }));
      }
      return schema.nodes.ordered_list.create({ blockId }, items);
    }
    if (style === 'checklist') {
      const items = listItemsFromBlock(block, schema, true);
      if (items.length === 0) {
        items.push(schema.nodes.checklist_item.create({ level: 0, checked: false }));
      }
      return schema.nodes.checklist.create({ blockId }, items);
    }
    return null;
  }
  if (type === 'quote') {
    const inline = inlineContent(block.content, schema);
    const layout = paragraphAttrsFrom(block, blockId);
    return schema.nodes.blockquote.create({
      blockId,
      align: layout.align,
      lineSpacing: layout.lineSpacing,
      lineSpacingAt: layout.lineSpacingAt,
      spaceBefore: layout.spaceBefore,
      spaceAfter: layout.spaceAfter,
    }, inline);
  }
  if (type === 'code') {
    const text = typeof block.text === 'string' ? block.text : '';
    const content = text.length > 0 ? schema.text(text.replace(/\r\n/g, '\n')) : null;
    const language = typeof block.language === 'string' ? block.language : '';
    return schema.nodes.code_block.create({ blockId, language }, content);
  }
  if (type === 'divider') {
    return schema.nodes.horizontal_rule.create({ blockId });
  }
  if (type === 'pageBreak') {
    return schema.nodes.page_break.create({ blockId });
  }
  if (type === 'table') {
    return createTableNode(schema, block, blockId);
  }
  if (type === 'formula') {
    return createEquationNode(schema, block, blockId);
  }
  if (type === 'image') {
    return createImageNode(schema, block, blockId);
  }
  if (type === 'canvas') {
    return createCanvasNode(schema, canvasBodyFromLegacyBlock(block) ?? canvasBlockFromDocument(block), blockId);
  }
  if (type === 'diagram') {
    return createDiagramNode(schema, block, blockId);
  }
  if (type === 'drawing') {
    return createDrawingNode(schema, block, blockId);
  }
  if (type === 'signature') {
    return createSignatureNode(schema, block, blockId);
  }
  if (type === 'columns') {
    return createColumnsNode(schema, block, blockId);
  }
  if (typeof type === 'string') {
    return schema.nodes.foreign_block.create({
      blockId,
      blockType: type,
      payload: stringifyPayload(block),
    });
  }
  return null;
}

export function editorDocFromDocument(opened: DocumentMessage, schema: Schema = editorSchema): ProseNode {
  const document = repairRepeatedBlockIds(opened, newBlockId).document;
  const blocks = document.blocks.length === 0
    ? [schema.nodes.paragraph.create({ blockId: '' })]
    : document.blocks.map((block) => {
      const node = blockNodeFromJson(block as JsonObject, schema);
      if (node === null) {
        return schema.nodes.paragraph.create({ blockId: '' });
      }
      return node;
    });
  return schema.node('doc', null, blocks);
}

function paragraphFieldsEqual(left: Record<string, JsonValue>, right: Record<string, JsonValue>): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function paragraphBlockJson(node: ProseNode, base: JsonObject | null, mint: () => string): JsonObject {
  const blockId = node.attrs.blockId || mint();
  const content = textRunsFromNode(node);
  const fields = paragraphFieldsFromNode(node) as Record<string, JsonValue>;
  const baseFields = base && base.type === 'paragraph'
    ? paragraphFieldsFrom(base)
    : paragraphFieldsFrom({});
  const unchanged = base
    && base.type === 'paragraph'
    && base.id === blockId
    && inlineJsonEqual(base.content, content)
    && paragraphFieldsEqual(baseFields, fields);
  if (unchanged) {
    return base;
  }
  return {
    type: 'paragraph',
    id: blockId,
    ...fields,
    content,
  };
}

function headingLayoutFields(node: ProseNode): Record<string, JsonValue> {
  const spacing = paragraphFieldsFromNode(node) as Record<string, JsonValue>;
  const align = typeof node.attrs.align === 'string' ? node.attrs.align : 'left';
  const right = Number(node.attrs.indentRight ?? 0);
  const indents: Record<string, JsonValue> = {
    left: Number(node.attrs.indentLeft ?? 0),
    first: Number(node.attrs.indentFirst ?? 0),
    hanging: Number(node.attrs.indentHanging ?? 0),
  };
  if (right !== 0) {
    indents.right = right;
  }
  const fields: Record<string, JsonValue> = {};
  if (align !== 'left') {
    fields.align = align;
  }
  if (typeof spacing.lineSpacing === 'string') {
    fields.lineSpacing = spacing.lineSpacing;
    if (typeof spacing.lineSpacingAt === 'number') {
      fields.lineSpacingAt = spacing.lineSpacingAt;
    }
  }
  if (typeof spacing.spaceBefore === 'number' && spacing.spaceBefore !== 0) {
    fields.spaceBefore = spacing.spaceBefore;
  }
  if (spacing.spaceAfter !== undefined) {
    fields.spaceAfter = spacing.spaceAfter;
  }
  if (Number(indents.left) !== 0 || Number(indents.first) !== 0 || Number(indents.hanging) !== 0 || right !== 0) {
    fields.indents = indents;
  }
  return fields;
}

function headingBlockJson(node: ProseNode, base: JsonObject | null, mint: () => string): JsonObject {
  const blockId = node.attrs.blockId || mint();
  const level = Number(node.attrs.level) || 1;
  const content = textRunsFromNode(node);
  const fields = headingLayoutFields(node);
  const next = {
    type: 'heading',
    id: blockId,
    level,
    ...fields,
    content,
  };
  const unchanged = base
    && base.type === 'heading'
    && base.id === blockId
    && base.level === level
    && inlineJsonEqual(base.content, content)
    && paragraphFieldsEqual(headingLayoutFromBlock(base), fields);
  if (unchanged) {
    return base;
  }
  return next;
}

function headingLayoutFromBlock(block: JsonObject): Record<string, JsonValue> {
  const fields: Record<string, JsonValue> = {
    ...listItemSpacingAttrs(block),
  };
  if (typeof block.align === 'string' && block.align !== 'left') {
    fields.align = block.align;
  }
  const raw = block.indents;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const rec = raw as JsonObject;
    const left = Number(rec.left ?? 0);
    const first = Number(rec.first ?? 0);
    const hanging = Number(rec.hanging ?? 0);
    const right = Number(rec.right ?? 0);
    if (left !== 0 || first !== 0 || hanging !== 0 || right !== 0) {
      const indents: Record<string, JsonValue> = { left, first, hanging };
      if (right !== 0) {
        indents.right = right;
      }
      fields.indents = indents;
    }
  }
  return fields;
}

function listItemsToJson(node: ProseNode, checklist: boolean): JsonObject[] {
  const itemName = checklist ? 'checklist_item' : 'list_item';
  const items: JsonObject[] = [];
  node.forEach((child) => {
    if (child.type.name !== itemName) {
      return;
    }
    const entry: JsonObject = {
      level: child.attrs.level ?? 0,
      content: textRunsFromNode(child),
      ...listItemSpacingAttrsFromNode(child),
    };
    if (checklist) {
      entry.checked = child.attrs.checked === true;
    }
    items.push(entry);
  });
  return items;
}

function listItemsEqual(left: JsonObject[], right: JsonObject[]): boolean {
  if (left.length !== right.length) {
    return false;
  }
  return left.every((item, index) => {
    const other = right[index];
    if ((item.level ?? 0) !== (other.level ?? 0)) {
      return false;
    }
    if (Object.hasOwn(item, 'checked') || Object.hasOwn(other, 'checked')) {
      if (item.checked !== other.checked) {
        return false;
      }
    }
    if (!paragraphFieldsEqual(listItemSpacingAttrs(item), listItemSpacingAttrs(other))) {
      return false;
    }
    return JSON.stringify(item.content ?? []) === JSON.stringify(other.content ?? []);
  });
}

function listBlockJson(
  node: ProseNode,
  style: 'bulleted' | 'numbered' | 'checklist',
  base: JsonObject | null,
  mint: () => string,
): JsonObject {
  const blockId = node.attrs.blockId || mint();
  const checklist = style === 'checklist';
  const items = listItemsToJson(node, checklist);
  const unchanged = base
    && base.type === 'list'
    && base.style === style
    && base.id === blockId
    && listItemsEqual(
      items,
      Array.isArray(base.items) ? base.items as JsonObject[] : [],
    );
  if (unchanged) {
    return base;
  }
  return {
    type: 'list',
    id: blockId,
    style,
    items,
  };
}

function quoteBlockJson(node: ProseNode, base: JsonObject | null, mint: () => string): JsonObject {
  const blockId = node.attrs.blockId || mint();
  const content = textRunsFromNode(node);
  const nextFields = quoteLayoutFieldsFromNode(node);
  const baseFields = base && base.type === 'quote' ? quoteLayoutFromBlock(base) : {};
  const unchanged = base
    && base.type === 'quote'
    && base.id === blockId
    && inlineJsonEqual(base.content, content)
    && paragraphFieldsEqual(baseFields, nextFields);
  if (unchanged) {
    return base;
  }
  return {
    type: 'quote',
    id: blockId,
    ...nextFields,
    content,
  };
}

function quoteLayoutFieldsFromNode(node: ProseNode): Record<string, JsonValue> {
  const fields: Record<string, JsonValue> = {};
  const align = typeof node.attrs.align === 'string' ? node.attrs.align : 'left';
  if (align !== 'left') {
    fields.align = align;
  }
  if (typeof node.attrs.lineSpacing === 'string' && isLineSpacingRule(node.attrs.lineSpacing)) {
    fields.lineSpacing = node.attrs.lineSpacing;
    if (lineSpacingRuleNeedsAt(node.attrs.lineSpacing) && typeof node.attrs.lineSpacingAt === 'number') {
      fields.lineSpacingAt = node.attrs.lineSpacingAt;
    }
  }
  if (typeof node.attrs.spaceBefore === 'number' && node.attrs.spaceBefore !== 0) {
    fields.spaceBefore = node.attrs.spaceBefore;
  }
  if (node.attrs.spaceAfter !== null && node.attrs.spaceAfter !== undefined) {
    fields.spaceAfter = node.attrs.spaceAfter;
  }
  return fields;
}

function quoteLayoutFromBlock(block: JsonObject): Record<string, JsonValue> {
  return listItemSpacingAttrs(block);
}

function normalizeCodeText(text: string): string {
  return text.replace(/\r\n/g, '\n');
}

function codeBlockJson(node: ProseNode, base: JsonObject | null, mint: () => string): JsonObject {
  const blockId = node.attrs.blockId || mint();
  const text = normalizeCodeText(node.textContent);
  const language = typeof node.attrs.language === 'string' ? node.attrs.language : '';
  const baseLanguage = base && typeof base.language === 'string' ? base.language : '';
  const unchanged = base
    && base.type === 'code'
    && base.id === blockId
    && normalizeCodeText(String(base.text ?? '')) === text
    && baseLanguage === language;
  if (unchanged) {
    return base;
  }
  const json: JsonObject = {
    type: 'code',
    id: blockId,
    text,
  };
  if (language.length > 0) {
    json.language = language;
  }
  return json;
}

function atomBlockJson(type: string, node: ProseNode, base: JsonObject | null, mint: () => string): JsonObject {
  const blockId = node.attrs.blockId || mint();
  if (base && base.type === type && base.id === blockId) {
    return base;
  }
  return { type, id: blockId };
}

export function blockJsonFromNode(
  node: ProseNode,
  base: JsonObject | null,
  mint: () => string,
): JsonObject {
  switch (node.type.name) {
    case 'paragraph':
      return paragraphBlockJson(node, base, mint);
    case 'heading':
      return headingBlockJson(node, base, mint);
    case 'bullet_list':
      return listBlockJson(node, 'bulleted', base, mint);
    case 'ordered_list':
      return listBlockJson(node, 'numbered', base, mint);
    case 'checklist':
      return listBlockJson(node, 'checklist', base, mint);
    case 'blockquote':
      return quoteBlockJson(node, base, mint);
    case 'code_block':
      return codeBlockJson(node, base, mint);
    case 'horizontal_rule':
      return atomBlockJson('divider', node, base, mint);
    case 'page_break':
      return atomBlockJson('pageBreak', node, base, mint);
    case 'structured_block': {
      const blockId = node.attrs.blockId || mint();
      if (node.attrs.blockType === 'table') {
        const next = tableBlockJsonFromAttrs(blockId, node.attrs);
        const basePayload = base && base.type === 'table' ? tablePayloadFromBlock(base) : null;
        const nextPayload = tablePayloadFromBlock(next);
        if (base && base.type === 'table' && base.id === blockId && payloadEqual(basePayload, nextPayload)) {
          return base;
        }
        return next;
      }
      if (node.attrs.blockType === 'formula') {
        const next = equationBlockJsonFromAttrs(blockId, node.attrs);
        const basePayload = base && base.type === 'formula' ? formulaPayloadFromBlock(base) : null;
        const nextPayload = formulaPayloadFromBlock(next);
        if (base && base.type === 'formula' && base.id === blockId
          && basePayload !== null && formulaPayloadEqual(basePayload, nextPayload)) {
          return base;
        }
        return next;
      }
      if (node.attrs.blockType === 'image') {
        const next = imageBlockJsonFromAttrs(blockId, node.attrs);
        if (base && base.type === 'image' && base.id === blockId && JSON.stringify(base) === JSON.stringify(next)) {
          return base;
        }
        return next;
      }
      if (node.attrs.blockType === 'diagram') {
        const next = diagramBlockJsonFromAttrs(blockId, node.attrs);
        const basePayload = base && base.type === 'diagram' ? diagramPayloadFromBlock(base) : null;
        const nextPayload = diagramPayloadFromBlock(next);
        if (base && base.type === 'diagram' && base.id === blockId
          && basePayload !== null && diagramPayloadEqual(basePayload, nextPayload)) {
          return base;
        }
        return next;
      }
      if (node.attrs.blockType === 'columns') {
        const next = columnsBlockJsonFromAttrs(blockId, node.attrs);
        const basePayload = base && base.type === 'columns' ? columnsPayloadFromBlock(base) : null;
        const nextPayload = columnsPayloadFromBlock(next);
        if (base && base.type === 'columns' && base.id === blockId && payloadEqual(basePayload, nextPayload)) {
          return base;
        }
        return next;
      }
      if (node.attrs.blockType === 'canvas') {
        const next = canvasBlockJsonFromAttrs(blockId, node.attrs);
        if (base && base.type === 'canvas' && base.id === blockId && JSON.stringify(base) === JSON.stringify(next)) {
          return base;
        }
        return next;
      }
      if (node.attrs.blockType === 'drawing') {
        const next = drawingBlockJsonFromAttrs(blockId, node.attrs);
        const basePayload = base && base.type === 'drawing' ? drawingPayloadFromBlock(base) : null;
        const nextPayload = drawingPayloadFromBlock(next);
        if (base && base.type === 'drawing' && base.id === blockId && payloadEqual(basePayload, nextPayload)) {
          return base;
        }
        return next;
      }
      if (node.attrs.blockType === 'signature') {
        const next = signatureBlockJsonFromAttrs(blockId, node.attrs);
        if (base && base.type === 'signature' && base.id === blockId && JSON.stringify(base) === JSON.stringify(next)) {
          return base;
        }
        return next;
      }
      if (base) {
        return base;
      }
      return { type: node.attrs.blockType ?? 'unknown', id: blockId };
    }
    case 'foreign_block':
      if (base) {
        return base;
      }
      return { type: node.attrs.blockType ?? 'unknown', id: node.attrs.blockId || mint() };
    default:
      return { type: 'paragraph', id: mint(), ...paragraphFieldsFrom({}), content: textRunsFromNode(node) };
  }
}

export function blockIdsFromDocument(document: DocumentMessage): string[] {
  const ids: string[] = [];
  for (const block of document.blocks) {
    if (typeof block.id === 'string') {
      ids.push(block.id);
    }
  }
  return ids;
}

function unfilledMediaBlock(block: JsonObject): boolean {
  if (block.type !== 'image' && block.type !== 'signature') {
    return false;
  }
  return typeof block.sha256 !== 'string' || !isStoredSha256(block.sha256);
}

export function documentFromEditorDoc(
  base: DocumentMessage,
  doc: ProseNode,
  mint: () => string,
): { document: DocumentMessage; blockIds: string[]; unchanged: boolean } {
  const blocks: JsonObject[] = [];
  const ids: string[] = [];
  let index = 0;
  let unchanged = true;
  for (let childIndex = 0; childIndex < doc.childCount; childIndex += 1) {
    const node = doc.child(childIndex);
    const baseBlock = index < base.blocks.length ? (base.blocks[index] as JsonObject) : null;
    const next = blockJsonFromNode(node, baseBlock, mint);
    if (unfilledMediaBlock(next)) {
      unchanged = false;
      index += 1;
      continue;
    }
    blocks.push(next);
    if (typeof next.id === 'string') {
      ids.push(next.id);
    }
    if (next !== baseBlock) {
      unchanged = false;
    }
    index += 1;
  }
  if (blocks.length === 0) {
    const id = mint();
    blocks.push({
      type: 'paragraph',
      id,
      align: 'left',
      spaceBefore: 0,
      indents: { left: 0, first: 0, hanging: 0 },
      content: [],
    });
    ids.push(id);
    unchanged = false;
  }
  if (index !== base.blocks.length) {
    unchanged = false;
  }
  if (unchanged) {
    return { document: base, blockIds: blockIdsFromDocument(base), unchanged: true };
  }
  const nextDocument: DocumentMessage = repairRepeatedBlockIds({
    view: base.view,
    page: base.page,
    header: base.header,
    footer: base.footer,
    blocks,
  } as DocumentMessage, mint).document;
  if (base.pagelessWidth !== undefined) {
    nextDocument.pagelessWidth = base.pagelessWidth;
  }
  if (isLineSpacingRule(base.defaultLineSpacing)) {
    nextDocument.defaultLineSpacing = base.defaultLineSpacing;
  }
  if (base.defaultParagraph && typeof base.defaultParagraph === 'object') {
    nextDocument.defaultParagraph = base.defaultParagraph;
  }
  return {
    document: nextDocument,
    blockIds: ids,
    unchanged: false,
  };
}

export interface EditorBlockSnapshot {
  type: string;
  level?: number;
  style?: string;
  checked?: boolean;
  text?: string;
  id?: string;
}

export function editorBlockSnapshot(doc: ProseNode): EditorBlockSnapshot[] {
  const snapshots: EditorBlockSnapshot[] = [];
  doc.forEach((node) => {
    switch (node.type.name) {
      case 'paragraph':
        snapshots.push({ type: 'paragraph', id: node.attrs.blockId, text: node.textContent });
        break;
      case 'heading':
        snapshots.push({
          type: 'heading',
          id: node.attrs.blockId,
          level: node.attrs.level,
          text: node.textContent,
        });
        break;
      case 'bullet_list':
        snapshots.push({
          type: 'list',
          style: 'bulleted',
          id: node.attrs.blockId,
          text: node.textContent,
        });
        break;
      case 'ordered_list':
        snapshots.push({
          type: 'list',
          style: 'numbered',
          id: node.attrs.blockId,
          text: node.textContent,
        });
        break;
      case 'checklist':
        snapshots.push({
          type: 'list',
          style: 'checklist',
          id: node.attrs.blockId,
          text: node.textContent,
          checked: node.firstChild?.attrs.checked === true,
        });
        break;
      case 'blockquote':
        snapshots.push({ type: 'quote', id: node.attrs.blockId, text: node.textContent });
        break;
      case 'code_block':
        snapshots.push({ type: 'code', id: node.attrs.blockId, text: node.textContent });
        break;
      case 'horizontal_rule':
        snapshots.push({ type: 'divider', id: node.attrs.blockId });
        break;
      case 'page_break':
        snapshots.push({ type: 'pageBreak', id: node.attrs.blockId });
        break;
      case 'structured_block':
        snapshots.push({ type: node.attrs.blockType, id: node.attrs.blockId });
        break;
      case 'foreign_block':
        snapshots.push({ type: node.attrs.blockType, id: node.attrs.blockId });
        break;
      default:
        snapshots.push({ type: node.type.name, text: node.textContent });
    }
  });
  return snapshots;
}

export function cloneBlockWithNewId(block: JsonObject, mint: () => string): JsonObject {
  return withNewBlockIds(structuredClone(block) as JsonObject, mint);
}

export function blocksJsonFromRange(doc: ProseNode, fromIndex: number, toIndex: number): JsonObject[] {
  const from = Math.max(0, Math.min(fromIndex, doc.childCount - 1));
  const to = Math.max(from, Math.min(toIndex, doc.childCount - 1));
  const indices: number[] = [];
  for (let index = from; index <= to; index += 1) {
    indices.push(index);
  }
  return blocksJsonFromIndices(doc, indices);
}

export function blocksJsonFromIndices(doc: ProseNode, indices: readonly number[]): JsonObject[] {
  const blocks: JsonObject[] = [];
  const sorted = [...indices].sort((left, right) => left - right);
  for (const index of sorted) {
    if (index < 0 || index >= doc.childCount) {
      continue;
    }
    blocks.push(blockJsonFromNode(doc.child(index), null, () => ''));
  }
  return blocks;
}

export function visibleEditorText(document: DocumentMessage): string {
  const parts: string[] = [];
  for (const block of document.blocks) {
    if (block.type === 'paragraph' || block.type === 'heading' || block.type === 'quote') {
      parts.push(inlineText(block.content));
      continue;
    }
    if (block.type === 'list' && Array.isArray(block.items)) {
      for (const item of block.items) {
        if (typeof item === 'object' && item !== null && !Array.isArray(item)) {
          parts.push(inlineText((item as JsonObject).content));
        }
      }
      continue;
    }
    if (block.type === 'code' && typeof block.text === 'string') {
      parts.push(block.text.replace(/\r\n/g, '\n'));
    }
  }
  return parts.join('\n');
}

export function visibleParagraphTexts(document: DocumentMessage): string[] {
  const texts: string[] = [];
  for (const block of document.blocks) {
    if (block.type !== 'paragraph') {
      continue;
    }
    texts.push(inlineText(block.content));
  }
  return texts;
}

export function paragraphIds(document: DocumentMessage): string[] {
  return blockIdsFromDocument(document);
}
