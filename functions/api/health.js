/**
 * Totoro IELTS Master — STT Health Check (Cloudflare Pages Function)
 * Endpoint: GET /api/health
 */

const ALLOWED_STATIC = [
  'https://totoro-ieltsmaster.pages.dev',
  'https://mantien-dev.github.io',
  'http://localhost',
  'http://127.0.0.1',
];

function isOriginAllowed(origin, requestUrl, env) {
  if (!origin) return true;
  if (origin === requestUrl.origin) return true;
  if (/^https:\/\/[a-z0-9-]+\.totoro-ieltsmaster\.pages\.dev$/i.test(origin)) return true;
  const extra = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return [...ALLOWED_STATIC, ...extra].some(
    (prefix) => origin === prefix || origin.startsWith(prefix + ':')
  );
}

function corsHeaders(origin, requestUrl, allowed) {
  return {
    'Access-Control-Allow-Origin': allowed && origin ? origin : requestUrl.origin,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function countKeys(multiStr, singleStr) {
  const multi = String(multiStr || '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
  const single = String(singleStr || '').trim();
  if (single && !multi.includes(single)) multi.unshift(single);
  return multi.length;
}

export async function onRequestOptions({ request, env }) {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin') || '';
  const allowed = isOriginAllowed(origin, url, env);
  return new Response(null, { status: 204, headers: corsHeaders(origin, url, allowed) });
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin') || '';
  const allowed = isOriginAllowed(origin, url, env);

  const c1Groq = countKeys(env.GROQ_API_KEYS, env.GROQ_API_KEY);
  const c2Groq = countKeys(env.GROQ_API_KEYS_CLASS2, env.GROQ_API_KEY_CLASS2);
  const c1Gem = countKeys(env.GEMINI_API_KEYS, env.GEMINI_API_KEY);
  const c2Gem = countKeys(env.GEMINI_API_KEYS_CLASS2, env.GEMINI_API_KEY_CLASS2);

  return new Response(
    JSON.stringify({
      ok: true,
      service: 'totoro-ieltsmaster-stt',
      groqKeysConfigured: c1Groq,
      class1: { groqKeys: c1Groq, geminiKeys: c1Gem },
      class2: { groqKeys: c2Groq, geminiKeys: c2Gem, isolated: c2Groq > 0 || c2Gem > 0 || String(env.STRICT_CLASS2_KEYS || '') === '1' },
      cloudflareAiBound: Boolean(env.AI),
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        ...corsHeaders(origin, url, allowed),
      },
    }
  );
}
