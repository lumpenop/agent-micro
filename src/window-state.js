/**
 * Pad window position memory + state-push dedupe helpers.
 * Pure functions are exported for tests (scripts/test-window-state.js).
 */
const fs = require('fs');
const path = require('path');

const MIN_VISIBLE = 64;

/**
 * Return {x, y} when the saved position keeps at least MIN_VISIBLE px of the
 * window inside some display's workArea and its top edge inside that workArea
 * (so the pad can still be grabbed). Otherwise null → caller uses default.
 */
function restorePosition(saved, size, workAreas) {
  if (!saved || !Number.isFinite(saved.x) || !Number.isFinite(saved.y)) return null;
  const w = size.width;
  const h = size.height;
  for (const wa of workAreas || []) {
    if (!wa) continue;
    const ix = Math.min(saved.x + w, wa.x + wa.width) - Math.max(saved.x, wa.x);
    const iy = Math.min(saved.y + h, wa.y + wa.height) - Math.max(saved.y, wa.y);
    const topInside = saved.y >= wa.y && saved.y < wa.y + wa.height - MIN_VISIBLE;
    if (ix >= MIN_VISIBLE && iy >= MIN_VISIBLE && topInside) {
      return { x: Math.round(saved.x), y: Math.round(saved.y) };
    }
  }
  return null;
}

function statePath(userDataDir) {
  return path.join(userDataDir, 'window-state.json');
}

function loadPosition(userDataDir) {
  try {
    const raw = JSON.parse(fs.readFileSync(statePath(userDataDir), 'utf8'));
    if (Number.isFinite(raw?.x) && Number.isFinite(raw?.y)) return { x: raw.x, y: raw.y };
  } catch {}
  return null;
}

function savePosition(userDataDir, pos) {
  try {
    fs.writeFileSync(statePath(userDataDir), JSON.stringify({ x: Math.round(pos.x), y: Math.round(pos.y) }));
  } catch {}
}

/**
 * Debounced saver: schedule(pos) coalesces calls within delayMs;
 * flush() writes the pending value now.
 */
function createDebouncedSaver(write, delayMs = 250) {
  let timer = null;
  let pending = null;
  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (pending) {
      const value = pending;
      pending = null;
      write(value);
    }
  };
  return {
    schedule(value) {
      pending = value;
      if (timer) clearTimeout(timer);
      timer = setTimeout(flush, delayMs);
      timer.unref?.();
    },
    flush,
  };
}

/**
 * State push dedupe: a pure refresh (action == null) identical to the last
 * sent state is skipped. States carrying an action message are always sent so
 * repeated user feedback (e.g. pressing the same key twice) still shows.
 */
function createStateDeduper() {
  let last = null;
  return {
    shouldSend(state) {
      const json = JSON.stringify(state);
      if (state && state.action == null && json === last) return false;
      last = json;
      return true;
    },
    reset() {
      last = null;
    },
  };
}

module.exports = {
  MIN_VISIBLE,
  restorePosition,
  loadPosition,
  savePosition,
  createDebouncedSaver,
  createStateDeduper,
};
