import { FORMAT_NAME, FORMAT_VERSION } from '../schema/limits.js';
import type { Document, Manifest, ManifestImage } from '../schema/types.js';
import { isStoredSha256, manifestEntryFromAsset, type StoredImageAsset } from '../images/asset.js';

function imageHashesInBlock(block: {
  type: string;
  sha256?: string;
  columns?: { blocks: unknown[] }[];
  objects?: { kind?: string; sha256?: string }[];
}): string[] {
  const hashes: string[] = [];
  if (block.type === 'image' || block.type === 'signature') {
    if (typeof block.sha256 === 'string') {
      hashes.push(block.sha256);
    }
  }
  if (block.type === 'canvas' && Array.isArray(block.objects)) {
    for (const object of block.objects) {
      if (object === undefined) {
        continue;
      }
      if ((object.kind === 'image' || object.kind === 'signature')
        && typeof object.sha256 === 'string'
        && isStoredSha256(object.sha256)) {
        hashes.push(object.sha256);
      }
    }
  }
  if (block.type === 'columns' && Array.isArray(block.columns)) {
    for (const column of block.columns) {
      if (!column || !Array.isArray(column.blocks)) {
        continue;
      }
      for (const nested of column.blocks) {
        if (nested && typeof nested === 'object') {
          hashes.push(...imageHashesInBlock(nested as {
            type: string;
            sha256?: string;
            columns?: { blocks: unknown[] }[];
            objects?: { kind?: string; sha256?: string }[];
          }));
        }
      }
    }
  }
  return hashes;
}

function canvasObjectKeepsBytes(
  object: { kind?: string; sha256?: string },
  available: ReadonlySet<string>,
): boolean {
  if (object.kind !== 'image' && object.kind !== 'signature') {
    return true;
  }
  return typeof object.sha256 === 'string' && isStoredSha256(object.sha256) && available.has(object.sha256);
}

function blockWithoutUnavailableCanvasImages<T>(block: T, available: ReadonlySet<string>): T {
  if (typeof block !== 'object' || block === null) {
    return block;
  }
  const record = block as {
    type?: string;
    objects?: { kind?: string; sha256?: string }[];
    columns?: { blocks?: unknown[] }[];
  };
  if (record.type === 'canvas' && Array.isArray(record.objects)) {
    return {
      ...record,
      objects: record.objects.filter((object) => canvasObjectKeepsBytes(object, available)),
    } as T;
  }
  if (record.type === 'columns' && Array.isArray(record.columns)) {
    return {
      ...record,
      columns: record.columns.map((column) => ({
        ...column,
        blocks: Array.isArray(column.blocks)
          ? column.blocks.map((nested) => blockWithoutUnavailableCanvasImages(nested, available))
          : column.blocks,
      })),
    } as T;
  }
  return block;
}

/** Drop canvas pictures and signatures whose bytes are not in the save, so the file can be written. */
export function documentWithoutUnavailableCanvasImages<T extends { blocks: readonly unknown[] }>(
  document: T,
  available: ReadonlySet<string>,
): T {
  return {
    ...document,
    blocks: document.blocks.map((block) => blockWithoutUnavailableCanvasImages(block, available)),
  };
}

export function imageHashesInDocument(document: Document): Set<string> {
  const used = new Set<string>();
  for (const block of document.blocks) {
    for (const hash of imageHashesInBlock(block)) {
      used.add(hash);
    }
  }
  return used;
}

export function buildManifestForSave(
  document: Document,
  writer: string,
  assets: readonly StoredImageAsset[],
): Manifest {
  const used = imageHashesInDocument(document);
  const byHash = new Map<string, StoredImageAsset>();
  for (const asset of assets) {
    byHash.set(asset.sha256, asset);
  }
  const images: ManifestImage[] = [];
  for (const hash of [...used].sort()) {
    const asset = byHash.get(hash);
    if (asset) {
      images.push(manifestEntryFromAsset(asset));
    }
  }
  images.sort((left, right) => (left.sha256 < right.sha256 ? -1 : left.sha256 > right.sha256 ? 1 : 0));
  return {
    format: FORMAT_NAME,
    formatVersion: FORMAT_VERSION,
    writer,
    images,
  };
}