/**
 * Totoro IELTS Master — STT & Grading Engine V2 Health Check (Cloudflare Pages Function)
 * Endpoint: GET /api/health
 */

import { getSpeakingAdapterStatus } from './_speaking_adapters.js';
import { collectProviderKeys } from './grade-ielts.js';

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

  const c1Xkiro = collectProviderKeys(env, 'XKIRO_API_KEY', false).length;
  const c2Xkiro = collectProviderKeys(env, 'XKIRO_API_KEY', true).length;
  const c1Groq = collectProviderKeys(env, 'GROQ_API_KEY', false).length;
  const c2Groq = collectProviderKeys(env, 'GROQ_API_KEY', true).length;
  const c1Gem = collectProviderKeys(env, 'GEMINI_API_KEY', false).length;
  const c2Gem = collectProviderKeys(env, 'GEMINI_API_KEY', true).length;
  const c2HasOptional = Boolean(
    String(env.AZURE_SPEECH_KEY_CLASS2 || '').trim() ||
    String(env.HF_TOKEN_CLASS2 || '').trim() ||
    String(env.HF_PHONEME_ENDPOINT_CLASS2 || '').trim()
  );
  const c2Isolated = c2Xkiro > 0 || c2Groq > 0 || c2Gem > 0 || c2HasOptional || String(env.STRICT_CLASS2_KEYS || '') === '1';
  const dualJudgeFlag = String(env.ENABLE_DUAL_JUDGE ?? '0').trim().toLowerCase();
  const dualJudgeEnabled = dualJudgeFlag === '1' || dualJudgeFlag === 'true' || dualJudgeFlag === 'on';
  const xkiroModel = String(env.XKIRO_MODEL || 'qwen/qwen3.8-omni-flash:free').trim();

  return new Response(
    JSON.stringify({
      ok: true,
      service: 'totoro-ieltsmaster-stt',
      gradingEngine: 'v2-unified',
      primaryWritingExaminer: c1Xkiro > 0 ? `xkiro:${xkiroModel}` : 'gemini:gemini-3-flash-preview',
      dualJudgeEnabled,
      geminiRelayConfigured: Boolean(String(env.GEMINI_API_BASE || '').trim()),
      groqKeysConfigured: c1Groq,
      class1: {
        xkiroKeys: c1Xkiro,
        groqKeys: c1Groq,
        geminiKeys: c1Gem,
        dualJudgeReady: dualJudgeEnabled && c1Groq > 0 && c1Gem > 0,
        speakingAdapters: getSpeakingAdapterStatus(env, false, c2Isolated),
      },
      class2: {
        xkiroKeys: c2Xkiro,
        groqKeys: c2Groq,
        geminiKeys: c2Gem,
        isolated: c2Isolated,
        dualJudgeReady: dualJudgeEnabled && (c2Isolated ? (c2Groq > 0 && c2Gem > 0) : (c1Groq > 0 && c1Gem > 0)),
        speakingAdapters: getSpeakingAdapterStatus(env, true, c2Isolated),
      },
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
