#!/usr/bin/env node
/** Captures Light and Dark screenshots of a keyboard-focused block handle grip. */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = process.env.CURSOR_ARTIFACTS ?? '/opt/cursor/artifacts';

async function readStyles() {
  const tokens = await readFile(path.join(root, 'src/renderer/styles/tokens.css'), 'utf8');
  const focus = await readFile(path.join(root, 'src/renderer/styles/focus.css'), 'utf8');
  const layout = await readFile(path.join(root, 'src/renderer/editor/block-handle-layout.css'), 'utf8');
  const editor = await readFile(path.join(root, 'src/renderer/editor/editor.css'), 'utf8');
  return `${tokens}\n${focus}\n${layout}\n${editor}`;
}

function fixtureHtml(styles, theme) {
  const themeAttr = theme === 'dark' ? ' data-theme="dark"' : '';
  return `<!DOCTYPE html>
<html lang="en"${themeAttr}>
<head>
<meta charset="utf-8" />
<style>${styles}</style>
<style>
  body { margin: 0; background: var(--color-surface-pageless); font-family: var(--font-ui); }
  .demo { position: relative; width: 360px; height: 120px; margin: 48px; }
  .demo-block {
    margin-left: 72px;
    padding: 12px 16px;
    border-radius: 6px;
    background: var(--color-surface-raised);
    border: 1px solid var(--color-border-subtle);
    color: var(--color-text-primary);
  }
  .block-handle-layer { position: absolute; inset: 0; pointer-events: auto; }
  .block-handle-layer .block-handle {
    position: absolute;
    top: 28px;
    left: 8px;
    width: var(--size-block-gutter);
    height: 48px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
</style>
</head>
<body>
<div class="demo">
  <div class="block-handle-layer" data-region="block-handle-layer">
    <div class="block-handle" data-input="keyboard" data-hover-active="true" data-block-index="0" data-block-kind="paragraph">
      <button type="button" class="block-gutter-button block-gutter-add" aria-label="Add block below" id="add"></button>
      <button type="button" class="block-gutter-button block-gutter-grip" aria-label="Block menu, Ctrl+Shift+. to reach" id="grip"></button>
    </div>
  </div>
  <div class="demo-block">Sample paragraph block</div>
</div>
<script>
  document.getElementById('grip').focus();
</script>
</body>
</html>`;
}

async function capture(theme) {
  const styles = await readStyles();
  const html = fixtureHtml(styles, theme);
  const tmp = path.join(outDir, `_block-handle-${theme}.html`);
  await writeFile(tmp, html);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 520, height: 220 } });
  await page.goto(`file://${tmp}`);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  const shotPath = path.join(outDir, `block-handle-keyboard-focus-${theme}.png`);
  await page.screenshot({ path: shotPath, fullPage: true });
  await browser.close();
  return shotPath;
}

await mkdir(outDir, { recursive: true });
const light = await capture('light');
const dark = await capture('dark');
console.log(JSON.stringify({ light, dark }));