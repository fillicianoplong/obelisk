import { drawDemoFlowchart } from '../../../shared/print/diagram-draw.js';

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index]!);
  }
  return btoa(binary);
}

/** Theme-independent diagram raster for export (stroke uses print colours). */
export async function diagramExportPng(): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 120;
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    return '';
  }
  drawDemoFlowchart(ctx, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((value) => resolve(value), 'image/png');
  });
  if (blob === null) {
    return '';
  }
  return bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
}