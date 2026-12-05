/**
 * Totoro IELTS Master — Fast AI Sentence Checker for Writing Flashcard Test 2
 * Endpoint: POST /api/check-sentence
 *
 * Purpose:
 *   Evaluates a single Vietnamese -> English practice sentence on 4 criteria:
 *     1. Target Vocab Usage (vocabOk) — uses target phrase (inflections / natural modifiers allowed)
 *     2. Translation Meaning (meaningOk) — accurately conveys the Vietnamese prompt
 *     3. Grammar (grammarOk) — verb tense, S-V agreement, articles, prepositions, clauses, word forms
 *     4. Spelling (spellingOk) — US & UK English both accepted
 *
 * Provider Cascade (zero conflict with primary Writing Essay Examiner quota):
 *   - Parallel Pre-Audit: Free LanguageTool Public API (6,000+ grammar/spelling rules)
 *   - Tier 1 (Fastest): Groq (`qwen/qwen3.8-27b` -> `openai/gpt-oss-20b` -> `openai/gpt-oss-120b`)
 *   - Tier 2 (Separate RPD Pool): Gemini Flash-Lite (`gemini-3.5-flash-lite` -> `gemini-3.1-flash-lite`)
 *   - Tier 3 (Free Edge AI): Cloudflare Workers AI (`env.AI`)
 *   - Tier 4 (Backup): XKiro (`qwen/qwen3.8-omni-flash:free`) -> Gemini Full
 *   - Strict Class 1 (`lop_thay_man`) / Class 2 (`lop_gv2`) key pool isolation via `resolveClassPools`.
 */

import {
  resolveClassPools,
  GROQ_MODELS_LIVE,
  GEMINI_LITE_MODELS,
  GEMINI_FULL_MODELS,
  CF_AI_MODELS_LIVE,
  XKIRO_MODELS_LIVE,
  XKIRO_DEFAULT_BASE,
} from './grade-ielts.js';
import { runLanguageToolPreAudit } from './_languagetool.js';

const ALLOWED_STATIC = [
  'https://totoro-ieltsmaster.pages.dev',
  'https://mantien-dev.github.io',
  'http://localhost',
  'http://127.0.0.1',
];

const FAST_GROQ_MODELS = [
  'qwen/qwen3.8-27b',
  'openai/gpt-oss-20b',
  'openai/gpt-oss-120b',
].filter((m, i, a) => a.indexOf(m) === i);

function isOriginAllowed(origin, requestUrl, env) {
  if (!origin || origin === 'null') return true;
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
    'Access-Control-Allow-Origin': !allowed ? requestUrl.origin : (origin === 'null' ? '*' : (origin || '*')),
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function jsonResponse(body, status, origin, requestUrl, allowed) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders(origin, requestUrl, allowed),
    },
  });
}

const SYSTEM_PROMPT = `You are a fair, supportive, high-accuracy IELTS English teacher grading ONE Vietnamese-to-English practice sentence in a Writing Flashcard test.

Evaluate the student's English sentence strictly yet fairly across 4 pillars:
1. vocabOk: Did the student use one of the REQUIRED TARGET PHRASES (or a natural grammatical inflection such as plural, past/present/gerund verb tense, passive form, or inserting 1 short possessive/modifier like "their", "a", "more")?
2. meaningOk: Does the English sentence accurately express the core meaning of the Vietnamese prompt? Accept ANY natural, accurate English phrasing or synonym — NEVER force word-for-word match with the reference sentence!
3. grammarOk: Is the sentence grammatically correct (subject-verb agreement, tense, articles a/an/the, prepositions, word forms, clause structure, capitalization, punctuation)? Ignore minor stylistic preferences; flag real grammar errors.
4. spellingOk: Are all English words spelled correctly? Accept BOTH British and American spelling equally (e.g., organize/organise, behaviour/behavior, labour/labor).

CRITICAL PEDAGOGICAL RULES:
- Return ONLY valid JSON matching the exact schema below.
- Write all feedback/errors in clear, concise, natural Vietnamese for IELTS learners.
- ZERO ANSWER LEAK WHEN FAILING: If ok === false, NEVER reveal the full reference English sentence or spell out the missing target English phrase verbatim! Instead, explain the error clearly in Vietnamese and give a helpful hint (e.g. pointing out which part of the student's sentence has a grammar/spelling mistake and what rule to fix).
- Keep errors focused and actionable (max 3 concise items). If ok === true, errors MUST be [] and give 1 short encouraging praise/tip in Vietnamese.

JSON SCHEMA:
{
  "ok": boolean,
  "vocabOk": boolean,
  "meaningOk": boolean,
  "grammarOk": boolean,
  "spellingOk": boolean,
  "errors": [
    { "type": "grammar" | "spelling" | "vocab" | "meaning", "msg": "concise Vietnamese explanation + hint without leaking the answer" }
  ],
  "praise": "short Vietnamese praise if ok === true, else empty string"
}`;

function buildPrompt(payload, ltAudit) {
  const sentence = String(payload?.sentence || '').trim();
  const viPrompt = String(payload?.viPrompt || '').trim();
  const targets = Array.isArray(payload?.targetPhrases)
    ? payload.targetPhrases.map((t) => String(t || '').trim()).filter(Boolean).slice(0, 6)
    : [];
  const enRef = String(payload?.enRef || '').trim();
  const cardKind = payload?.cardKind === 'paraphrase' ? 'paraphrase' : 'vocab';

  const lines = [
    `CARD TYPE: ${cardKind === 'paraphrase' ? 'Paraphrase (student must use ANY ONE of the target C1-C2 phrases)' : 'Vocabulary Collocation'}`,
    `VIETNAMESE PROMPT: ${viPrompt || '(none)'}`,
    `REQUIRED TARGET PHRASE(S): ${targets.length ? targets.join(' | ') : '(none)'}`,
    enRef ? `REFERENCE ENGLISH SENTENCE (internal benchmark only — DO NOT leak verbatim if failing): ${enRef}` : '',
    `STUDENT SENTENCE: ${sentence}`,
  ].filter(Boolean);

  if (ltAudit && Array.isArray(ltAudit.issues) && ltAudit.issues.length > 0) {
    const ltSummary = ltAudit.issues
      .slice(0, 6)
      .map((it) => `- [${it.type}] "${it.original}" -> ${it.message}${it.suggestion ? ` (e.g. ${it.suggestion})` : ''}`)
      .join('\n');
    lines.push(`LANGUAGETOOL SPELLING/GRAMMAR PRE-AUDIT (verify context before flagging; ignore false positives):\n${ltSummary}`);
  } else if (ltAudit) {
    lines.push('LANGUAGETOOL PRE-AUDIT: 0 mechanical spelling/grammar issues detected.');
  }

  return lines.join('\n\n');
}

function parseJsonSafe(rawText) {
  const s = String(rawText || '').trim();
  if (!s) throw new Error('Empty AI response');
  const cleaned = s
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  const slice = firstBrace >= 0 && lastBrace > firstBrace ? cleaned.slice(firstBrace, lastBrace + 1) : cleaned;
  const obj = JSON.parse(slice);
  if (!obj || typeof obj !== 'object') throw new Error('AI JSON is not an object');
  return obj;
}

function sanitizeResult(raw, engine) {
  const vocabOk = raw.vocabOk !== false;
  const meaningOk = raw.meaningOk !== false;
  const grammarOk = raw.grammarOk !== false;
  const spellingOk = raw.spellingOk !== false;

  const rawErrors = Array.isArray(raw.errors) ? raw.errors : [];
  const errors = rawErrors
    .map((e) => {
      if (typeof e === 'string') return { type: 'grammar', msg: e.trim() };
      const type = ['grammar', 'spelling', 'vocab', 'meaning'].includes(String(e?.type || '').toLowerCase())
        ? String(e.type).toLowerCase()
        : 'grammar';
      const msg = String(e?.msg || e?.message || '').trim();
      return msg ? { type, msg } : null;
    })
    .filter(Boolean)
    .slice(0, 4);

  const allPillarsOk = vocabOk && meaningOk && grammarOk && spellingOk;
  const ok = Boolean(raw.ok) && allPillarsOk && errors.length === 0;

  if (!ok && errors.length === 0) {
    if (!vocabOk) errors.push({ type: 'vocab', msg: 'Câu chưa sử dụng đúng cụm từ tiếng Anh mục tiêu của thẻ này.' });
    if (!meaningOk) errors.push({ type: 'meaning', msg: 'Nghĩa câu tiếng Anh chưa khớp sát với câu tiếng Việt yêu cầu.' });
    if (!grammarOk) errors.push({ type: 'grammar', msg: 'Câu còn lỗi ngữ pháp — hãy kiểm tra lại thì động từ, mạo từ và cấu trúc câu.' });
    if (!spellingOk) errors.push({ type: 'spelling', msg: 'Câu còn lỗi chính tả — hãy rà kỹ từng từ.' });
  }

  return {
    ok,
    vocabOk,
    meaningOk,
    grammarOk,
    spellingOk,
    errors: ok ? [] : errors,
    praise: ok ? String(raw.praise || 'Đạt chuẩn nghĩa, từ vựng, chính tả & ngữ pháp!').trim().slice(0, 180) : '',
    engine,
  };
}

async function runRotated(keys, fn) {
  if (!keys.length) throw new Error('No keys configured');
  const start = Math.floor(Math.random() * keys.length);
  let lastErr = null;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[(start + i) % keys.length];
    try {
      return await fn(key);
    } catch (err) {
      lastErr = err;
      if (err?.status === 429 || err?.status === 401 || err?.status === 403) continue;
      throw err;
    }
  }
  throw lastErr || new Error('All keys failed');
}

async function callGroqSentence(userPrompt, apiKey, deadlineMs) {
  const models = FAST_GROQ_MODELS.length ? FAST_GROQ_MODELS : GROQ_MODELS_LIVE;
  let lastErr = null;
  for (const model of models) {
    if (deadlineMs && (deadlineMs - Date.now()) < 2500) break;
    const bodyObj = {
      model,
      temperature: 0.05,
      max_tokens: 450,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userPrompt },
      ],
    };
    if (model.includes('gpt-oss')) bodyObj.reasoning_effort = 'low';
    else if (model.includes('qwen')) bodyObj.reasoning_effort = 'none';

    const init = {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'User-Agent': 'TotoroSentenceCheck/1.0',
      },
      body: JSON.stringify(bodyObj),
    };
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
      const rem = deadlineMs ? Math.max(3000, deadlineMs - Date.now()) : 8000;
      init.signal = AbortSignal.timeout(Math.min(8000, rem));
    }
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', init);
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      const err = new Error(`Groq ${model} HTTP ${res.status}: ${txt.slice(0, 140)}`);
      err.status = res.status;
      lastErr = err;
      if (res.status === 429 || res.status === 401 || res.status === 403) throw err;
      continue;
    }
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content || '';
    return { parsed: parseJsonSafe(content), engine: `groq:${model}` };
  }
  throw lastErr || new Error('Groq sentence check failed');
}

async function callGeminiSentence(userPrompt, apiKey, models, opts = {}) {
  const apiBase = String(opts.geminiApiBase || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
  let lastErr = null;
  for (const model of models) {
    if (opts.deadlineMs && (opts.deadlineMs - Date.now()) < 2500) break;
    const url = `${apiBase}/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const reqHeaders = {
      'Content-Type': 'application/json',
      'User-Agent': 'TotoroSentenceCheck/1.0',
    };
    if (opts.geminiRelayToken) reqHeaders['X-Relay-Token'] = String(opts.geminiRelayToken).trim();

    const init = {
      method: 'POST',
      headers: reqHeaders,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.05,
          maxOutputTokens: 480,
          responseMimeType: 'application/json',
        },
      }),
    };
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
      const rem = opts.deadlineMs ? Math.max(3000, opts.deadlineMs - Date.now()) : 9000;
      init.signal = AbortSignal.timeout(Math.min(9000, rem));
    }
    const res = await fetch(url, init);
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      const err = new Error(`Gemini ${model} HTTP ${res.status}: ${txt.slice(0, 140)}`);
      err.status = res.status;
      lastErr = err;
      if (res.status === 429 || res.status === 401 || res.status === 403) throw err;
      continue;
    }
    const data = await res.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const content = parts.filter((p) => typeof p?.text === 'string' && !p.thought).map((p) => p.text).join('');
    return { parsed: parseJsonSafe(content), engine: `gemini:${model}` };
  }
  throw lastErr || new Error('Gemini sentence check failed');
}

async function callCloudflareSentence(userPrompt, env) {
  if (!env.AI || typeof env.AI.run !== 'function') {
    throw new Error('Workers AI binding not configured');
  }
  let lastErr = null;
  for (const model of CF_AI_MODELS_LIVE) {
    try {
      const out = await env.AI.run(model, {
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.05,
        max_tokens: 450,
      });
      const content = typeof out?.response === 'string'
        ? out.response
        : (out?.choices?.[0]?.message?.content || JSON.stringify(out?.response || ''));
      return { parsed: parseJsonSafe(content), engine: `cloudflare:${model.split('/').pop()}` };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Cloudflare AI sentence check failed');
}

async function callXkiroSentence(userPrompt, apiKey, opts = {}) {
  const endpoint = String(opts.xkiroApiBase || XKIRO_DEFAULT_BASE).trim();
  const model = String(opts.xkiroModel || XKIRO_MODELS_LIVE[0] || 'qwen/qwen3.8-omni-flash:free').trim();
  const init = {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      temperature: 0.05,
      max_tokens: 450,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userPrompt },
      ],
    }),
  };
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    init.signal = AbortSignal.timeout(10000);
  }
  const res = await fetch(endpoint, init);
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    const err = new Error(`XKiro ${model} HTTP ${res.status}: ${txt.slice(0, 140)}`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content || '';
  return { parsed: parseJsonSafe(content), engine: `xkiro:${model}` };
}

export async function onRequestOptions({ request, env }) {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin') || '';
  const allowed = isOriginAllowed(origin, url, env);
  return new Response(null, { status: 204, headers: corsHeaders(origin, url, allowed) });
}

export async function onRequestPost({ request, env }) {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin') || '';
  const allowed = isOriginAllowed(origin, url, env);

  if (origin && !allowed) {
    return jsonResponse({ ok: false, error: 'Origin not allowed' }, 403, origin, url, allowed);
  }

  try {
    const payload = await request.json();
    const sentence = String(payload?.sentence || '').trim();
    if (sentence.length < 5 || sentence.length > 900) {
      return jsonResponse({ ok: false, error: 'Sentence length out of range' }, 400, origin, url, allowed);
    }

    const t0 = Date.now();
    const deadlineMs = t0 + 18000;
    const classId = String(payload?.classId || '').trim().toLowerCase();
    const pools = resolveClassPools(env, classId);
    const { keyPool, xkiroKeys, groqKeys, geminiKeys } = pools;

    const ltEnabled = String(env.ENABLE_LANGUAGETOOL ?? '1').trim().toLowerCase() !== '0';
    const ltAudit = ltEnabled
      ? await runLanguageToolPreAudit(sentence, { minLength: 12, timeoutMs: 2200 })
      : null;

    const userPrompt = buildPrompt(payload, ltAudit);
    const geminiApiBase = String(env.GEMINI_API_BASE || '').trim();
    const geminiRelayToken = String(env.GEMINI_RELAY_TOKEN || '').trim();
    const xkiroApiBase = String(env.XKIRO_API_BASE || '').trim();
    const xkiroModel = String(env.XKIRO_MODEL || '').trim();

    let result = null;
    const errs = [];

    // Tier 1: Groq (ultra-fast ~1s, zero impact on primary Essay quotas)
    if (!result && groqKeys.length > 0) {
      try {
        result = await runRotated(groqKeys, (k) => callGroqSentence(userPrompt, k, deadlineMs));
      } catch (e) {
        errs.push(e?.message || 'groq failed');
      }
    }

    // Tier 2: Gemini Flash-Lite (separate RPD pool from Call 1 Gemini Full)
    if (!result && geminiKeys.length > 0) {
      try {
        result = await runRotated(geminiKeys, (k) =>
          callGeminiSentence(userPrompt, k, GEMINI_LITE_MODELS, { geminiApiBase, geminiRelayToken, deadlineMs })
        );
      } catch (e) {
        errs.push(e?.message || 'gemini-lite failed');
      }
    }

    // Tier 3: Cloudflare Workers AI (edge free tier)
    if (!result && env.AI) {
      try {
        result = await callCloudflareSentence(userPrompt, env);
      } catch (e) {
        errs.push(e?.message || 'cf-ai failed');
      }
    }

    // Tier 4: Emergency backup (XKiro -> Gemini Full)
    if (!result && xkiroKeys.length > 0) {
      try {
        result = await runRotated(xkiroKeys, (k) =>
          callXkiroSentence(userPrompt, k, { xkiroApiBase, xkiroModel })
        );
      } catch (e) {
        errs.push(e?.message || 'xkiro failed');
      }
    }

    if (!result && geminiKeys.length > 0) {
      try {
        result = await runRotated(geminiKeys, (k) =>
          callGeminiSentence(userPrompt, k, GEMINI_FULL_MODELS, { geminiApiBase, geminiRelayToken, deadlineMs })
        );
      } catch (e) {
        errs.push(e?.message || 'gemini-full failed');
      }
    }

    if (!result) {
      return jsonResponse(
        { ok: false, fallback: true, error: errs.join(' | ') || 'All AI providers unavailable' },
        503,
        origin,
        url,
        allowed
      );
    }

    const sanitized = sanitizeResult(result.parsed, result.engine);
    return jsonResponse(
      {
        ...sanitized,
        ltIssues: ltAudit?.totalIssues ?? null,
        keyPool,
        latencyMs: Date.now() - t0,
      },
      200,
      origin,
      url,
      allowed
    );
  } catch (err) {
    return jsonResponse(
      { ok: false, fallback: true, error: err?.message || 'Invalid request' },
      500,
      origin,
      url,
      allowed
    );
  }
}
