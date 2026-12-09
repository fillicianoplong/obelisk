import { rm } from 'node:fs/promises';
import { BrowserWindow, nativeTheme } from 'electron';
import type { WebContents } from 'electron';
import type { DocumentMessage, ExportAssets } from '../../shared/ipc/types.js';
import { buildPrintHtmlDocument } from '../../shared/print/html-document.js';
import {
  buildPrintChromeTemplates,
  printMarginOptions,
} from '../../shared/print/chrome-templates.js';
import { enrichExportAssets } from '../export/enrich-assets.js';
import { documentUsesFormula } from '../../shared/print/formula-detect.js';
import { katexPrintCss } from './katex-css.js';

const PRINT_READY_TIMEOUT_MS = 30_000;

export async function waitForPrintPaint(webContents: WebContents): Promise<void> {
  await webContents.executeJavaScript(`(async () => {
    if (document.fonts?.ready) {
      await document.fonts.ready;
    }
    const images = [...document.images];
    await Promise.all(images.map((img) => (
      img.complete
        ? Promise.resolve()
        : (typeof img.decode === 'function' ? img.decode().catch(() => undefined) : new Promise((resolve) => {
          img.addEventListener('load', () => resolve(undefined), { once: true });
          img.addEventListener('error', () => resolve(undefined), { once: true });
        }))
    )));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  })()`, true);
}

export interface PrintToPdfOptions {
  pageWidthIn: number;
  pageHeightIn: number;
}

export interface RenderedPrintHtml extends PrintToPdfOptions {
  html: string;
  pageCount: number;
  pageBox: import('../../shared/print/pagination.js').PageBox;
  htmlDirectory?: string;
  chromeTemplates: ReturnType<typeof buildPrintChromeTemplates>;
}

function printDocumentDataUrl(html: string): string {
  const encoded = Buffer.from(html, 'utf8').toString('base64');
  return `data:text/html;charset=utf-8;base64,${encoded}`;
}

async function loadHtml(
  webContents: WebContents,
  html: string,
  _retainDirectory = false,
): Promise<string | undefined> {
  const url = printDocumentDataUrl(html);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('print-timeout')), PRINT_READY_TIMEOUT_MS);
    const finish = () => {
      void waitForPrintPaint(webContents).then(
        () => {
          clearTimeout(timer);
          resolve();
        },
        (error: unknown) => {
          clearTimeout(timer);
          reject(error);
        },
      );
    };
    webContents.once('did-finish-load', finish);
    void webContents.loadURL(url).catch((error: unknown) => {
      clearTimeout(timer);
      reject(error);
    });
  });
  return undefined;
}

export function pdfPrintOptions(rendered: RenderedPrintHtml): Parameters<WebContents['printToPDF']>[0] {
  return {
    printBackground: true,
    preferCSSPageSize: true,
    displayHeaderFooter: true,
    headerTemplate: rendered.chromeTemplates.headerTemplate,
    footerTemplate: rendered.chromeTemplates.footerTemplate,
    margins: printMarginOptions(rendered.pageBox),
    pageSize: 'Letter',
  };
}

export async function renderPrintHtml(
  webContents: WebContents,
  document: DocumentMessage,
  assets: ExportAssets,
): Promise<RenderedPrintHtml> {
  const filledAssets = enrichExportAssets(document, assets);
  const formulaCss = documentUsesFormula(document) ? katexPrintCss() : '';
  const built = buildPrintHtmlDocument(document, filledAssets, formulaCss);
  const chromeTemplates = buildPrintChromeTemplates(document, built.pageBox);
  const htmlDirectory = await loadHtml(webContents, built.html, true);
  const widthIn = built.pageBox.pageWidth / 96;
  const heightIn = built.pageBox.pageHeight / 96;
  return {
    html: built.html,
    pageCount: built.pageCount,
    pageBox: built.pageBox,
    pageWidthIn: widthIn,
    pageHeightIn: heightIn,
    htmlDirectory,
    chromeTemplates,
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
    const buffer = await webContents.printToPDF(pdfPrintOptions(rendered));
    return new Uint8Array(buffer);
  } finally {
    if (htmlDirectory) {
      await rm(htmlDirectory, { recursive: true, force: true }).catch(() => undefined);
    }
    nativeTheme.themeSource = priorTheme;
  }
}