/**
 * Totoro IELTS Master — Singapore (sin1) Gemini API Relay for Vercel Hobby (Free)
 *
 * Why: Cloudflare Pages Free routes Vietnam traffic via Hong Kong (HKG), where
 * Google Gemini Developer API returns HTTP 400 "User location is not supported".
 * Hosting this lightweight relay on Vercel pinned to `sin1` (Singapore) forwards
 * `/v1beta/models/*` requests directly from Singapore to Google Gemini API.
 *
 * Zero API keys are stored here: Cloudflare Pages passes the isolated Class 1 or
 * Class 2 Gemini API key per request, preserving strict per-class key isolation.
 */

export const config = {
  api: {
    bodyParser: false,
  },
};

const UPSTREAM_ORIGIN = 'https://generativelanguage.googleapis.com';
const ALLOWED_PATH_RE = /^\/v1beta\/models(?:\/[a-zA-Z0-9._:-]+)?$/;

async function readRawBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks);
}

export default async function handler(req, res) {
  const reqUrl = new URL(req.url || '/', 'http://localhost');
  const isHealth = reqUrl.searchParams.get('health') === '1' || reqUrl.pathname === '/health' || reqUrl.pathname === '/';

  if (isHealth && req.method === 'GET' && !reqUrl.searchParams.get('vpath')) {
    res.status(200).json({
      ok: true,
      service: 'totoro-gemini-relay',
      region: process.env.VERCEL_REGION || 'unknown',
      protected: Boolean(String(process.env.RELAY_TOKEN || '').trim()),
    });
    return;
  }

  // Optional shared-secret guard so only Totoro Cloudflare Pages can call this relay
  const expectedToken = String(process.env.RELAY_TOKEN || '').trim();
  if (expectedToken) {
    const got = String(req.headers['x-relay-token'] || '').trim();
    if (got !== expectedToken) {
      res.status(403).json({ ok: false, error: 'Forbidden: invalid relay token' });
      return;
    }
  }

  if (req.method !== 'POST' && req.method !== 'GET') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  const rawVpath = String(reqUrl.searchParams.get('vpath') || reqUrl.pathname || '');
  const vpath = rawVpath.startsWith('/') ? rawVpath : `/${rawVpath}`;
  if (!ALLOWED_PATH_RE.test(vpath)) {
    res.status(400).json({ ok: false, error: 'Invalid Gemini API path' });
    return;
  }

  // Rebuild safe upstream query params (excluding internal rewrite params)
  const upstreamParams = new URLSearchParams();
  for (const [k, v] of reqUrl.searchParams.entries()) {
    if (k === 'vpath' || k === 'health') continue;
    upstreamParams.append(k, v);
  }
  const qs = upstreamParams.toString();
  const upstreamUrl = `${UPSTREAM_ORIGIN}${vpath}${qs ? `?${qs}` : ''}`;

  const headers = {
    'Content-Type': String(req.headers['content-type'] || 'application/json'),
    'User-Agent': 'TotoroGeminiRelay/1.0',
  };
  if (req.headers['x-goog-api-key']) {
    headers['x-goog-api-key'] = String(req.headers['x-goog-api-key']);
  }

  try {
    const body = req.method === 'POST' ? await readRawBody(req) : undefined;
    const upstreamRes = await fetch(upstreamUrl, {
      method: req.method,
      headers,
      body,
      signal: AbortSignal.timeout(55000),
    });

    const respBuf = Buffer.from(await upstreamRes.arrayBuffer());
    const ct = upstreamRes.headers.get('content-type') || 'application/json; charset=utf-8';
    res.status(upstreamRes.status);
    res.setHeader('Content-Type', ct);
    res.setHeader('X-Relay-Region', process.env.VERCEL_REGION || 'unknown');
    res.send(respBuf);
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: `Relay upstream error: ${String(err?.message || err).slice(0, 180)}`,
    });
  }
}
