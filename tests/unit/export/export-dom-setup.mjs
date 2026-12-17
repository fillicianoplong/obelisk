import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseHTML } from 'linkedom';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SAMPLE_PNG = readFileSync(
  path.join(root, 'scripts/fixtures/word-export-sample/formula-fallback.png'),
);

/**
 * Minimal browser surface for renderer export helpers in Node unit tests.
 * @returns {{ document: Document, window: Window }}
 */
export function installExportDom() {
  const { window, document } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  for (const key of [
    'window',
    'document',
    'HTMLElement',
    'HTMLCanvasElement',
    'HTMLImageElement',
    'Image',
    'XMLSerializer',
    'DOMParser',
    'Blob',
  ]) {
    globalThis[key] = window[key];
  }
  globalThis.CSS = { escape: (value) => value };
  globalThis.btoa = (binary) => Buffer.from(binary, 'binary').toString('base64');
  globalThis.atob = (base64) => Buffer.from(base64, 'base64').toString('binary');
  globalThis.createImageBitmap = async () => ({
    width: SAMPLE_PNG.length > 0 ? 8 : 1,
    height: 8,
    close() {},
  });

  window.HTMLCanvasElement.prototype.getContext = function getContext(type) {
    if (type === '2d') {
      return {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        lineCap: 'butt',
        lineJoin: 'miter',
        globalAlpha: 1,
        fillRect() {},
        stroke() {},
        beginPath() {},
        moveTo() {},
        lineTo() {},
        drawImage() {},
      };
    }
    return null;
  };
  window.HTMLCanvasElement.prototype.toDataURL = function toDataURL(mime) {
    return `data:${mime ?? 'image/png'};base64,${Buffer.from(SAMPLE_PNG).toString('base64')}`;
  };
  window.HTMLCanvasElement.prototype.toBlob = function toBlob(callback, mime) {
    callback(new window.Blob([SAMPLE_PNG], { type: mime ?? 'image/png' }));
  };

  return { window, document };
}

export function mountRasterPreview(document, blockId) {
  const host = document.createElement('div');
  host.className = 'image-block-view';
  host.setAttribute('data-block-id', blockId);
  const img = document.createElement('img');
  Object.defineProperty(img, 'naturalWidth', { value: 48, configurable: true });
  Object.defineProperty(img, 'naturalHeight', { value: 24, configurable: true });
  host.appendChild(img);
  document.body.appendChild(host);
}

export function mountAnimatedGifPreview(document, blockId, gifBytes) {
  const host = document.createElement('div');
  host.className = 'image-block-view';
  host.setAttribute('data-block-id', blockId);
  const img = document.createElement('img');
  Object.defineProperty(img, 'currentSrc', {
    configurable: true,
    get: () => 'blob:animated-gif',
  });
  host.appendChild(img);
  document.body.appendChild(host);
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url) === 'blob:animated-gif') {
      return { blob: async () => new globalThis.Blob([gifBytes], { type: 'image/gif' }) };
    }
    if (previousFetch !== undefined) {
      return previousFetch(url);
    }
    throw new Error(`unexpected fetch ${String(url)}`);
  };
  return () => {
    globalThis.fetch = previousFetch;
  };
}

export { SAMPLE_PNG };