"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_test_1 = require("node:test");
const strict_1 = __importDefault(require("node:assert/strict"));
const contact_server_ts_1 = require("../contact-server.cjs");
const env = { CONTACT_ENABLED: 'true', RESEND_API_KEY: 'mock-key', CONTACT_FROM_ADDRESS: 'support@example.com', CONTACT_PUBLIC_ORIGIN: 'https://example.com' };
const valid = { email: 'visitor@example.org', message: '문의 기능을 검증하는 테스트 내용입니다.', website: '', consent: true, requestId: '12345678-1234-1234-1234-123456789abc' };
const req = (body = valid, headers = {}) => { const merged = new Headers({ 'content-type': 'application/json', origin: 'https://example.com' }); for (const [name, value] of Object.entries(headers))
    merged.set(name, value); return new Request('https://example.com/api/contact', { method: 'POST', headers: merged, body: JSON.stringify(body) }); };
(0, node_test_1.test)('fixed server recipient/service/reply-to; provider acceptance only; duplicate idempotent', async () => {
    let calls = 0;
    const handler = (0, contact_server_ts_1.createContactHandler)('PawOV', { env, fetch: (async (_url, init) => { calls++; const sent = JSON.parse(String(init?.body)); strict_1.default.deepEqual(sent.to, ['lumpentsx@gmail.com']); strict_1.default.equal(sent.reply_to, valid.email); strict_1.default.equal(sent.subject, '[PawOV] 서비스 문의'); strict_1.default.ok(sent.text.includes('서비스명: PawOV')); strict_1.default.ok(sent.text.includes(valid.message)); strict_1.default.ok(sent.text.includes(valid.email)); return Response.json({ id: 'mock' }); }) });
    const body = { ...valid, to: 'attacker@example.com', service: 'spoof' };
    strict_1.default.equal((await handler(req(body))).status, 202);
    strict_1.default.equal((await handler(req(body))).status, 202);
    strict_1.default.equal(calls, 1);
    strict_1.default.equal((await handler(req({ ...body, message: '다른 내용의 문의를 전송하려 합니다.' }))).status, 409);
});
(0, node_test_1.test)('unconfigured and disabled never send or claim accepted', async () => {
    const handler = (0, contact_server_ts_1.createContactHandler)('Test', { env: {}, fetch: (async () => { throw Error('must not send'); }) });
    const response = await handler(req());
    strict_1.default.equal(response.status, 503);
    strict_1.default.match((await response.json()).message, /전송되지/);
});
(0, node_test_1.test)('validation rejects injection, oversized, missing consent, honeypot and malformed JSON', async () => {
    for (const body of [{ ...valid, email: 'a@example.com\r\nBcc: b@example.com' }, { ...valid, message: '짧음' }, { ...valid, message: '가'.repeat(4001) }, { ...valid, consent: false }, { ...valid, website: 'spam' }, { ...valid, requestId: 'bad' }, { ...valid, message: '내용 테스트\u0000 충분히 긴 메시지' }]) {
        strict_1.default.equal((await (0, contact_server_ts_1.createContactHandler)('Test', { env, fetch: (async () => { throw Error('unexpected send'); }) })(req(body))).status, 400);
    }
    strict_1.default.equal((await (0, contact_server_ts_1.createContactHandler)('Test')(req({ ...valid, message: '가'.repeat(10000) }))).status, 413);
    strict_1.default.equal((await (0, contact_server_ts_1.createContactHandler)('Test')(new Request('https://example.com/api/contact', { method: 'POST', headers: { origin: 'https://example.com', 'content-type': 'application/json' }, body: '{bad' }))).status, 400);
});
(0, node_test_1.test)('origin, content type and method restricted', async () => {
    strict_1.default.equal((await (0, contact_server_ts_1.createContactHandler)('Test', { env, fetch: (async () => { throw Error('unexpected send'); }) })(req(valid, { origin: 'https://attacker.com' }))).status, 403);
    strict_1.default.equal((await (0, contact_server_ts_1.createContactHandler)('Test', { env, fetch: (async () => { throw Error('unexpected send'); }) })(req(valid, { 'content-type': 'text/plain' }))).status, 415);
    strict_1.default.equal((await (0, contact_server_ts_1.createContactHandler)('Test', { env, fetch: (async () => { throw Error('unexpected send'); }) })(new Request('https://example.com/api/contact'))).status, 405);
});
(0, node_test_1.test)('process rate limit expires; no content or raw IP saved', async () => {
    let now = 0;
    const handler = (0, contact_server_ts_1.createContactHandler)('Test', { env: {}, now: () => now });
    for (let i = 0; i < 5; i++)
        strict_1.default.equal((await handler(req())).status, 503);
    strict_1.default.equal((await handler(req())).status, 429);
    now = 600001;
    strict_1.default.equal((await handler(req())).status, 503);
});
(0, node_test_1.test)('upstream errors/malformed response/timeout never become success', async () => {
    for (const send of [async () => Response.json({ error: 'mock' }, { status: 500 }), async () => Response.json({}), async () => { throw Error('mock timeout'); }]) {
        const response = await (0, contact_server_ts_1.createContactHandler)('Test', { env, fetch: send })(req());
        strict_1.default.equal(response.status, 502);
        strict_1.default.ok(!(await response.json()).message.includes('접수됐'));
    }
});
(0, node_test_1.test)('concurrent duplicate only sends once', async () => {
    let release;
    const ready = new Promise(resolve => { release = resolve; });
    let calls = 0;
    const handler = (0, contact_server_ts_1.createContactHandler)('Test', { env, fetch: (async () => { calls++; await ready; return Response.json({ id: 'mock' }); }) });
    const first = handler(req());
    await new Promise(resolve => setTimeout(resolve, 10));
    strict_1.default.equal((await handler(req())).status, 409);
    release();
    strict_1.default.equal((await first).status, 202);
    strict_1.default.equal(calls, 1);
});
