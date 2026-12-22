import http from 'node:http';
import { validateTargetUrl } from './ssrf.mjs';

const PORT = Number(process.env.RELAY_PORT || process.env.PORT || 8787);
const HOST = process.env.RELAY_HOST || '127.0.0.1';
const ALLOW_PRIVATE = process.env.ALLOW_PRIVATE_TARGETS === 'true';
const MAX_BODY_BYTES = 1024 * 1024; // 1 MB
const UPSTREAM_TIMEOUT_MS = Number(process.env.RELAY_TIMEOUT_MS || 90000);
const ALLOWED_ORIGINS = (process.env.RELAY_ALLOWED_ORIGINS || '*')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const ALLOWED_FORWARD_HEADERS = new Set([
  'authorization',
  'content-type',
  'accept',
  'x-api-key',
  'anthropic-version',
  'anthropic-dangerous-direct-browser-access',
  'api-key',
  'x-goog-api-key',
  'http-referer',
  'x-title',
]);

function setCorsHeaders(req, res) {
  const origin = req.headers.origin;
  if (ALLOWED_ORIGINS.includes('*')) {
    res.setHeader('Access-Control-Allow-Origin', origin || '*');
  } else if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Max-Age', '600');
}

function sendJson(res, status, obj) {
  const payload = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(payload);
}

function readJsonBody(req, limitBytes) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(Object.assign(new Error('Request body too large.'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(Object.assign(new Error('Invalid JSON body.'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  setCorsHeaders(req, res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (req.method === 'GET' && reqUrl.pathname === '/health') {
    sendJson(res, 200, { status: 'ok', relay: 'stateless', logging: 'none' });
    return;
  }

  if (req.method === 'POST' && reqUrl.pathname === '/v1/relay/chat') {
    let body;
    try {
      body = await readJsonBody(req, MAX_BODY_BYTES);
    } catch (err) {
      sendJson(res, err.status || 400, { error: err.message || 'Bad request.' });
      return;
    }

    const { targetUrl, method = 'POST', headers = {}, payload } = body || {};

    let parsedUrl;
    try {
      parsedUrl = await validateTargetUrl(targetUrl, { allowPrivate: ALLOW_PRIVATE });
    } catch (err) {
      sendJson(res, 403, { error: err.message || 'Target URL blocked.' });
      return;
    }

    const upperMethod = String(method).toUpperCase();
    if (upperMethod !== 'POST' && upperMethod !== 'GET') {
      sendJson(res, 405, { error: 'Only GET and POST forwarding are supported.' });
      return;
    }

    const safeHeaders = {};
    if (headers && typeof headers === 'object') {
      for (const [k, v] of Object.entries(headers)) {
        const lower = k.toLowerCase();
        if (ALLOWED_FORWARD_HEADERS.has(lower) && typeof v === 'string') {
          safeHeaders[k] = v;
        }
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('Upstream timeout')), UPSTREAM_TIMEOUT_MS);
    req.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });

    try {
      const upstreamRes = await fetch(parsedUrl.toString(), {
        method: upperMethod,
        headers: safeHeaders,
        body: upperMethod === 'POST' && payload !== undefined ? JSON.stringify(payload) : undefined,
        redirect: 'manual', // Prevent open-redirect SSRF bypasses
        signal: controller.signal,
      });

      if (upstreamRes.status >= 300 && upstreamRes.status < 400) {
        sendJson(res, 502, { error: 'Upstream redirects are blocked for SSRF safety.' });
        return;
      }

      const contentType = upstreamRes.headers.get('content-type') || 'application/json; charset=utf-8';
      const retryAfter = upstreamRes.headers.get('retry-after');
      const text = await upstreamRes.text();
      if (Buffer.byteLength(text) > MAX_BODY_BYTES * 2) {
        sendJson(res, 502, { error: 'Upstream response exceeded size cap.' });
        return;
      }

      const outHeaders = {
        'Content-Type': contentType,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      };
      if (retryAfter) outHeaders['Retry-After'] = retryAfter;
      res.writeHead(upstreamRes.status, outHeaders);
      res.end(text);
    } catch (err) {
      const isAbort = err && err.name === 'AbortError';
      sendJson(res, isAbort ? 504 : 502, {
        error: isAbort ? 'Upstream API request timed out.' : 'Failed to reach upstream API endpoint.',
      });
    } finally {
      clearTimeout(timer);
    }
    return;
  }

  sendJson(res, 404, { error: 'Not found.' });
});

server.listen(PORT, HOST, () => {
  // Operational metadata only — never log prompts, resumes, or API keys.
  process.stdout.write(
    `[resumly-relay] listening on http://${HOST}:${PORT} (private_targets=${ALLOW_PRIVATE}, logging=none)\n`
  );
});
