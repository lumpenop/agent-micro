const { createReadStream, existsSync, realpathSync, statSync } = require('node:fs');
const { createServer } = require('node:http');
const { extname, isAbsolute, join, relative, resolve } = require('node:path');
const contact = require('./api/contact.js');

const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon' };
const defaultStaticDir = join(__dirname, 'dist');
const publicFile = path => path.startsWith('/assets/') || ['/', '/index.html', '/styles.css', '/quality.css', '/product.css', '/script.js', '/contact-ui.css', '/contact-ui.js', '/config.js', '/robots.txt', '/sitemap.xml'].includes(path);

function reject(res, status, message) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify({ message }));
}

function findFile(root, pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return null; }
  if (decoded.includes('\0') || decoded.includes('\\') || decoded.split('/').includes('..')) return null;
  const base = resolve(root);
  const requested = join(base, decoded === '/' ? 'index.html' : decoded.slice(1));
  const candidates = extname(requested) ? [requested] : [requested + '.html', join(requested, 'index.html'), requested];
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    const actual = realpathSync(candidate);
    const inside = relative(realpathSync(base), actual);
    if (inside.startsWith('..') || isAbsolute(inside) || !statSync(actual).isFile()) continue;
    return actual;
  }
  return null;
}

function createContactPreviewServer(options = {}) {
  const staticDir = options.staticDir || defaultStaticDir;
  const api = options.contact || contact;
  const server = createServer(async (req, res) => {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('x-frame-options', 'DENY');
    res.setHeader('referrer-policy', 'strict-origin-when-cross-origin');
    const address = server.address();
    const port = address && typeof address !== 'string' ? address.port : 0;
    const origin = `http://127.0.0.1:${port}`;
    if (req.headers.host !== `127.0.0.1:${port}`) return reject(res, 421, '로컬 미리보기 주소를 확인해 주세요.');
    let url;
    try { url = new URL(req.url || '/', origin); } catch { return reject(res, 400, '요청 주소가 올바르지 않습니다.'); }
    if (url.origin !== origin) return reject(res, 400, '요청 주소가 올바르지 않습니다.');
    if (url.pathname === '/api/contact') {
      // This preview trusts only the loopback socket, never a browser-supplied proxy header.
      req.headers['x-forwarded-for'] = req.socket.remoteAddress || 'unknown';
      return api(req, res);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return reject(res, 405, 'GET 또는 HEAD 요청만 지원합니다.');
    if (!publicFile(url.pathname)) return reject(res, 404, '페이지를 찾을 수 없습니다.');
    if (!existsSync(staticDir)) return reject(res, 503, '웹 내보내기 파일이 없습니다.');
    const file = findFile(staticDir, url.pathname);
    if (!file) return reject(res, 404, '페이지를 찾을 수 없습니다.');
    res.writeHead(200, { 'content-type': mime[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).pipe(res);
  });
  return server;
}

module.exports = { createContactPreviewServer };
if (require.main === module) {
  const port = Number(process.env.CONTACT_PREVIEW_PORT || 4173);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid CONTACT_PREVIEW_PORT');
  createContactPreviewServer().listen(port, '127.0.0.1', () => {
    process.stdout.write(`Local web preview: http://127.0.0.1:${port}\n`);
  });
}
