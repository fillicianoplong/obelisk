import { writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BrowserWindow, nativeTheme } from 'electron';
import type { WebContents } from 'electron';
import type { DocumentMessage, ExportAssets } from '../../shared/ipc/types.js';
import {
  buildPrintHtmlFromMeasured,
  buildPrintMeasureHtml,
} from '../../shared/print/html-document.js';
import { simulateMeasuredUnits } from '../../shared/print/layout-measured.js';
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

function mergeMeasuredUnits(dom: MeasuredPrintUnit[], fallback: MeasuredPrintUnit[]): MeasuredPrintUnit[] {
  if (dom.length === 0) {
    return fallback;
  }
  return dom.map((unit) => ({
    ...unit,
    atomic: Boolean(unit.atomic),
    startsBlock: Boolean(unit.startsBlock),
  }));
}

export async function renderPrintHtml(
  webContents: WebContents,
  document: DocumentMessage,
  assets: ExportAssets,
): Promise<PrintToPdfOptions & { html: string; pageCount: number; htmlDirectory?: string }> {
  const filledAssets = enrichExportAssets(document, assets);
  const formulaCss = documentUsesFormula(document) ? katexPrintCss() : '';
  const measureHtml = buildPrintMeasureHtml(document, filledAssets, formulaCss);
  await loadHtml(webContents, measureHtml);
  const domMeasured = await measureUnits(webContents);
  const measured = mergeMeasuredUnits(domMeasured, simulateMeasuredUnits(document));
  const built = buildPrintHtmlFromMeasured(document, filledAssets, measured, formulaCss);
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
  _options?: { theme?: 'light' | 'dark' },
): Promise<Uint8Array> {
  const priorTheme = nativeTheme.themeSource;
  nativeTheme.themeSource = 'light';
  const hostWindow = BrowserWindow.fromWebContents(webContents);
  hostWindow?.setBackgroundColor('#ffffffff');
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