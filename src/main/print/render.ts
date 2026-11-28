import { writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BrowserWindow, nativeTheme } from 'electron';
import type { WebContents } from 'electron';
import { ATOMIC_BLOCK_TYPES } from '../../shared/print/constants.js';
import { simulateMeasuredUnits } from '../../shared/print/layout-measured.js';
import type { DocumentMessage, ExportAssets } from '../../shared/ipc/types.js';
import {
  buildPrintHtmlFromMeasured,
  buildPrintMeasureHtml,
} from '../../shared/print/html-document.js';
import { printMeasurePageScript, type MeasuredPrintUnit } from '../../shared/print/measure-script.js';
import { enrichExportAssets } from '../export/enrich-assets.js';
import { documentUsesFormula } from '../../shared/print/formula-detect.js';
import { katexPrintCss } from './katex-css.js';

const PRINT_READY_TIMEOUT_MS = 30_000;

export interface PrintToPdfOptions {
  pageWidthIn: number;
  pageHeightIn: number;
}

async function loadHtml(
  webContents: WebContents,
  html: string,
  retainDirectory = false,
): Promise<string | undefined> {
  const directory = await mkdtemp(join(tmpdir(), 'obelisk-print-'));
  const file = join(directory, 'document.html');
  await writeFile(file, html, 'utf8');
  const url = pathToFileURL(file).href;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('print-timeout')), PRINT_READY_TIMEOUT_MS);
    const finish = () => {
      clearTimeout(timer);
      resolve();
    };
    webContents.once('did-finish-load', finish);
    void webContents.loadURL(url).catch((error: unknown) => {
      clearTimeout(timer);
      reject(error);
    });
  });
  if (retainDirectory) {
    return directory;
  }
  await rm(directory, { recursive: true, force: true }).catch(() => undefined);
  return undefined;
}

async function measureUnits(webContents: WebContents): Promise<MeasuredPrintUnit[]> {
  const result = await webContents.executeJavaScript(printMeasurePageScript(), true);
  if (!result || !Array.isArray(result.units)) {
    return [];
  }
  return result.units as MeasuredPrintUnit[];
}

export async function renderPrintHtml(
  webContents: WebContents,
  document: DocumentMessage,
  assets: ExportAssets,
): Promise<PrintToPdfOptions & { html: string; pageCount: number; htmlDirectory?: string }> {
  const filledAssets = enrichExportAssets(document, assets);
  let measured = simulateMeasuredUnits(document);
  const measureHtml = buildPrintMeasureHtml(document, filledAssets);
  await loadHtml(webContents, measureHtml);
  const domMeasured = await measureUnits(webContents);
  if (domMeasured.length > 0) {
    const domHeights = new Map<number, number>();
    for (const unit of domMeasured) {
      if (unit.height > 0) {
        domHeights.set(
          unit.blockIndex,
          Math.max(domHeights.get(unit.blockIndex) ?? 0, unit.height),
        );
      }
    }
    measured = measured.map((unit) => {
      const domHeight = domHeights.get(unit.blockIndex);
      if (typeof domHeight !== 'number') {
        return unit;
      }
      const block = document.blocks[unit.blockIndex];
      const type = block && typeof block === 'object' && block !== null && 'type' in block
        ? block.type
        : '';
      if (typeof type === 'string' && ATOMIC_BLOCK_TYPES.has(type)) {
        return { ...unit, height: domHeight, atomic: true };
      }
      if (unit.startsBlock && unit.lineIndex === 0 && domHeight > unit.height) {
        return { ...unit, height: domHeight };
      }
      return unit;
    });
  }
  const extraCss = documentUsesFormula(document) ? katexPrintCss() : '';
  const built = buildPrintHtmlFromMeasured(document, filledAssets, measured, extraCss);
  const htmlDirectory = await loadHtml(webContents, built.html, true);
  const widthIn = built.pageBox.pageWidth / 96;
  const heightIn = built.pageBox.pageHeight / 96;
  return {
    html: built.html,
    pageCount: built.pageCount,
    pageWidthIn: widthIn,
    pageHeightIn: heightIn,
    htmlDirectory,
  };
}

export async function printToPdfBytes(
  webContents: WebContents,
  document: DocumentMessage,
  assets: ExportAssets,
  options?: { theme?: 'light' | 'dark' },
): Promise<Uint8Array> {
  const priorTheme = nativeTheme.themeSource;
  const exportTheme = options?.theme === 'dark' ? 'dark' : 'light';
  nativeTheme.themeSource = exportTheme;
  const hostWindow = BrowserWindow.fromWebContents(webContents);
  hostWindow?.setBackgroundColor(exportTheme === 'dark' ? '#ff16191e' : '#ffffffff');
  let htmlDirectory: string | undefined;
  try {
    const rendered = await renderPrintHtml(webContents, document, assets);
    htmlDirectory = rendered.htmlDirectory;
    const buffer = await webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      pageSize: 'Letter',
    });
    return new Uint8Array(buffer);
  } finally {
    if (htmlDirectory) {
      await rm(htmlDirectory, { recursive: true, force: true }).catch(() => undefined);
    }
    nativeTheme.themeSource = priorTheme;
  }
}