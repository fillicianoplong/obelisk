import assert from 'node:assert/strict';
import test from 'node:test';
import { sanitizeDiagramSource } from '../../../dist/shared/diagram/sanitize-source.js';

test('sanitizeDiagramSource drops init directives, click lines, and href values', () => {
  const source = [
    '%%{init: {"securityLevel":"loose"}}%%',
    'flowchart TD',
    '  A[One]',
    '  click A "https://example.invalid" "open"',
    '  B["text href: \\"x\\""]',
  ].join('\n');
  const sanitized = sanitizeDiagramSource(source);
  assert.equal(/init/i.test(sanitized.split('\n')[0] ?? ''), false);
  assert.equal(sanitized.includes('click A'), false);
  assert.equal(/href\s*:/i.test(sanitized), false);
  assert.equal(sanitized.includes('A[One]'), true);
});

test('AC-27 hostile H-24 source removes executable diagram directives', () => {
  const hostile = [
    'flowchart LR',
    '  A["<img src=x onerror=alert(1)>"]',
    '  click A "javascript:alert(1)"',
    '%%{init: {"securityLevel":"loose"}}%%',
  ].join('\n');
  const sanitized = sanitizeDiagramSource(hostile);
  assert.equal(sanitized.includes('click A'), false);
  assert.equal(sanitized.includes('%%{init'), false);
  assert.match(sanitized, /A\[/);
});