import assert from 'node:assert/strict';
import test from 'node:test';

const scrollUrl = new URL('../../../src/renderer/shell/font/font-dialog-scroll.ts', import.meta.url);
const {
  scrollTopToCenterItem,
  selectedListRowInViewport,
} = await import(scrollUrl.href);

test('scrollTopToCenterItem centers a row in the list viewport', () => {
  const listHeight = 100;
  const itemHeight = 20;
  const itemTop = 200;
  const scrollHeight = 400;
  assert.equal(scrollTopToCenterItem(itemTop, itemHeight, listHeight, scrollHeight), 160);
});

test('scrollTopToCenterItem clamps to scroll bounds', () => {
  assert.equal(scrollTopToCenterItem(5, 10, 100, 500), 0);
  assert.equal(scrollTopToCenterItem(450, 10, 100, 500), 400);
});

test('selectedListRowInViewport uses the list clip rect', () => {
  const row = { getBoundingClientRect: () => ({ top: 50, bottom: 70 }) };
  const list = {
    querySelector() {
      return { closest: () => row };
    },
    getBoundingClientRect: () => ({ top: 40, bottom: 140 }),
  };
  assert.equal(selectedListRowInViewport(list), true);

  row.getBoundingClientRect = () => ({ top: 30, bottom: 50 });
  assert.equal(selectedListRowInViewport(list), false);

  row.getBoundingClientRect = () => ({ top: 130, bottom: 150 });
  assert.equal(selectedListRowInViewport(list), false);
});