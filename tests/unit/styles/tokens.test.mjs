import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function findMatchingBrace(css, openIndex) {
  let depth = 0;
  for (let index = openIndex; index < css.length; index += 1) {
    const char = css[index];
    if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }
  throw new Error('A CSS block is missing its closing brace.');
}

function takeMedia(css, header) {
  const start = css.indexOf(header);
  assert.notEqual(start, -1, `missing ${header}`);
  const open = css.indexOf('{', start);
  const close = findMatchingBrace(css, open);
  return {
    inner: css.slice(open + 1, close),
    rest: `${css.slice(0, start)}${css.slice(close + 1)}`,
  };
}

function topLevelRules(css) {
  const rules = [];
  let cursor = 0;
  while (cursor < css.length) {
    const open = css.indexOf('{', cursor);
    if (open === -1) {
      break;
    }
    const close = findMatchingBrace(css, open);
    const prelude = css.slice(cursor, open).replace(/\s+/g, ' ').trim();
    rules.push({ prelude, body: css.slice(open + 1, close) });
    cursor = close + 1;
  }
  return rules;
}

function customProperties(block) {
  const found = new Map();
  let depth = 0;
  let current = '';
  const parts = [];
  for (const char of block) {
    if (char === '(') {
      depth += 1;
    } else if (char === ')') {
      depth = Math.max(0, depth - 1);
    }
    if (char === ';' && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  if (current.trim().length > 0) {
    parts.push(current);
  }
  for (const part of parts) {
    const match = part.match(/^\s*(--[A-Za-z0-9-]+)\s*:\s*([\s\S]+?)\s*$/);
    if (!match) {
      continue;
    }
    const name = match[1];
    const value = match[2].replace(/\s+/g, ' ').trim();
    assert.equal(found.has(name), false, `${name} is declared twice in one block`);
    found.set(name, value);
  }
  return found;
}

function ruleBody(rules, prelude) {
  const match = rules.find((rule) => rule.prelude === prelude);
  assert.ok(match, `missing rule ${prelude}`);
  return match.body;
}

function sameNames(left, right, label) {
  assert.deepEqual([...left.keys()].sort(), [...right.keys()].sort(), `${label} token names`);
}

function sameProperties(left, right, label) {
  sameNames(left, right, label);
  for (const name of left.keys()) {
    assert.equal(left.get(name), right.get(name), `${label} ${name}`);
  }
}

const SHELL_STYLE_FILES = [
  'src/renderer/shell/shell.css',
  'src/renderer/shell/find/find-bar.css',
  'src/renderer/shell/page-setup/page-setup.css',
  'src/renderer/shell/font/font-dialog.css',
  'src/renderer/editor/header/header.css',
  'src/renderer/styles.css',
  'src/renderer/styles/dialog.css',
  'src/renderer/styles/focus.css',
  'src/renderer/styles/scrollbar.css',
  'src/renderer/editor/editor.css',
  'src/renderer/editor/layout/page.css',
];

// A single-pixel hairline (border or outline offset) is not a themeable size.
const RAW_VALUE = /#[0-9a-fA-F]{3,8}\b|(?<![\d.])(?!1px\b)\d+(?:\.\d+)?(?:px|ms)\b|rgba?\(|hsla?\(/;

test('every theme token is defined for light and both dark blocks, and the dark blocks match', async () => {
  const source = stripComments(await readFile(path.join(root, 'src/renderer/styles/tokens.css'), 'utf8'));

  const darkMedia = takeMedia(source, '@media (prefers-color-scheme: dark)');
  const reducedMotion = takeMedia(darkMedia.rest, '@media (prefers-reduced-motion: reduce)');
  const contrast = takeMedia(reducedMotion.rest, '@media (forced-colors: active)');
  const rules = topLevelRules(contrast.rest);

  const shared = customProperties(ruleBody(rules, ':root'));
  const light = customProperties(ruleBody(rules, ':root, :root[data-theme="light"]'));
  const darkAttribute = customProperties(ruleBody(rules, ':root[data-theme="dark"]'));
  const darkSystemRules = topLevelRules(darkMedia.inner);
  assert.equal(darkSystemRules.length, 1);
  assert.equal(darkSystemRules[0].prelude, ':root:not([data-theme="light"])');
  const darkSystem = customProperties(darkSystemRules[0].body);
  const contrastTokens = customProperties(topLevelRules(contrast.inner)[0].body);
  const motionTokens = customProperties(topLevelRules(reducedMotion.inner)[0].body);

  assert.ok(light.size > 0, 'the light theme has no tokens');
  sameNames(light, darkSystem, 'light and system dark');
  sameProperties(darkSystem, darkAttribute, 'system dark and data-theme dark');
  sameNames(light, contrastTokens, 'light and contrast');

  assert.equal(light.get('--color-surface-chrome'), '#E6EAF0');
  assert.equal(darkSystem.get('--color-surface-chrome'), '#242424');
  assert.equal(light.get('--color-surface-canvas'), '#D9DBE0');
  assert.equal(light.get('--color-surface-tabstrip'), '#E6EAF0');
  assert.equal(light.get('--color-surface-tab-active'), '#D9DBE0');
  assert.equal(light.get('--color-tab-active-accent'), 'transparent');
  assert.equal(light.get('--color-border-control'), '#737D8D');
  assert.equal(light.get('--color-scrollbar-thumb'), '#7C7C7C');
  assert.equal(light.get('--color-scrollbar-thumb-hover'), '#767676');
  assert.equal(darkSystem.get('--color-surface-canvas'), '#101010');
  assert.equal(darkSystem.get('--color-surface-tabstrip'), '#1A1A1A');
  assert.equal(darkSystem.get('--color-surface-tab-active'), '#101010');
  assert.equal(darkSystem.get('--color-tab-active-accent'), 'transparent');
  assert.equal(light.get('--color-surface-page'), '#FFFFFF');
  assert.equal(light.get('--color-surface-pageless'), '#F5F6F8');
  assert.equal(darkSystem.get('--color-surface-page'), '#2B2B2B');
  assert.equal(darkSystem.get('--color-surface-pageless'), '#2B2B2B');
  assert.equal(
    light.get('--shadow-page'),
    '0 2px 4px rgba(31, 38, 48, 0.12), 0 8px 20px rgba(31, 38, 48, 0.14)',
  );
  assert.equal(light.get('--color-text-primary'), '#1F2630');
  assert.equal(darkSystem.get('--color-text-primary'), '#DADADA');
  assert.equal(light.get('--color-text-status'), '#3A4350');
  assert.equal(darkSystem.get('--color-text-status'), '#B0B0B0');
  assert.equal(light.get('--color-accent'), '#3B4654');
  assert.equal(darkSystem.get('--color-accent'), '#C8C8C8');
  assert.equal(light.get('--color-focus-outer'), '#1F2630');
  assert.equal(darkSystem.get('--color-focus-outer'), '#FFFFFF');
  assert.equal(contrastTokens.get('--color-text-primary'), 'CanvasText');
  assert.equal(contrastTokens.get('--color-accent'), 'Highlight');
  assert.equal(contrastTokens.get('--shadow-page'), 'none');

  assert.equal(shared.get('--size-menubar'), '32px');
  assert.equal(shared.get('--size-tabstrip'), '40px');
  assert.equal(shared.get('--size-statusbar'), '28px');
  assert.equal(shared.get('--size-find-field'), '28px');
  assert.equal(shared.get('--size-find-field-width'), '240px');
  assert.equal(shared.get('--size-find-icon'), '26px');
  assert.equal(shared.get('--size-find-padding'), '6px');
  assert.equal(shared.get('--z-index-find'), '3');
  assert.equal(shared.get('--size-control'), '32px');
  assert.equal(shared.get('--font-size-body'), '14px');
  assert.equal(shared.get('--font-size-body-small'), '13px');
  assert.equal(shared.get('--font-size-caption'), '12px');
  assert.equal(shared.get('--radius-control'), '4px');
  assert.equal(shared.get('--radius-tab'), '6px');
  assert.equal(shared.get('--radius-overlay'), '8px');
  assert.equal(shared.get('--duration-fast'), '83ms');
  assert.equal(shared.get('--duration-normal'), '167ms');
  assert.equal(shared.get('--duration-slow'), '250ms');
  assert.equal(shared.get('--scroll-behavior'), 'auto');

  for (const name of ['--font-ui', '--font-ui-display']) {
    const families = shared.get(name).split(',').map((family) => family.trim().replace(/^"|"$/g, ''));
    assert.equal(families[1], 'Segoe UI', `${name} falls back to Segoe UI`);
  }
  assert.match(shared.get('--font-ui'), /Segoe UI Variable Text/);

  assert.equal(motionTokens.get('--duration-fast'), '0ms');
  assert.equal(motionTokens.get('--duration-normal'), '0ms');
  assert.equal(motionTokens.get('--duration-slow'), '0ms');

  for (const name of light.keys()) {
    assert.equal(shared.has(name), false, `${name} is both shared and themed`);
  }

  const frame = await readFile(path.join(root, 'src/main/shell-theme.ts'), 'utf8');
  assert.match(frame, new RegExp(`titleBar: '${light.get('--color-surface-chrome')}'`));
  assert.match(frame, new RegExp(`titleBar: '${darkSystem.get('--color-surface-chrome')}'`));
  assert.match(frame, /backgroundColor: theme\.titleBar/);
});

function declarations(block) {
  const found = new Map();
  for (const part of block.split(';')) {
    const match = part.match(/^\s*([A-Za-z-]+)\s*:\s*([\s\S]+?)\s*$/);
    if (!match) {
      continue;
    }
    assert.equal(found.has(match[1]), false, `${match[1]} is declared twice`);
    found.set(match[1], match[2].replace(/\s+/g, ' ').trim());
  }
  return found;
}

test('the active tab is canvas and semibold, with a border only under forced colors', async () => {
  const css = stripComments(await readFile(path.join(root, 'src/renderer/shell/shell.css'), 'utf8'));
  const contrast = takeMedia(css, '@media (forced-colors: active)');
  const rules = topLevelRules(contrast.rest);
  const active = declarations(ruleBody(rules, ".tab[aria-selected='true']"));
  assert.equal(active.get('background'), 'var(--color-surface-tab-active)');
  const pageless = declarations(ruleBody(
    rules,
    ".shell:has(.page-region[data-page-view='pageless']) .tab[aria-selected='true']",
  ));
  assert.equal(pageless.get('background'), 'var(--color-surface-pageless)');
  assert.equal(active.get('color'), 'var(--color-text-heading)');
  assert.equal(active.get('font-weight'), 'var(--font-weight-semibold)');
  assert.equal(active.has('border-top-color'), false);
  assert.equal([...active.keys()].some((name) => name.includes('accent') || name.startsWith('border')), false);
  const tab = declarations(ruleBody(rules, '.tab'));
  assert.equal(tab.get('border-radius'), 'var(--radius-tab) var(--radius-tab) 0 0');
  assert.equal(tab.get('border'), '0');
  assert.equal(tab.get('clip-path'), 'inset(0)');
  const strip = declarations(ruleBody(rules, '.tab-strip'));
  assert.equal(strip.has('box-shadow'), false);
  const contrastActive = declarations(ruleBody(topLevelRules(contrast.inner), ".tab[aria-selected='true']"));
  assert.equal(contrastActive.get('border-color'), 'var(--color-accent)');
  assert.equal(contrastActive.get('border-style'), 'solid');
  assert.equal(contrastActive.get('border-width'), 'var(--size-focus-ring) 0 0');
});

test('Pageless surfaces and the active tab share the pageless token', async () => {
  const shellCss = stripComments(await readFile(path.join(root, 'src/renderer/shell/shell.css'), 'utf8'));
  const pageCss = stripComments(await readFile(path.join(root, 'src/renderer/editor/layout/page.css'), 'utf8'));
  const contrastOpen = shellCss.indexOf('@media (forced-colors: active)');
  const shell = shellCss.slice(0, contrastOpen);
  assert.match(shell, /\.page-region\[data-page-view='pageless'\]\s*\{[^}]*background:\s*var\(--color-surface-pageless\)/);
  assert.match(
    shell,
    /\.shell:has\(\.page-region\[data-page-view='pageless'\]\) \.tab\[aria-selected='true'\]\s*\{[^}]*background:\s*var\(--color-surface-pageless\)/,
  );
  assert.match(pageCss, /\.page-canvas\[data-page-view='pageless'\]\s*\{[^}]*background:\s*var\(--color-surface-pageless\)/);
});

test('the tab close hover uses the overlay token', async () => {
  const css = stripComments(await readFile(path.join(root, 'src/renderer/shell/shell.css'), 'utf8'));
  const tokens = stripComments(await readFile(path.join(root, 'src/renderer/styles/tokens.css'), 'utf8'));
  const contrastOpen = css.indexOf('@media (forced-colors: active)');
  const rest = css.slice(0, contrastOpen);
  assert.match(rest, /\.tab-close:hover\s*\{[^}]*background:\s*var\(--color-tab-close-hover\)/);
  assert.match(rest, /\.tab-close:active\s*\{[^}]*background:\s*var\(--color-tab-close-pressed\)/);

  const darkMedia = takeMedia(tokens, '@media (prefers-color-scheme: dark)');
  const reducedMotion = takeMedia(darkMedia.rest, '@media (prefers-reduced-motion: reduce)');
  const contrast = takeMedia(reducedMotion.rest, '@media (forced-colors: active)');
  const rules = topLevelRules(contrast.rest);
  const light = customProperties(ruleBody(rules, ':root, :root[data-theme="light"]'));
  const dark = customProperties(ruleBody(rules, ':root[data-theme="dark"]'));
  const contrastTokens = customProperties(topLevelRules(contrast.inner)[0].body);
  assert.equal(light.get('--color-tab-close-hover'), 'rgba(70, 80, 96, 0.18)');
  assert.equal(light.get('--color-tab-close-pressed'), 'rgba(70, 80, 96, 0.32)');
  assert.equal(dark.get('--color-tab-close-hover'), 'rgba(218, 218, 218, 0.18)');
  assert.equal(dark.get('--color-tab-close-pressed'), 'rgba(218, 218, 218, 0.28)');
  assert.equal(contrastTokens.get('--color-tab-close-hover'), 'ButtonFace');
  assert.equal(contrastTokens.get('--color-tab-close-pressed'), 'ButtonFace');

  const forced = css.slice(css.indexOf('{', contrastOpen) + 1, findMatchingBrace(css, css.indexOf('{', contrastOpen)));
  assert.match(forced, /\.tab-close:hover,\s*\.tab-close:active\s*\{[^}]*background:\s*ButtonFace/);
  assert.match(forced, /\.tab-close:hover,\s*\.tab-close:active\s*\{[^}]*color:\s*ButtonText/);
  assert.match(forced, /\.tab-close:hover,\s*\.tab-close:active\s*\{[^}]*solid Highlight/);
});

test('shell styles take every color, size, radius, shadow, and duration from tokens', async () => {
  for (const relative of SHELL_STYLE_FILES) {
    const css = await readFile(path.join(root, relative), 'utf8');
    assert.equal(RAW_VALUE.test(css), false, `${relative} has a raw color, size, or duration`);
  }
});
