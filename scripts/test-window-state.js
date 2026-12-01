const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ws = require('../src/window-state');

const size = { width: 768, height: 596 };
const main = { x: 0, y: 25, width: 1440, height: 875 };
const right = { x: 1440, y: 0, width: 1920, height: 1080 };

test('restorePosition keeps a fully visible position', () => {
  assert.deepEqual(ws.restorePosition({ x: 600, y: 200 }, size, [main]), { x: 600, y: 200 });
});

test('restorePosition accepts a position on a second display', () => {
  assert.deepEqual(ws.restorePosition({ x: 2000, y: 300 }, size, [main, right]), { x: 2000, y: 300 });
});

test('restorePosition rejects a display that is no longer connected', () => {
  assert.equal(ws.restorePosition({ x: 2000, y: 300 }, size, [main]), null);
});

test('restorePosition needs at least 64px visible', () => {
  assert.equal(ws.restorePosition({ x: 1440 - 63, y: 200 }, size, [main]), null);
  assert.deepEqual(ws.restorePosition({ x: 1440 - 64, y: 200 }, size, [main]), { x: 1376, y: 200 });
});

test('restorePosition rejects a top edge above the workArea (menu bar)', () => {
  assert.equal(ws.restorePosition({ x: 100, y: 10 }, size, [main]), null);
});

test('restorePosition rejects garbage', () => {
  assert.equal(ws.restorePosition(null, size, [main]), null);
  assert.equal(ws.restorePosition({ x: 'a', y: 1 }, size, [main]), null);
});

test('load/save round-trip and missing file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'am-ws-'));
  try {
    assert.equal(ws.loadPosition(dir), null);
    ws.savePosition(dir, { x: 12.4, y: 80.6 });
    assert.deepEqual(ws.loadPosition(dir), { x: 12, y: 81 });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('debounced saver coalesces and flushes', async () => {
  const writes = [];
  const saver = ws.createDebouncedSaver((v) => writes.push(v), 20);
  saver.schedule({ x: 1 });
  saver.schedule({ x: 2 });
  saver.schedule({ x: 3 });
  assert.equal(writes.length, 0);
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(writes, [{ x: 3 }]);
  saver.schedule({ x: 4 });
  saver.flush();
  assert.deepEqual(writes, [{ x: 3 }, { x: 4 }]);
  saver.flush();
  assert.equal(writes.length, 2);
});

test('state deduper skips identical refreshes but not action messages', () => {
  const d = ws.createStateDeduper();
  const s = { connected: true, agents: [{ status: 'idle' }], action: null };
  assert.equal(d.shouldSend(s), true);
  assert.equal(d.shouldSend({ ...s }), false);
  assert.equal(d.shouldSend({ ...s, agents: [{ status: 'thinking' }] }), true);
  const a = { ...s, action: 'Approved' };
  assert.equal(d.shouldSend(a), true);
  assert.equal(d.shouldSend({ ...a }), true);
  d.reset();
  assert.equal(d.shouldSend(s), true);
});
