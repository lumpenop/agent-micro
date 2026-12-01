const assert = require('node:assert/strict');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { request: httpRequest } = require('node:http');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { before, after, test } = require('node:test');
const { createContactPreviewServer } = require('../contact-preview.cjs');
const createContact = require('../contact-node.cjs');

const root = mkdtempSync(join(tmpdir(), 'contact-landing-preview-'));
writeFileSync(join(root, 'index.html'), '<main>contact preview</main>');
writeFileSync(join(root, 'styles.css'), 'main { color: green }');
writeFileSync(join(root, 'contact-server.cjs'), 'private server code');
let api = createContact('Agent Micro', { env: {}, fetch: async () => { throw Error('must not send'); } });
const server = createContactPreviewServer({ staticDir: root, contact: (req, res) => api(req, res) });
let origin;
before(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise(resolve => server.close(resolve));
  rmSync(root, { recursive: true, force: true });
});
const valid = { email: 'visitor@example.org', message: '문의 기능을 검증하는 테스트 내용입니다.', website: '', consent: true, requestId: '12345678-1234-1234-1234-123456789abc' };
const post = (body = JSON.stringify(valid), headers = {}) => fetch(origin + '/api/contact', { method: 'POST', body, headers: { Origin: origin, 'Content-Type': 'application/json', ...headers } });

test('local static preview exposes only public files', async () => {
  const home = await fetch(origin);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /contact preview/);
  assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await fetch(origin + '/styles.css')).status, 200);
  assert.equal((await fetch(origin, { method: 'HEAD' })).status, 200);
  assert.equal((await fetch(origin + '/contact-server.cjs')).status, 404);
  assert.equal((await fetch(origin + '/%2e%2e/contact-server.cjs')).status, 404);
});

test('unconfigured API cannot report success', async () => {
  const response = await post();
  assert.equal(response.status, 503);
  assert.match((await response.json()).message, /전송되지/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('same-origin, Host, media type, malformed and oversized requests fail', async () => {
  assert.equal((await post(undefined, { Origin: 'https://attacker.example' })).status, 403);
  assert.equal((await post(undefined, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await post('{invalid')).status, 400);
  assert.equal((await post('x'.repeat(17_000))).status, 413);
  const status = await new Promise((resolve, reject) => {
    const req = httpRequest({ hostname: '127.0.0.1', port: server.address().port, method: 'POST', path: '/api/contact', headers: { Host: 'attacker.example', Origin: origin, 'Content-Type': 'application/json' } }, res => {
      res.resume(); res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject); req.end(JSON.stringify(valid));
  });
  assert.equal(status, 421);
});

test('same-origin HTTP route preserves fixed recipient and failed provider result', async () => {
  let calls = 0;
  api = createContact('Agent Micro', { env: { CONTACT_ENABLED: 'true', RESEND_API_KEY: 'mock', CONTACT_FROM_ADDRESS: 'support@example.com', CONTACT_PUBLIC_ORIGIN: origin }, fetch: async (_url, init) => {
    calls++;
    const sent = JSON.parse(init.body);
    assert.equal(sent.subject, '[Agent Micro] 서비스 문의');
    assert.deepEqual(sent.to, ['lumpentsx@gmail.com']);
    return Response.json({ id: 'mock' });
  } });
  assert.equal((await post()).status, 202);
  assert.equal((await post()).status, 202);
  assert.equal(calls, 1);
  api = createContact('Agent Micro', { env: { CONTACT_ENABLED: 'true', RESEND_API_KEY: 'mock', CONTACT_FROM_ADDRESS: 'support@example.com', CONTACT_PUBLIC_ORIGIN: origin }, fetch: async () => Response.json({}, { status: 500 }) });
  const failed = await post();
  assert.equal(failed.status, 502);
  assert.doesNotMatch((await failed.json()).message, /접수됐/);
});
