import { OBELISK_BLOCKS_MIME } from '../../shared/clipboard.js';
import type { JsonObject, JsonValue } from '../../shared/ipc/types.js';
import { checkDocument } from '../../shared/schema/check.js';
import type { Block } from '../../shared/schema/types.js';
import { isBlockId, newBlockId } from '../editor/block-id.js';

export { OBELISK_BLOCKS_MIME };

export interface ObeliskClipboardPayload {
  format: 'obelisk';
  formatVersion: 1;
  blocks: JsonObject[];
}

function blockShapeOk(block: JsonObject): boolean {
  return typeof block.type === 'string'
    && typeof block.id === 'string'
    && isBlockId(block.id);
}

export function serializeObeliskClipboard(blocks: readonly JsonObject[]): string {
  const payload: ObeliskClipboardPayload = {
    format: 'obelisk',
    formatVersion: 1,
    blocks: blocks.map((block) => structuredClone(block) as JsonObject),
  };
  return JSON.stringify(payload);
}

function isBlockRecord(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseObeliskClipboard(raw: string): JsonObject[] | null {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return null;
  }
  const record = parsed as ObeliskClipboardPayload;
  if (record.format !== 'obelisk' || record.formatVersion !== 1 || !Array.isArray(record.blocks)) {
    return null;
  }
  if (!record.blocks.every((block) => isBlockRecord(block) && blockShapeOk(block))) {
    return null;
  }
  if (!blocksMatchOpenedFile(record.blocks)) {
    return null;
  }
  return record.blocks;
}

const SHELL_IDS = [
  'ffffffff-ffff-4fff-8fff-ffffffffffff',
  'ffffffff-ffff-4fff-8fff-fffffffffffe',
  'ffffffff-ffff-4fff-8fff-fffffffffffd',
  'ffffffff-ffff-4fff-8fff-fffffffffffc',
];

function collectBlockIds(value: unknown, used: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectBlockIds(item, used);
    }
    return;
  }
  if (typeof value !== 'object' || value === null) {
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (key === 'id' && typeof child === 'string') {
      used.add(child);
    } else {
      collectBlockIds(child, used);
    }
  }
}

function unusedBlockId(used: Set<string>): string {
  for (const candidate of SHELL_IDS) {
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
  }
  let id = newBlockId();
  while (used.has(id)) {
    id = newBlockId();
  }
  used.add(id);
  return id;
}

function shellParagraph(id: string): JsonObject {
  return {
    id,
    align: 'left',
    lineSpacing: 'single',
    spaceBefore: 0,
    spaceAfter: 0,
    indents: { left: 0, first: 0, hanging: 0 },
    content: [],
  };
}

/** Same checks as opening a file. A bad payload is not Obelisk blocks. */
function blocksMatchOpenedFile(blocks: readonly JsonObject[]): boolean {
  const used = new Set<string>();
  collectBlockIds(blocks, used);
  const document = {
    view: 'pageless',
    page: {
      paper: 'letter',
      orientation: 'portrait',
      margins: { top: 1, right: 1, bottom: 1, left: 1 },
    },
    header: shellParagraph(unusedBlockId(used)),
    footer: shellParagraph(unusedBlockId(used)),
    blocks,
  };
  try {
    return checkDocument(document).ok;
  } catch {
    return false;
  }
}

function remintTree(value: JsonValue, mint: () => string): JsonValue {
  if (Array.isArray(value)) {
    return value.map((item) => remintTree(item, mint));
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  const copy: JsonObject = {};
  for (const [key, child] of Object.entries(value)) {
    if (key === 'id' && typeof child === 'string' && isBlockId(child)) {
      copy[key] = mint();
    } else {
      copy[key] = remintTree(child, mint);
    }
  }
  return copy;
}

export function remintObeliskBlocks(blocks: readonly JsonObject[], mint: () => string = newBlockId): Block[] {
  return blocks.map((block) => remintTree(block, mint) as unknown as Block);
}