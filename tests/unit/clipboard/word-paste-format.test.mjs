import assert from 'node:assert/strict';
import test from 'node:test';
import { parseHTML } from 'linkedom';
import { loadRenderer } from '../editor/load-renderer.mjs';

const clipboardUrl = new URL('../../../src/renderer/clipboard/index.ts', import.meta.url);
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function parseHtml(html) {
  const source = /<html[\s>]/i.test(html)
    ? html
    : `<!doctype html><html><body>${html}</body></html>`;
  return parseHTML(source).document;
}

function ids() {
  let next = 1;
  return () => {
    const id = `00000000-0000-4000-8000-${String(next).padStart(12, '0')}`;
    next += 1;
    return id;
  };
}

test('Word paste keeps headings, pictures, and indented code', async () => {
  const { sanitizePaste } = await loadRenderer(clipboardUrl);
  const html = [
    '<p class="MsoHeading1" style="mso-style-name:Heading 1;mso-outline-level:1">Chapter</p>',
    `<p><img alt="Canvas" src="data:image/png;base64,${PNG}"></p>`,
    `<p><img alt="Formula" src="data:image/png;base64,${PNG}"></p>`,
    '<p class="obelisk-code language-javascript" style="white-space:pre-wrap;font-family:Consolas,monospace">  const value = 1;</p>',
  ].join('');
  const result = await sanitizePaste({ html, text: 'Chapter', plain: false }, { ids: ids(), parseHtml });
  const heading = result.blocks.find((block) => block.type === 'heading');
  assert.equal(heading?.level, 1);
  assert.equal(heading?.content?.[0]?.text, 'Chapter');
  const images = result.blocks.filter((block) => block.type === 'image');
  assert.deepEqual(images.map((block) => block.alt), ['Canvas', 'Formula']);
  assert.ok(images.every((block) => typeof block.sha256 === 'string' && block.sha256.length === 64));
  const code = result.blocks.find((block) => block.type === 'code');
  assert.equal(code?.language, 'javascript');
  assert.equal(code?.text, '  const value = 1;');
});

test('copied code HTML pastes back as a code block', async () => {
  const { blocksRichHtml, sanitizePaste } = await loadRenderer(clipboardUrl);
  const html = blocksRichHtml([{
    type: 'code',
    id: '00000000-0000-4000-8000-000000000031',
    language: 'javascript',
    text: '  const value = 1;\n',
  }]);
  assert.match(html, /<span style="color: #8F1FB0; font-family: Consolas/);
  assert.match(html, /<td[^>]*background-color: #F4F6F9/);
  const result = await sanitizePaste({ html, text: 'const value = 1;', plain: false }, { ids: ids(), parseHtml });
  const code = result.blocks.find((block) => block.type === 'code');
  assert.equal(code?.language, 'javascript');
  assert.match(code?.text ?? '', /const value = 1;/);
  assert.equal(result.blocks.some((block) => block.type === 'table'), false);
});
