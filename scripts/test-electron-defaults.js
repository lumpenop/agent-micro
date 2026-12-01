// node --test scripts/test-electron-defaults.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles.css'), 'utf8');

function reducedMotionBlock() {
  const start = css.indexOf('@media (prefers-reduced-motion: reduce)');
  assert.ok(start >= 0, 'reduced-motion block exists');
  let depth = 0;
  for (let i = css.indexOf('{', start); i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    if (css[i] === '}' && --depth === 0) return css.slice(start, i + 1);
  }
  throw new Error('unterminated block');
}

test('reduced motion removes decorative transitions and the panel pop', () => {
  const block = reducedMotionBlock();
  assert.match(block, /transition-duration:\s*0\.01ms !important/);
  assert.match(block, /\.icon-picker-card\s*\{\s*animation:\s*none/);
});

test('reduced motion keeps the status loops that carry agent state', () => {
  const block = reducedMotionBlock();
  for (const name of ['link-pulse', 'ring-spin', 'pulse']) {
    assert.ok(!new RegExp(`animation[^;]*\\b${name}\\b`).test(block), `${name} untouched`);
    assert.ok(css.includes(`@keyframes ${name}`), `${name} still defined`);
  }
  assert.ok(!/animation:\s*none\s*!important/.test(block), 'no global animation kill');
});
