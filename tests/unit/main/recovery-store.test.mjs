import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { decodeObk } from '../../../dist/main/codec/decode.js';
import { createRecoveryService } from '../../../dist/main/recoveryStore/service.js';
import { minimalDocument, paragraph, textRun } from '../../../scripts/make-hostile-fixtures/documents.mjs';

test('recovery put, list, restore, drop, and H-32 damaged copy', async () => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-recovery-'));
  try {
    const recovery = createRecoveryService({
      userData: () => userDataDir,
      writer: 'recovery-test',
      readObk: (filePath) => decodeObk(filePath),
      privateAppData: [userDataDir],
    });
    const document = minimalDocument([paragraph(3, [textRun('Storm notes')])]);
    const put = await recovery.put({
      recoveryId: null,
      document: {
        view: document.view,
        page: document.page,
        header: document.header,
        footer: document.footer,
        blocks: document.blocks,
      },
      firstLine: 'Storm notes',
      images: [],
    });
    assert.equal(put.status, 'ok');
    const id = put.recoveryId;
    const dir = path.join(userDataDir, 'recovery');
    assert.deepEqual(new Set(await readdir(dir)), new Set([`${id}.json`, `${id}.obk`]));

    const listed = await recovery.list();
    assert.equal(listed.status, 'ok');
    assert.equal(listed.entries.length, 1);
    assert.equal(listed.entries[0].id, id);

    const restored = await recovery.restore({ recoveryId: id });
    assert.equal(restored.status, 'ok');
    assert.equal(restored.handle, id);
    assert.equal(restored.images.length, 0);

    const updated = await recovery.put({
      recoveryId: id,
      document: {
        view: document.view,
        page: document.page,
        header: document.header,
        footer: document.footer,
        blocks: minimalDocument([paragraph(3, [textRun('Storm notes revised')])]).blocks,
      },
      firstLine: 'Storm notes revised',
      images: [],
    });
    assert.equal(updated.status, 'ok');
    const meta = JSON.parse(await readFile(path.join(dir, `${id}.json`), 'utf8'));
    assert.equal(meta.firstLine, 'Storm notes revised');

    assert.equal((await recovery.drop({ recoveryId: id })).status, 'ok');
    assert.equal((await readdir(dir)).length, 0);

    const badId = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    await writeFile(path.join(dir, `${badId}.json`), `${JSON.stringify({
      firstLine: 'Broken',
      time: new Date(1).toISOString(),
    })}\n`);
    await writeFile(path.join(dir, `${badId}.obk`), 'not an obk archive');
    const bad = await recovery.restore({ recoveryId: badId });
    assert.equal(bad.status, 'refused');
    assert.equal(bad.reason, 'unreadable');
    assert.equal((await recovery.drop({ recoveryId: badId })).status, 'ok');
  } finally {
    await rm(userDataDir, { recursive: true, force: true });
  }
});

test('H-30: recovery restore refuses ids that leave the recovery folder', async () => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-recovery-h30-'));
  try {
    const recovery = createRecoveryService({
      userData: () => userDataDir,
      writer: 'recovery-test',
      readObk: () => Promise.reject(new Error('must not read')),
      privateAppData: [userDataDir],
    });
    const outside = await recovery.restore({ recoveryId: '..\\other.obk' });
    assert.equal(outside.status, 'refused');
    assert.equal(outside.reason, 'notFound');
    assert.equal((await recovery.drop({ recoveryId: '..\\other.obk' })).status, 'notFound');
  } finally {
    await rm(userDataDir, { recursive: true, force: true });
  }
});