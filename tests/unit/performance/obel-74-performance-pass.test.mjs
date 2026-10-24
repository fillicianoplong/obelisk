import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { decodeObk } from '../../../dist/main/codec/decode.js';
import { encodeObk } from '../../../dist/main/codec/encode/index.js';
import { exportDocument } from '../../../dist/main/export/index.js';
import { NFR_BUDGET_MS } from '../../../dist/shared/performance/budgets.js';
import {
  clearPerformanceDefects,
  performanceDefects,
  recordPerformanceDefect,
} from '../../../dist/shared/performance/defect-log.js';
import { fiftyPageDocument } from '../../../dist/shared/performance/fixtures.js';

const CI_SANITY_MS = {
  'NFR-03': 15_000,
  'NFR-04': 60_000,
};

test('OBL-74: performance budgets match the SRS (NFR-01 to NFR-04)', () => {
  assert.deepEqual(NFR_BUDGET_MS, {
    'NFR-01': 3_000,
    'NFR-02': 50,
    'NFR-03': 1_000,
    'NFR-04': 10_000,
  });
});

test('OBL-74: missed targets are logged as defects with a trace', () => {
  clearPerformanceDefects();
  recordPerformanceDefect('NFR-02', 80, 'typing sample');
  assert.equal(performanceDefects().length, 1);
  assert.equal(performanceDefects()[0].trace, 'typing sample');
  recordPerformanceDefect('NFR-02', 20, 'fast path');
  assert.equal(performanceDefects().length, 1);
  clearPerformanceDefects();
  assert.equal(performanceDefects().length, 0);
});

test('OBL-74: encode and decode a fifty-page document (NFR-03)', async (t) => {
  clearPerformanceDefects();
  const document = fiftyPageDocument();
  assert.ok(document.blocks.length > 1_000);
  const manifest = { format: 'obelisk', formatVersion: 1, writer: 'obelisk', images: [] };
  const encodeStart = performance.now();
  const encoded = await encodeObk(document, manifest);
  const encodeMs = performance.now() - encodeStart;
  assert.equal(encoded.ok, true);
  recordPerformanceDefect('NFR-03', encodeMs, 'encode fifty-page document');
  t.diagnostic(`encode ${encodeMs.toFixed(1)} ms`);

  const directory = await mkdtemp(path.join(tmpdir(), 'obelisk-perf-'));
  try {
    const file = path.join(directory, 'fifty-pages.obk');
    await writeFile(file, encoded.bytes);
    const decodeStart = performance.now();
    const decoded = await decodeObk(file);
    const decodeMs = performance.now() - decodeStart;
    assert.equal(decoded.ok, true);
    recordPerformanceDefect('NFR-03', decodeMs, 'decode fifty-page document');
    t.diagnostic(`decode ${decodeMs.toFixed(1)} ms`);
    assert.ok(encodeMs < CI_SANITY_MS['NFR-03'], `encode took ${encodeMs} ms`);
    assert.ok(decodeMs < CI_SANITY_MS['NFR-03'], `decode took ${decodeMs} ms`);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('OBL-74: export a fifty-page document to Word and Markdown (NFR-04)', async (t) => {
  clearPerformanceDefects();
  const document = fiftyPageDocument();
  const assets = { mathml: [], formulaPngs: [], firstFramePngs: [], images: [] };
  const directory = await mkdtemp(path.join(tmpdir(), 'obelisk-export-perf-'));
  try {
    for (const format of ['markdown', 'docx']) {
      const target = path.join(directory, `out.${format === 'docx' ? 'docx' : 'md'}`);
      const start = performance.now();
      const result = await exportDocument(format, document, assets, { filePath: target });
      const elapsed = performance.now() - start;
      assert.ok(result.bytes.byteLength > 0);
      recordPerformanceDefect('NFR-04', elapsed, `export ${format} fifty-page document`);
      t.diagnostic(`${format} ${elapsed.toFixed(1)} ms`);
      assert.ok(elapsed < CI_SANITY_MS['NFR-04'], `${format} export took ${elapsed} ms`);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});