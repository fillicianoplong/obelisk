#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

const sheetLines = '<span></span>'.repeat(7);

function shellStart(title) {
  return `<!DOCTYPE html>
<html lang="en" data-theme="__THEME__">
<head>
<meta charset="utf-8"/>
<title>${title}</title>
<link rel="stylesheet" href="../../../src/renderer/styles/tokens.css"/>
<link rel="stylesheet" href="style.css"/>
</head>
<body style="margin:0">
<div class="mock-app">
<div class="mock-titlebar"><span class="mock-titlebar-icon"></span><span class="mock-titlebar-text">Essay draft — Obelisk</span></div>
<div class="mock-menubar" aria-hidden="true">File  Edit  View  Insert  Format  Tools  Help</div>
<div class="mock-tabstrip"><div class="mock-tab">Essay draft</div></div>
<main class="mock-canvas"><article class="mock-page" aria-hidden="true"><p>Climate policy memo</p><p>The regional grid still relies on legacy coal plants during peak demand.</p></article></main>
<footer class="mock-statusbar" aria-hidden="true"><span>Page 1 of 3</span><span>Words: 412</span><span>Saved</span></footer>
<div class="mock-scrim"></div>
<div class="mock-dialog-layer">`;
}

const shellEnd = `</div></div></body></html>`;

function header(title, leadHtml = '', subtitle = '') {
  const titleBlock = subtitle
    ? `<motion class="dir-header-titles"><h2 class="dir-title">${title}</h2><p class="dir-subtitle">${subtitle}</p></div>`
    : `${leadHtml}<h2 class="dir-title">${title}</h2>`;
  return `<motion class="dir-header">
  <div class="dir-header-main">${titleBlock}</div>
  <button type="button" class="dir-close" aria-label="Close">×</button>
</div>`.replaceAll('<motion', '<div').replaceAll('</motion>', '</div>');
}

function fontTriplet() {
  return `<div class="dir-triplet">
  <div class="dir-field-col"><label class="dir-col-label">Font</label><input class="dir-input spike-input" value="Liberation Serif" readonly/><ul class="dir-list" role="listbox" aria-label="Font family"><li class="ff-serif" aria-selected="true">Liberation Serif</li><li class="ff-sans">Liberation Sans</li><li>Carlito</li><li>Noto Sans</li></ul></div>
  <div class="dir-field-col"><label class="dir-col-label">Font style</label><input class="dir-input spike-input" value="Regular" readonly/><ul class="dir-list" role="listbox" aria-label="Font style"><li aria-selected="true">Regular</li><li>Italic</li><li>Bold</li><li>Bold Italic</li></ul></div>
  <div class="dir-field-col"><label class="dir-col-label">Size</label><input class="dir-input spike-input" value="12" readonly/><ul class="dir-list" role="listbox" aria-label="Font size"><li>10</li><li>11</li><li aria-selected="true">12</li><li>14</li><li>16</li></ul></div>
</div>`;
}

function fontInk(underlineHtml) {
  return `<div class="dir-ink-row">
  <div class="dir-picker"><span class="dir-col-label">Font color</span><button type="button" class="dir-picker-btn spike-input"><span class="dir-swatch dir-swatch--auto"></span> Automatic</button></div>
  <div class="dir-picker"><span class="dir-col-label">Underline style</span>${underlineHtml}</div>
  <div class="dir-picker"><span class="dir-col-label">Highlight</span><button type="button" class="dir-picker-btn spike-input"><span class="dir-swatch dir-swatch--auto"></span> None</button></div>
</div>`;
}

const underlineSeg = `<div class="dir-seg spike-seg" role="group"><button type="button" aria-pressed="true">None</button><button type="button" aria-pressed="false">Single</button></div>`;
const underlineBtn = `<button type="button" class="dir-picker-btn spike-input">None</button>`;
const underlineTabs = `<div class="dir-underline-tabs"><button type="button" class="dir-underline-tab" aria-pressed="true">None</button><button type="button" class="dir-underline-tab">Single</button></div>`;

function fontEffects(wrapClass, titleHtml) {
  return `${titleHtml}
<div class="${wrapClass}">
<label class="dir-check"><input type="checkbox"/> Strikethrough</label>
<label class="dir-check"><input type="checkbox"/> Superscript</label>
<label class="dir-check"><input type="checkbox"/> Subscript</label>
<label class="dir-check"><input type="checkbox"/> Code</label>
</div>`;
}

function fontPreview(previewClass) {
  return `<div class="${previewClass}"><p class="dir-preview-text">The quick brown fox jumps over the lazy dog.</p><p class="dir-preview-cap">TrueType font</p></div>`;
}

function fontFooter() {
  return `<div class="dir-footer">
  <button type="button" class="spike-btn spike-btn-ghost">Set As Default</button>
  <div class="spike-actions"><button type="button" class="spike-btn">Cancel</button><button type="button" class="spike-btn spike-btn-primary">OK</button></div>
</div>`;
}

const pageMargins = `<div class="dir-margins">
  <div class="dir-margin"><label>Top</label><div class="dir-margin-line"><input class="dir-input spike-input" value="1.00"/><span class="dir-unit">in</span></div></div>
  <div class="dir-margin"><label>Right</label><div class="dir-margin-line"><input class="dir-input spike-input" value="1.00"/><span class="dir-unit">in</span></div></div>
  <div class="dir-margin"><label>Bottom</label><div class="dir-margin-line"><input class="dir-input spike-input" value="1.00"/><span class="dir-unit">in</span></div></div>
  <div class="dir-margin"><label>Left</label><div class="dir-margin-line"><input class="dir-input spike-input" value="1.00"/><span class="dir-unit">in</span></div></div>
</div>
<p class="dir-hint">Each margin stays between 0.25 and 3 inches.</p>`;

const pageOrient = `<div class="dir-orient">
  <label class="dir-orient-card" aria-checked="true"><input type="radio" name="ori" checked hidden/><div class="dir-thumb"></div><span class="dir-orient-label">Portrait</span></label>
  <label class="dir-orient-card" aria-checked="false"><input type="radio" name="ori" hidden/><div class="dir-thumb dir-thumb--land"></div><span class="dir-orient-label">Landscape</span></label>
</div>`;

function pagePreview(wrap) {
  return `<${wrap} class="dir-preview-side"><div class="dir-sheet"><div class="dir-sheet-inner"></div><div class="dir-sheet-lines">${sheetLines}</div></div><p class="dir-sheet-cap">Portrait, Normal margins</p></${wrap}>`;
}

function pageFooter() {
  return `<div class="dir-footer dir-footer--end"><div class="spike-actions"><button type="button" class="spike-btn">Cancel</button><button type="button" class="spike-btn spike-btn-primary">OK</button></div></div>`;
}

const configs = {
  'accent-rail': {
    font: {
      title: 'Accent Rail — Font',
      html: () => `
<form class="dir-dialog dir-dialog--font" role="dialog">
${header('Font', '<div class="dir-header-mark" aria-hidden="true">Aa</div>')}
<section class="dir-section"><h3 class="dir-section-label">Typeface</h3>${fontTriplet()}</section>
<section class="dir-section"><h3 class="dir-section-label">Ink &amp; underline</h3>${fontInk(underlineSeg)}</section>
<section class="dir-section">${fontEffects('dir-effects', '<h3 class="dir-section-label">Effects</h3>')}</section>
<section class="dir-section"><h3 class="dir-section-label">Preview</h3>${fontPreview('dir-preview')}</section>
${fontFooter()}
</form>`,
    },
    page: {
      title: 'Accent Rail — Page setup',
      html: () => `
<form class="dir-dialog dir-dialog--page" role="dialog">
${header('Page setup', '<div class="dir-header-mark" aria-hidden="true">Pg</div>')}
<div class="dir-body-grid">
<div class="dir-fields-stack">
<p class="dir-paper"><span class="dir-paper-label">Paper</span> US Letter (8.5 × 11 in)</p>
<section><h3 class="dir-section-h">Orientation</h3>${pageOrient}</section>
<section><h3 class="dir-section-h">Margins</h3>
<div class="dir-presets" role="radiogroup"><button type="button" class="dir-preset" aria-pressed="true">Normal</button><button type="button" class="dir-preset">Narrow</button><button type="button" class="dir-preset">Wide</button><button type="button" class="dir-preset">Custom</button></div>
${pageMargins}</section>
</div>
${pagePreview('div')}
</div>
${pageFooter()}
</form>`,
    },
  },
  'soft-panels': {
    font: {
      title: 'Soft Panels — Font',
      html: () => `
<form class="dir-dialog dir-dialog--font" role="dialog">
${header('Font', '', 'Character formatting for the current selection')}
<section class="dir-panel"><h3 class="dir-panel-title">Typeface</h3>${fontTriplet()}</section>
<section class="dir-panel"><h3 class="dir-panel-title">Color &amp; underline</h3>${fontInk(underlineBtn)}</section>
<section class="dir-panel"><h3 class="dir-panel-title">Effects</h3>${fontEffects('dir-effects', '')}</section>
<section class="dir-panel"><h3 class="dir-panel-title">Preview</h3>${fontPreview('dir-preview-panel')}</section>
${fontFooter()}
</form>`,
    },
    page: {
      title: 'Soft Panels — Page setup',
      html: () => `
<form class="dir-dialog dir-dialog--page" role="dialog">
${header('Page setup', '', 'Letter paper, margins, and orientation')}
<div class="dir-body-grid">
<div class="dir-fields-stack">
<section class="dir-panel"><h3 class="dir-panel-title">Paper &amp; orientation</h3>
<p class="dir-paper"><span class="dir-paper-label">Paper</span> US Letter (8.5 × 11 in)</p>
${pageOrient}</section>
<section class="dir-panel"><h3 class="dir-panel-title">Margins</h3>
<div class="dir-presets"><button type="button" class="dir-preset" aria-pressed="true">Normal</button><button type="button" class="dir-preset">Narrow</button><button type="button" class="dir-preset">Wide</button><button type="button" class="dir-preset">Custom</button></div>
${pageMargins}</section>
</div>
${pagePreview('section')}
</div>
${pageFooter()}
</form>`,
    },
  },
  'gutter-ledger': {
    font: {
      title: 'Gutter Ledger — Font',
      html: () => `
<form class="dir-dialog dir-dialog--font" role="dialog">
${header('Font')}
<div class="dir-font-stack">
<section>${fontTriplet()}</section>
<hr class="dir-rule"/>
<section>${fontInk(underlineTabs)}</section>
<section>${fontEffects('dir-effects', '<h3 class="dir-section-h">Effects</h3>')}</section>
<section>${fontPreview('dir-preview-band')}</section>
</div>
${fontFooter()}
</form>`,
    },
    page: {
      title: 'Gutter Ledger — Page setup',
      html: () => `
<form class="dir-dialog dir-dialog--page" role="dialog">
${header('Page setup')}
<div class="dir-body-grid">
<div class="dir-fields-stack">
<p class="dir-paper"><span class="dir-paper-label">Paper</span> US Letter (8.5 × 11 in)</p>
<section><h3 class="dir-section-h">Orientation</h3>${pageOrient}</section>
<section><h3 class="dir-section-h">Margins</h3>
<div class="dir-presets-row"><button type="button" class="dir-preset" aria-pressed="true">Normal</button><button type="button" class="dir-preset">Narrow</button><button type="button" class="dir-preset">Wide</button><button type="button" class="dir-preset">Custom</button></div>
${pageMargins}</section>
</div>
${pagePreview('aside')}
</div>
${pageFooter()}
</form>`,
    },
  },
};

for (const [dir, spec] of Object.entries(configs)) {
  const dirPath = path.join(root, dir);
  fs.mkdirSync(path.join(dirPath, 'png'), { recursive: true });
  for (const kind of ['font', 'page']) {
    const body = spec[kind].html();
    fs.writeFileSync(path.join(dirPath, `${kind}.html`), shellStart(spec[kind].title) + body + shellEnd);
  }
}

console.log('Wrote mockups:', Object.keys(configs).join(', '));

if (process.argv.includes('--png')) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const dir of Object.keys(configs)) {
    for (const kind of ['font', 'page']) {
      for (const theme of ['light', 'dark']) {
        const base = path.join(root, dir, `${kind}.html`);
        const html = fs.readFileSync(base, 'utf8').replace('__THEME__', theme);
        const tmp = path.join(root, dir, `.tmp-${kind}-${theme}.html`);
        fs.writeFileSync(tmp, html);
        await page.goto(pathToFileURL(tmp).href, { waitUntil: 'networkidle' });
        const name = kind === 'font' ? 'font-dialog' : 'page-setup';
        await page.screenshot({
          path: path.join(root, dir, 'png', `${name}-${theme}.png`),
          clip: { x: 0, y: 0, width: 1280, height: 800 },
        });
        fs.unlinkSync(tmp);
      }
    }
  }
  await browser.close();
  console.log('Screenshots saved.');
}