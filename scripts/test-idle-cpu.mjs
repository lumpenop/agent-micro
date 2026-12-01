// 유휴 CPU 줄이기 동작 시험: 필요할 때만 그리는 3D 스케줄러, 앞 앱 변경 알림, 폴링 간격 정책
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { createRenderScheduler } from '../src/render-scheduler.mjs';

const require = createRequire(import.meta.url);
const { startFrontAppWatch, padContextPollMs } = require('../src/front-app-watch.js');

function fakeLoop() {
  const rafs = new Map();
  const timers = new Map();
  let id = 0;
  return {
    deps: {
      raf: (cb) => (rafs.set(++id, cb), id),
      caf: (i) => rafs.delete(i),
      setTimer: (cb) => (timers.set(++id, cb), id),
      clearTimer: (i) => timers.delete(i),
    },
    rafCount: () => rafs.size,
    timerCount: () => timers.size,
    flushFrame(now = 0) {
      const cbs = [...rafs.values()];
      rafs.clear();
      cbs.forEach((cb) => cb(now));
    },
    flushTimers() {
      const cbs = [...timers.values()];
      timers.clear();
      cbs.forEach((cb) => cb());
    },
  };
}

test('scheduler: still scene draws once then stops (no rAF left)', () => {
  const loop = fakeLoop();
  let draws = 0;
  const s = createRenderScheduler(() => { draws++; }, loop.deps);
  s.invalidate();
  s.invalidate(); // coalesced
  assert.equal(loop.rafCount(), 1);
  loop.flushFrame();
  assert.equal(draws, 1);
  assert.equal(loop.rafCount(), 0);
  assert.equal(s.pending(), false);
});

test('scheduler: keeps animating while moving, stops when it settles', () => {
  const loop = fakeLoop();
  let left = 3;
  const s = createRenderScheduler(() => (left-- > 0 ? 'animate' : undefined), loop.deps);
  s.invalidate();
  for (let i = 0; i < 10; i++) loop.flushFrame();
  assert.equal(s.frames(), 4);
  assert.equal(s.pending(), false);
});

test('scheduler: slow animation uses a timer, not back-to-back frames', () => {
  const loop = fakeLoop();
  const s = createRenderScheduler(() => 'slow', loop.deps);
  s.invalidate();
  loop.flushFrame();
  assert.equal(loop.rafCount(), 0);
  assert.equal(loop.timerCount(), 1);
  loop.flushTimers();
  assert.equal(loop.rafCount(), 1);
  // an invalidate during the slow wait draws right away and drops the timer
  loop.flushFrame();
  assert.equal(loop.timerCount(), 1);
  s.invalidate();
  assert.equal(loop.timerCount(), 0);
  assert.equal(loop.rafCount(), 1);
});

test('scheduler: dispose cancels everything', () => {
  const loop = fakeLoop();
  const s = createRenderScheduler(() => 'animate', loop.deps);
  s.invalidate();
  s.dispose();
  assert.equal(loop.rafCount(), 0);
  s.invalidate();
  assert.equal(loop.rafCount(), 0);
});

test('padContextPollMs: no polling while idle with the watcher alive', () => {
  assert.equal(padContextPollMs({ visible: true, watcherAlive: true, cliFrontmost: false, capslockMode: false }), null);
  assert.equal(padContextPollMs({ visible: false, watcherAlive: false, cliFrontmost: true, capslockMode: true }), null);
});

test('padContextPollMs: slow poll only while our CLI is in front, faster for Caps Lock layer', () => {
  assert.equal(padContextPollMs({ visible: true, watcherAlive: true, cliFrontmost: true, capslockMode: false }), 1000);
  assert.equal(padContextPollMs({ visible: true, watcherAlive: true, cliFrontmost: true, capslockMode: true }), 300);
});

test('padContextPollMs: falls back to 1s (not 200ms) without the watcher', () => {
  assert.equal(padContextPollMs({ visible: true, watcherAlive: false, cliFrontmost: false, capslockMode: false }), 1000);
});

function fakeSpawn() {
  const calls = [];
  const spawn = (cmd, args) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.killed = false;
    child.kill = () => { child.killed = true; child.emit('exit', null); };
    calls.push({ cmd, args, child });
    return child;
  };
  return { spawn, calls };
}

test('front watch: one long-lived osascript, emits only on real app changes', () => {
  const { spawn, calls } = fakeSpawn();
  const seen = [];
  const w = startFrontAppWatch({ onChange: (n) => seen.push(n), spawn, platform: 'darwin' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, 'osascript');
  assert.ok(calls[0].args.join(' ').includes('NSWorkspaceDidActivateApplicationNotification'));
  const out = calls[0].child.stdout;
  out.emit('data', 'Ghost');
  out.emit('data', 'ty\nGhostty\nGoogle Chrome\n');
  assert.deepEqual(seen, ['Ghostty', 'Google Chrome']);
  assert.equal(w.current(), 'Google Chrome');
  assert.equal(calls.length, 1, 'no extra processes per change');
});

test('front watch: reports helper death (so caller falls back), not on stop()', () => {
  const a = fakeSpawn();
  let exits = 0;
  const w1 = startFrontAppWatch({ onChange() {}, onExit: () => exits++, spawn: a.spawn, platform: 'darwin' });
  a.calls[0].child.emit('exit', 1);
  assert.equal(exits, 1);
  assert.equal(w1.alive(), false);

  const b = fakeSpawn();
  const w2 = startFrontAppWatch({ onChange() {}, onExit: () => exits++, spawn: b.spawn, platform: 'darwin' });
  w2.stop();
  assert.equal(b.calls[0].child.killed, true);
  assert.equal(exits, 1);
});

test('front watch: not started off macOS', () => {
  const { spawn, calls } = fakeSpawn();
  assert.equal(startFrontAppWatch({ onChange() {}, spawn, platform: 'win32' }), null);
  assert.equal(calls.length, 0);
});

test('main.js: no fixed 200ms pad-context loop remains', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.ok(!/syncPadHotkeyContext\(\);\s*\},\s*200\)/.test(src));
  assert.ok(src.includes('startFrontAppWatch('));
});
