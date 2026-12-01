"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createContactHandler = createContactHandler;
const node_crypto_1 = require("node:crypto");
const RECIPIENT = 'lumpentsx@gmail.com';
const EMAIL = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
const json = (status, message) => new Response(JSON.stringify({ message }), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
/** Node runtime only. No customer contents or raw email addresses are logged/stored. */
function createContactHandler(service, options = {}) {
    if (!service || service.length > 100 || /[\r\n\x00-\x1f]/.test(service))
        throw new Error('Invalid service name');
    const buckets = new Map();
    const requests = new Map();
    const clock = options.now ?? Date.now;
    const send = options.fetch ?? fetch;
    return async function contact(request) {
        if (request.method !== 'POST')
            return json(405, 'POST 요청만 지원합니다.');
        const env = options.env ?? process.env;
        const now = clock();
        for (const [key, value] of buckets)
            if (value.expires <= now)
                buckets.delete(key);
        for (const [key, value] of requests)
            if (value.expires <= now)
                requests.delete(key);
        const origin = request.headers.get('origin');
        const site = env.CONTACT_PUBLIC_ORIGIN || new URL(request.url).origin;
        if (!origin || origin !== site)
            return json(403, '해당 서비스의 문의 화면에서 전송해 주세요.');
        if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
            return json(415, 'JSON 요청이 필요합니다.');
        if (Number(request.headers.get('content-length') || 0) > 16384)
            return json(413, '문의가 너무 깁니다.');
        // Forwarded identity is used only for throttling, never for authorisation.
        const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim().slice(0, 128) || 'unknown';
        const identity = (0, node_crypto_1.createHash)('sha256').update(ip).digest('hex');
        const bucket = buckets.get(identity) ?? { count: 0, expires: now + 600000 };
        if (bucket.count >= 5 || buckets.size >= 10000 && !buckets.has(identity))
            return json(429, '문의가 너무 잦습니다. 10분 뒤 다시 시도해 주세요.');
        bucket.count++;
        buckets.set(identity, bucket);
        let data;
        try {
            const reader = request.body?.getReader();
            if (!reader)
                return json(400, '문의 내용을 입력해 주세요.');
            let size = 0;
            const parts = [];
            for (;;) {
                const { done, value } = await reader.read();
                if (done)
                    break;
                size += value.byteLength;
                if (size > 16384) {
                    await reader.cancel();
                    return json(413, '문의가 너무 깁니다.');
                }
                parts.push(value);
            }
            const bytes = new Uint8Array(size);
            let offset = 0;
            for (const part of parts) {
                bytes.set(part, offset);
                offset += part.byteLength;
            }
            data = JSON.parse(new TextDecoder().decode(bytes));
        }
        catch {
            return json(400, '문의 형식이 올바르지 않습니다.');
        }
        if (!data || typeof data !== 'object' || Array.isArray(data))
            return json(400, '문의 형식이 올바르지 않습니다.');
        const body = data;
        if (typeof body.website !== 'string' || body.website !== '')
            return json(400, '문의 요청을 확인할 수 없습니다.');
        if (body.consent !== true)
            return json(400, '문의 전송 및 이메일 이용에 동의해 주세요.');
        if (typeof body.email !== 'string' || body.email.length > 254 || !EMAIL.test(body.email.trim()) || /[\r\n\x00-\x20\x7f]/.test(body.email))
            return json(400, '답변받을 이메일 주소를 확인해 주세요.');
        if (typeof body.message !== 'string' || body.message.trim().length < 10 || body.message.length > 4000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(body.message))
            return json(400, '문의 내용은 10~4,000자로 입력해 주세요.');
        if (typeof body.requestId !== 'string' || !/^[a-f0-9-]{36}$/i.test(body.requestId))
            return json(400, '전송 식별자가 올바르지 않습니다.');
        if (env.CONTACT_ENABLED !== 'true' || !env.RESEND_API_KEY || !env.CONTACT_FROM_ADDRESS || !EMAIL.test(env.CONTACT_FROM_ADDRESS) || !env.CONTACT_PUBLIC_ORIGIN)
            return json(503, '문의 발송 연결을 준비 중입니다. 전송되지 않았습니다. 잠시 후 다시 이용해 주세요.');
        const email = body.email.trim();
        const message = body.message.trim();
        const key = (0, node_crypto_1.createHash)('sha256').update(service + body.requestId).digest('hex');
        const digest = (0, node_crypto_1.createHash)('sha256').update(email + '\n' + message).digest('hex');
        const prior = requests.get(key);
        if (prior && prior.digest !== digest)
            return json(409, '전송 식별자가 다른 문의에 사용되었습니다. 화면을 다시 열어 주세요.');
        if (prior?.state === 'accepted')
            return json(202, '문의가 메일 발송 서비스에 접수됐습니다. 입력한 이메일로 답변드립니다.');
        if (prior || requests.size >= 10000)
            return json(409, '전송 처리 중입니다. 잠시 뒤 확인해 주세요.');
        requests.set(key, { digest, state: 'pending', expires: now + 86400000 });
        try {
            const response = await send('https://api.resend.com/emails', {
                method: 'POST', signal: AbortSignal.timeout(12000),
                headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `contact-${key}` },
                body: JSON.stringify({ from: env.CONTACT_FROM_ADDRESS, to: [RECIPIENT], reply_to: email,
                    subject: `[${service}] 서비스 문의`, text: `서비스명: ${service}\n회신 이메일: ${email}\n\n문의내용:\n${message}` }),
            });
            const result = await response.json();
            if (!response.ok || typeof result.id !== 'string' || !result.id) {
                requests.delete(key);
                return json(502, '메일 발송 서비스가 문의를 접수하지 못했습니다. 잠시 후 다시 시도해 주세요.');
            }
            requests.set(key, { digest, state: 'accepted', expires: now + 86400000 });
            return json(202, '문의가 메일 발송 서비스에 접수됐습니다. 입력한 이메일로 답변드립니다.');
        }
        catch {
            requests.delete(key);
            return json(502, '발송 결과를 확인하지 못했습니다. 같은 내용으로 재시도할 수 있습니다.');
        }
    };
}
