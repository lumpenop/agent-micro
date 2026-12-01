const { createContactHandler } = require('./contact-server.cjs');

module.exports = function createNodeContact(service, options = {}) {
  const contact = createContactHandler(service, options);
  return async function (req, res) {
    const reject = (status, message) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ message }));
    };
    try {
      if (Number(req.headers['content-length'] || 0) > 16384) return reject(413, '문의가 너무 깁니다.');
      let bytes;
      // Vercel /api supplies a lazy parsed req.body; plain Node supplies a stream.
      // Read the helper before iterating the stream so consumed JSON is not lost.
      let parsed;
      try { parsed = req.body; } catch { return reject(400, '문의 형식이 올바르지 않습니다.'); }
      if (parsed !== undefined) {
        if (Buffer.isBuffer(parsed)) bytes = parsed;
        else if (typeof parsed === 'string') bytes = Buffer.from(parsed);
        else bytes = Buffer.from(JSON.stringify(parsed));
        if (bytes.length > 16384) return reject(413, '문의가 너무 깁니다.');
      } else {
        let size = 0;
        const chunks = [];
        for await (const chunk of req) {
          const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          size += part.length;
          if (size > 16384) return reject(413, '문의가 너무 깁니다.');
          chunks.push(part);
        }
        bytes = Buffer.concat(chunks);
      }
      const headers = new Headers();
      for (const name of ['origin', 'content-type', 'content-length', 'x-forwarded-for']) {
        if (typeof req.headers[name] === 'string') headers.set(name, req.headers[name]);
      }
      const requestHost = typeof req.headers.host === 'string' && /^[a-zA-Z0-9.:-]+$/.test(req.headers.host)
        ? req.headers.host : 'localhost';
      const request = new Request(`http://${requestHost}/api/contact`, {
        method: req.method, headers,
        ...(req.method === 'GET' || req.method === 'HEAD' ? {} : { body: bytes }),
      });
      const response = await contact(request);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(await response.text());
    } catch {
      if (!res.headersSent) return reject(500, '문의 전송을 처리하지 못했습니다. 전송되지 않았습니다.');
      res.end();
    }
  };
};
