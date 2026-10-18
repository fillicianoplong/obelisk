import assert from 'node:assert/strict';
import test from 'node:test';
import { cssLinks, hasElectron, measureInHiddenWindow } from './electron-layout.mjs';

const css = cssLinks(['src/renderer/styles/tokens.css', 'src/renderer/editor/editor.css', 'src/renderer/blocks/image/image.css']);

test('an indented image block stays inside the content area', { skip: !hasElectron }, async () => {
  const html = `<!doctype html><html><head><meta charset="utf-8">${css}</head><body><div class="page-sheet" id="s" style="width:6.5in">`
    + [0, 0.5, 1, 3].map((n) => `<div class="image-block" id="i${n}" style="width:100%;max-width:100%;display:flex;padding-inline-start:${n}in"><div class="image-block-frame" style="width:min(3in,100%)">x</div></div>`).join('')
    + '</div></body></html>';
  const out = await measureInHiddenWindow(html, `() => {
    const s = document.getElementById('s').getBoundingClientRect();
    const r = {};
    for (const el of document.querySelectorAll('.image-block')) {
      const b = el.getBoundingClientRect();
      r[el.id] = { left: b.left - s.left, right: s.right - b.right };
    }
    return r; }`);
  for (const [id, box] of Object.entries(out)) {
    assert.ok(box.right >= -0.5, `${id} overflows the page by ${-box.right}px`);
    assert.ok(box.left >= -0.5, id);
  }
});
