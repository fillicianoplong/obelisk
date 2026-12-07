import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { IMAGE_MAX_BYTES } from '../../shared/schema/limits.js';
import { inspectFileImageBytes } from '../images/inspect.js';

const START_FRAGMENT = '<!--StartFragment-->';
const END_FRAGMENT = '<!--EndFragment-->';

function htmlFragment(value: string): string {
  const start = value.indexOf(START_FRAGMENT);
  const end = value.indexOf(END_FRAGMENT);
  if (start !== -1 && end > start) {
    return value.slice(start + START_FRAGMENT.length, end);
  }
  return value;
}

const FETCH_MS = 4000;
const ANIMATED_EXT = /\.(gif|webp)(?:$|[?#])/i;

function decodeHtml(value: string): string {
  return value
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

/** Clipboard HTML and file-path text that may point at the original animated file. */
export function clipboardImageSources(html: string, plain = '', filePath = ''): string[] {
  const sources: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string): void => {
    const value = decodeHtml(raw.trim());
    if (value.length === 0 || seen.has(value)) {
      return;
    }
    seen.add(value);
    sources.push(value);
  };
  const fragment = htmlFragment(html);
  const pattern = /<img\b[^>]*\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
  for (const match of fragment.matchAll(pattern)) {
    add(match[1] ?? match[2] ?? match[3] ?? '');
  }
  if (filePath.length > 0) {
    add(filePath);
  }
  const firstLine = plain.trim().split(/\r?\n/, 1)[0] ?? '';
  if (ANIMATED_EXT.test(firstLine) || firstLine.startsWith('file:')) {
    add(firstLine);
  }
  return sources;
}

export function isAnimatedImageSource(value: string): boolean {
  const lower = value.toLowerCase();
  if (lower.startsWith('data:image/gif') || lower.startsWith('data:image/webp')) {
    return true;
  }
  return ANIMATED_EXT.test(value);
}

export function isAnimatedImageBytes(bytes: Uint8Array): boolean {
  const inspected = inspectFileImageBytes(bytes);
  return inspected.status === 'ok'
    && (inspected.inspected.type === 'gif' || inspected.inspected.type === 'webp');
}

/** Data-URL bytes, used when the original GIF was inlined in the HTML. */
export function imageBytesFromDataUrl(value: string): Uint8Array | null {
  const match = /^data:([^,]*),([\s\S]*)$/i.exec(value.trim());
  if (!match) {
    return null;
  }
  const meta = (match[1] ?? '').toLowerCase();
  const payload = match[2] ?? '';
  if (meta.includes('svg') || !meta.startsWith('image/')) {
    return null;
  }
  const base64 = meta.split(';').some((part) => part.trim() === 'base64');
  if (!base64) {
    return null;
  }
  const cleaned = payload.replace(/\s/g, '');
  if (cleaned.length === 0) {
    return null;
  }
  try {
    const buffer = Buffer.from(cleaned, 'base64');
    if (buffer.byteLength === 0 || buffer.byteLength > IMAGE_MAX_BYTES) {
      return null;
    }
    return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  } catch {
    return null;
  }
}

export async function fetchBoundedImage(url: string, fetchImpl: typeof fetch = fetch): Promise<Uint8Array | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_MS);
  try {
    const response = await fetchImpl(url, { signal: controller.signal, redirect: 'follow' });
    if (!response.ok) {
      return null;
    }
    const length = Number(response.headers.get('content-length'));
    if (Number.isFinite(length) && length > IMAGE_MAX_BYTES) {
      return null;
    }
    const buffer = new Uint8Array(await response.arrayBuffer());
    if (buffer.byteLength === 0 || buffer.byteLength > IMAGE_MAX_BYTES) {
      return null;
    }
    return buffer;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function readLocalImageFile(source: string): Promise<Uint8Array | null> {
  let filePath: string;
  try {
    if (source.startsWith('file:')) {
      filePath = fileURLToPath(source);
    } else if (/^[a-zA-Z]:[\\/]/.test(source) || source.startsWith('\\\\')) {
      filePath = source;
    } else {
      return null;
    }
  } catch {
    return null;
  }
  try {
    const info = await stat(filePath);
    if (!info.isFile() || info.size > IMAGE_MAX_BYTES) {
      return null;
    }
    const buffer = await readFile(filePath);
    return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  } catch {
    return null;
  }
}

export async function loadClipboardImageSource(source: string): Promise<Uint8Array | null> {
  if (source.startsWith('data:')) {
    return imageBytesFromDataUrl(source);
  }
  if (source.startsWith('https:') || source.startsWith('http:')) {
    return fetchBoundedImage(source);
  }
  return readLocalImageFile(source);
}

export async function resolveClipboardImageBytes(options: {
  html: string;
  text?: string;
  filePath?: string;
  current: Uint8Array | null;
  loadSource?: (source: string) => Promise<Uint8Array | null>;
}): Promise<Uint8Array | null> {
  if (options.current !== null && isAnimatedImageBytes(options.current)) {
    return options.current;
  }
  const load = options.loadSource;
  if (load === undefined) {
    return options.current;
  }
  const sources = clipboardImageSources(options.html, options.text ?? '', options.filePath ?? '')
    .filter(isAnimatedImageSource);
  for (const source of sources) {
    const bytes = await load(source);
    if (bytes !== null && isAnimatedImageBytes(bytes)) {
      return bytes;
    }
  }
  return options.current;
}
