import type { ExportAssets } from '../../../shared/ipc/types.js';

export function emptyExportAssets(): ExportAssets {
  return { mathml: [], formulaPngs: [], firstFramePngs: [], images: [] };
}

export { prepareExportAssets } from './prepare-assets.js';
