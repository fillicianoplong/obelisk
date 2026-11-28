import type { ExportAssets } from '../../../shared/ipc/types.js';

export function emptyExportAssets(): ExportAssets {
  return { mathml: [], formulaPngs: [], firstFramePngs: [] };
}

export { prepareExportAssets } from './prepare-assets.js';