const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const create = require('../contact-node.cjs');
const env = { CONTACT_ENABLED: 'true', RESEND_API_KEY: 'mock-key', CONTACT_FROM_ADDRESS: 'support@example.com', CONTACT_PUBLIC_ORIGIN: 'https://example.com' };
const valid = { email: 'visitor@example.org', message: '문의 기능의 Vercel 본문 처리를 검증합니다.', website: '', consent: true, requestId: '12345678-1234-1234-1234-123456789abc' };
function request(body, parsed = false) {
  const req = Readable.from(parsed ? [] : [Buffer.from(JSON.stringify(body))]);
  req.method = 'POST'; req.headers = { origin: env.CONTACT_PUBLIC_ORIGIN, 'content-type': 'application/json' };
  if (parsed) req.body = body;
  return req;
}
async function run(req, options = { env: { CONTACT_PUBLIC_ORIGIN: env.CONTACT_PUBLIC_ORIGIN } }) {
  let status, body;
  const res = { headersSent: false, writeHead(code) { status = code; this.headersSent = true; }, end(value) { body = value; } };
  await create('AdapterTest', options)(req, res);
  return { status, body: JSON.parse(body) };
}
test('plain Node stream and Vercel parsed object use same fixed envelope', async () => {
  for (const parsed of [false, true]) {
    let calls = 0;
    const options = { env, fetch: async (_url, init) => {
      calls++; const envelope = JSON.parse(init.body);
      assert.deepEqual(envelope.to, ['lumpentsx@gmail.com']);
      assert.equal(envelope.reply_to, valid.email);
      assert.equal(envelope.subject, '[AdapterTest] 서비스 문의');
      return Response.json({ id: 'mock' });
    } };
    assert.equal((await run(request({ ...valid, service: 'spoof', to: 'attacker@example.com' }, parsed), options)).status, 202);
    assert.equal(calls, 1);
  }
});
test('lazy Vercel getter is used before consumed stream; invalid getter returns 400', async () => {
  const lazy = request(undefined, true);
  Object.defineProperty(lazy, 'body', { get() { return valid; } });
  assert.equal((await run(lazy)).status, 503);
  const malformed = request(undefined, true);
  Object.defineProperty(malformed, 'body', { get() { throw new SyntaxError('mock'); } });
  assert.equal((await run(malformed)).status, 400);
});
test('parsed string and Buffer supported; oversized parsed/stream/header rejected', async () => {
  for (const body of [JSON.stringify(valid), Buffer.from(JSON.stringify(valid))]) assert.equal((await run(request(body, true))).status, 503);
  for (const parsed of [false, true]) assert.equal((await run(request({ ...valid, message: '가'.repeat(10000) }, parsed))).status, 413);
  const oversized = request(valid, true); oversized.headers['content-length'] = '16385';
  Object.defineProperty(oversized, 'body', { get() { throw new Error('must not read'); } });
  assert.equal((await run(oversized)).status, 413);
});
test('parsed object retains strict MIME, method and email validation', async () => {
  const wrongMime = request(valid, true); wrongMime.headers['content-type'] = 'text/plain';
  assert.equal((await run(wrongMime)).status, 415);
  const get = request(valid, true); get.method = 'GET'; assert.equal((await run(get)).status, 405);
  assert.equal((await run(request({ ...valid, email: 'a@example.com\r\nBcc:x@example.com' }, true))).status, 400);
});
