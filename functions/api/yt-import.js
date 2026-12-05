/**
 * Totoro IELTS Master — Auto YouTube Caption Fetcher + AI Bilingual Splitter & Quiz Generator
 * Endpoint: POST /api/yt-import
 *
 * Flow:
 *   1. Accepts a YouTube URL or 11-char videoId (plus optional user-pasted SRT/transcript fallback).
 *   2. Fetches video title & channel via YouTube oEmbed.
 *   3. Extracts English caption tracks from the YouTube watch page (timedtext JSON3/XML) and merges
 *      raw fragments into clean, natural sentences with exact `start` / `end` timestamps.
 *   4. Uses the fast AI cascade (Groq -> Gemini Flash-Lite -> Cloudflare Workers AI -> XKiro)
 *      with strict Class 1 / Class 2 key pool isolation to:
 *        - translate each sentence into natural Vietnamese (`vi`),
 *        - identify `keywords` & `properNouns`,
 *        - suggest `cefr` / `level` / `topic`,
 *        - generate 4-5 IELTS-style comprehension `quiz` questions mapped to exact `segIdx`.
 */

import {
  resolveClassPools,
  GROQ_MODELS_LIVE,
  GEMINI_LITE_MODELS,
  CF_AI_MODELS_LIVE,
  XKIRO_MODELS_LIVE,
  XKIRO_DEFAULT_BASE,
} from './grade-ielts.js';

const ALLOWED_STATIC = [
  'https://totoro-ieltsmaster.pages.dev',
  'https://mantien-dev.github.io',
  'http://localhost',
  'http://127.0.0.1',
];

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

function extractVideoId(input) {
  const s = String(input || '').trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(s)) return s;
  const m = s.match(/(?:v=|youtu\.be\/|embed\/|shorts\/|live\/)([a-zA-Z0-9_-]{11})/);
  return m ? m[1] : '';
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\u200b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchOEmbedMeta(videoId) {
  try {
    const u = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`;
    const res = await fetch(u, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined,
    });
    if (!res.ok) return null;
    const d = await res.json();
    return {
      title: String(d?.title || '').trim(),
      channel: String(d?.author_name || '').trim(),
    };
  } catch (_) {
    return null;
  }
}

function extractBalancedJson(source, marker) {
  const idx = source.indexOf(marker);
  if (idx < 0) return null;
  const start = source.indexOf('{', idx + marker.length);
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let escaped = false;
  for (let i = start; i < Math.min(source.length, start + 500000); i++) {
    const ch = source[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(source.slice(start, i + 1));
        } catch (_) {
          return null;
        }
      }
    }
  }
  return null;
}

function mergeCaptionFragments(rawCues, maxSegments = 36) {
  const clean = (rawCues || [])
    .map((c) => ({
      start: Math.max(0, Number(c.start) || 0),
      end: Math.max(0, Number(c.end) || (Number(c.start) || 0) + 3),
      text: decodeHtmlEntities(String(c.text || '').replace(/\[[^\]]+\]/g, '').replace(/\([^)]*music[^)]*\)/gi, '')),
    }))
    .filter((c) => c.text && c.text.length >= 2 && !/^[\W_]+$/.test(c.text));

  if (!clean.length) return [];

  const merged = [];
  let buf = null;

  for (const cue of clean) {
    if (!buf) {
      buf = { start: cue.start, end: cue.end, text: cue.text };
    } else {
      const gap = cue.start - buf.end;
      const curWords = buf.text.split(/\s+/).length;
      const endsSentence = /[.!?]["']?$/.test(buf.text);
      const nextWords = cue.text.split(/\s+/).length;
      if ((endsSentence && curWords >= 6) || curWords + nextWords > 24 || gap > 2.2 || (buf.end - buf.start) >= 11) {
        merged.push(buf);
        buf = { start: cue.start, end: cue.end, text: cue.text };
      } else {
        buf.text = `${buf.text} ${cue.text}`.replace(/\s+/g, ' ').trim();
        buf.end = Math.max(buf.end, cue.end);
      }
    }
    if (merged.length >= maxSegments) break;
  }
  if (buf && merged.length < maxSegments) merged.push(buf);

  return merged.map((seg, i) => ({
    idx: i + 1,
    start: +seg.start.toFixed(2),
    end: +Math.max(seg.start + 1.5, seg.end).toFixed(2),
    text: seg.text,
    vi: '',
    keywords: [],
  }));
}

function parseCaptionBodyToCues(rawBody) {
  const cues = [];
  if (!rawBody) return cues;
  if (rawBody.trim().startsWith('{')) {
    try {
      const j = JSON.parse(rawBody);
      for (const ev of (j.events || [])) {
        if (!Array.isArray(ev.segs)) continue;
        const text = ev.segs.map((s) => s.utf8 || '').join('').replace(/\n/g, ' ').trim();
        if (!text) continue;
        const start = (Number(ev.tStartMs) || 0) / 1000;
        const dur = (Number(ev.dDurationMs) || 3000) / 1000;
        cues.push({ start, end: start + dur, text });
      }
    } catch (_) {}
  }
  if (!cues.length) {
    // YouTube timedtext format="3": <p t="7315" d="5881">... (may contain <s>word</s> child tags)
    const pRe = /<p\b[^>]*\bt="(\d+)"[^>]*?(?:\bd="(\d+)")?[^>]*>([\s\S]*?)<\/p>/gi;
    let m;
    while ((m = pRe.exec(rawBody)) !== null) {
      const start = (Number(m[1]) || 0) / 1000;
      const dur = (Number(m[2]) || 3000) / 1000;
      const text = decodeHtmlEntities(m[3].replace(/<[^>]+>/g, ' ').replace(/\n/g, ' '));
      if (text) cues.push({ start, end: start + dur, text });
    }
  }
  if (!cues.length) {
    // Legacy timedtext XML: <text start="7.31" dur="5.88">...</text>
    const re = /<text\s+start="([\d.]+)"(?:\s+dur="([\d.]+)")?[^>]*>([\s\S]*?)<\/text>/gi;
    let m;
    while ((m = re.exec(rawBody)) !== null) {
      const start = Number(m[1]) || 0;
      const dur = Number(m[2]) || 3;
      const text = decodeHtmlEntities(m[3].replace(/<[^>]+>/g, ' ').replace(/\n/g, ' '));
      if (text) cues.push({ start, end: start + dur, text });
    }
  }
  return cues;
}

async function fetchPlayerTracksViaInnertube(videoId) {
  try {
    const res = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip',
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'ANDROID',
            clientVersion: '20.10.38',
            hl: 'en',
            gl: 'US',
          },
        },
        videoId,
      }),
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(7000) : undefined,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (_) {
    return null;
  }
}

async function fetchYouTubeCaptions(videoId) {
  let playerResp = await fetchPlayerTracksViaInnertube(videoId);
  let tracks = playerResp?.captions?.playerCaptionsTracklistRenderer?.captionTracks;

  if (!Array.isArray(tracks) || !tracks.length) {
    const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=en`;
    const res = await fetch(watchUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
    });
    if (res.ok) {
      const html = await res.text();
      playerResp = extractBalancedJson(html, 'ytInitialPlayerResponse =') || playerResp;
      tracks = playerResp?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
    }
  }

  const durationSec = Number(playerResp?.videoDetails?.lengthSeconds || 0);
  const titleFromPage = String(playerResp?.videoDetails?.title || '').trim();
  const authorFromPage = String(playerResp?.videoDetails?.author || '').trim();

  if (!Array.isArray(tracks) || !tracks.length) {
    return { title: titleFromPage, channel: authorFromPage, durationSec, segments: [], captionError: 'no_tracks' };
  }

  // Prefer manual English captions first, then auto-generated English captions
  const enManual = tracks.find((t) => /^en\b/i.test(t.languageCode || '') && t.kind !== 'asr');
  const enAuto = tracks.find((t) => /^en\b/i.test(t.languageCode || ''));
  const chosen = enManual || enAuto || tracks[0];
  if (!chosen?.baseUrl) {
    return { title: titleFromPage, channel: authorFromPage, durationSec, segments: [], captionError: 'no_url' };
  }

  // Try XML first (cleanest from Android player), then json3
  let cues = [];
  for (const trackUrl of [chosen.baseUrl, chosen.baseUrl.includes('fmt=') ? chosen.baseUrl : `${chosen.baseUrl}&fmt=json3`]) {
    try {
      const capRes = await fetch(trackUrl, {
        headers: { 'User-Agent': 'com.google.android.youtube/20.10.38 (Linux; U; Android 14)' },
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(6500) : undefined,
      });
      if (!capRes.ok) continue;
      const rawBody = await capRes.text();
      cues = parseCaptionBodyToCues(rawBody);
      if (cues.length) break;
    } catch (_) {}
  }

  return {
    title: titleFromPage,
    channel: authorFromPage,
    durationSec,
    segments: mergeCaptionFragments(cues, 36),
    captionLang: chosen.languageCode || 'en',
    isAutoCaption: chosen.kind === 'asr',
    captionError: cues.length ? '' : 'empty_cues',
  };
}

function parseJsonSafe(rawText) {
  const s = String(rawText || '').trim();
  if (!s) throw new Error('Empty AI response');
  const cleaned = s
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();
  const first = cleaned.indexOf('{');
  const last = cleaned.lastIndexOf('}');
  const slice = first >= 0 && last > first ? cleaned.slice(first, last + 1) : cleaned;
  return JSON.parse(slice);
}

async function runRotated(keys, fn) {
  if (!keys.length) throw new Error('No keys');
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

async function enrichWithAI(title, segments, env, classId) {
  const pools = resolveClassPools(env, classId);
  const { groqKeys, geminiKeys, xkiroKeys } = pools;

  const numbered = segments
    .slice(0, 36)
    .map((s, i) => `[${i}] ${s.text}`)
    .join('\n');

  const systemPrompt = `You are an IELTS English curriculum editor. Given a video title and numbered English transcript lines, return ONLY valid JSON:
{
  "titleVi": "natural Vietnamese title",
  "topic": "one concise Vietnamese/English topic label (e.g. Science & Health, Everyday Dialogue, Technology & AI, Work & Economy, Psychology & Study, Environment & Cities, Culture & Travel)",
  "level": "5.5" | "6.5+" | "7.5+",
  "cefr": "A2" | "B1" | "B2" | "C1",
  "accent": "UK" | "US",
  "translations": ["Vietnamese translation for line 0", "for line 1", ...],
  "quiz": [
    {
      "q": "English comprehension question about the video",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "answer": 0,
      "segIdx": 0,
      "explain": "Concise Vietnamese explanation citing the exact idea in that segment"
    }
  ]
}
Rules:
- translations MUST have the exact same length as the input lines (${segments.length}).
- quiz MUST have 3 to 5 clear, fair comprehension questions grounded directly in the lines, with valid answer index (0-3) and valid segIdx (0..${Math.max(0, segments.length - 1)}).`;

  const userMsg = `VIDEO TITLE: ${title}\n\nTRANSCRIPT LINES:\n${numbered}`;

  // Tier 1: Groq
  if (groqKeys.length) {
    try {
      return await runRotated(groqKeys, async (apiKey) => {
        for (const model of ['qwen/qwen3.8-27b', 'openai/gpt-oss-120b', 'openai/gpt-oss-20b']) {
          const bodyObj = {
            model,
            temperature: 0.15,
            max_tokens: 2400,
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userMsg },
            ],
          };
          if (model.includes('qwen')) bodyObj.reasoning_effort = 'none';
          else if (model.includes('gpt-oss')) bodyObj.reasoning_effort = 'low';
          const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(bodyObj),
            signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(14000) : undefined,
          });
          if (!res.ok) {
            const err = new Error(`Groq ${res.status}`);
            err.status = res.status;
            if (res.status === 429 || res.status === 401 || res.status === 403) throw err;
            continue;
          }
          const data = await res.json();
          return { parsed: parseJsonSafe(data?.choices?.[0]?.message?.content || ''), engine: `groq:${model}` };
        }
        throw new Error('Groq enrich failed');
      });
    } catch (_) {}
  }

  // Tier 2: Gemini Flash-Lite
  if (geminiKeys.length) {
    const apiBase = String(env.GEMINI_API_BASE || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
    const relayToken = String(env.GEMINI_RELAY_TOKEN || '').trim();
    try {
      return await runRotated(geminiKeys, async (apiKey) => {
        for (const model of GEMINI_LITE_MODELS) {
          const url = `${apiBase}/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
          const headers = { 'Content-Type': 'application/json' };
          if (relayToken) headers['X-Relay-Token'] = relayToken;
          const res = await fetch(url, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents: [{ role: 'user', parts: [{ text: userMsg }] }],
              generationConfig: { temperature: 0.15, maxOutputTokens: 2600, responseMimeType: 'application/json' },
            }),
            signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(14000) : undefined,
          });
          if (!res.ok) {
            const err = new Error(`Gemini ${res.status}`);
            err.status = res.status;
            if (res.status === 429 || res.status === 401 || res.status === 403) throw err;
            continue;
          }
          const data = await res.json();
          const txt = (data?.candidates?.[0]?.content?.parts || []).filter((p) => p?.text && !p.thought).map((p) => p.text).join('');
          return { parsed: parseJsonSafe(txt), engine: `gemini:${model}` };
        }
        throw new Error('Gemini enrich failed');
      });
    } catch (_) {}
  }

  // Tier 3: Cloudflare Workers AI
  if (env.AI && typeof env.AI.run === 'function') {
    for (const model of CF_AI_MODELS_LIVE) {
      try {
        const out = await env.AI.run(model, {
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userMsg },
          ],
          temperature: 0.15,
          max_tokens: 2200,
        });
        const txt = typeof out?.response === 'string' ? out.response : (out?.choices?.[0]?.message?.content || '');
        return { parsed: parseJsonSafe(txt), engine: `cloudflare:${model.split('/').pop()}` };
      } catch (_) {}
    }
  }

  // Tier 4: XKiro
  if (xkiroKeys.length) {
    try {
      const endpoint = String(env.XKIRO_API_BASE || XKIRO_DEFAULT_BASE).trim();
      const model = String(env.XKIRO_MODEL || XKIRO_MODELS_LIVE[0] || 'qwen/qwen3.8-omni-flash:free').trim();
      return await runRotated(xkiroKeys, async (apiKey) => {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            temperature: 0.15,
            max_tokens: 2400,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userMsg },
            ],
          }),
          signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(14000) : undefined,
        });
        if (!res.ok) throw new Error(`XKiro ${res.status}`);
        const data = await res.json();
        return { parsed: parseJsonSafe(data?.choices?.[0]?.message?.content || ''), engine: `xkiro:${model}` };
      });
    } catch (_) {}
  }

  return null;
}

function fmtDur(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  if (!s) return '';
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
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
    const videoId = extractVideoId(payload?.url || payload?.videoId || '');
    const customSegments = Array.isArray(payload?.segments) ? payload.segments : null;
    const classId = String(payload?.classId || 'lop_thay_man').trim().toLowerCase();

    if (!videoId && (!customSegments || !customSegments.length)) {
      return jsonResponse({ ok: false, error: 'Hãy dán link YouTube hợp lệ (ví dụ https://youtube.com/watch?v=...).' }, 400, origin, url, allowed);
    }

    let title = String(payload?.title || '').trim();
    let channel = String(payload?.channel || '').trim();
    let durationSec = 0;
    let segments = [];
    let captionError = '';

    if (videoId && (!customSegments || !customSegments.length)) {
      const [oembed, ytData] = await Promise.all([
        fetchOEmbedMeta(videoId),
        fetchYouTubeCaptions(videoId).catch((e) => ({ segments: [], captionError: e?.message || 'fetch_failed' })),
      ]);
      title = title || ytData?.title || oembed?.title || `YouTube Video (${videoId})`;
      channel = channel || ytData?.channel || oembed?.channel || 'YouTube';
      durationSec = Number(ytData?.durationSec || 0);
      segments = Array.isArray(ytData?.segments) ? ytData.segments : [];
      captionError = ytData?.captionError || '';

      if (durationSec > 1800) {
        return jsonResponse({
          ok: false,
          code: 'TOO_LONG',
          title,
          channel,
          error: 'Video dài quá 30 phút — hãy chọn video ngắn hơn (1–15 phút) để luyện hiệu quả nhất.',
        }, 400, origin, url, allowed);
      }

      if (!segments.length) {
        return jsonResponse({
          ok: false,
          code: 'NO_CAPTIONS',
          videoId,
          title,
          channel,
          duration: fmtDur(durationSec),
          captionError,
          error: 'Video này chưa có phụ đề tiếng Anh tự động trên YouTube (hoặc bị tắt phụ đề). Bạn có thể chuyển sang tab "Dán phụ đề .SRT" để tự nhập nhanh!',
        }, 422, origin, url, allowed);
      }
    } else if (customSegments && customSegments.length) {
      if (videoId) {
        const oembed = await fetchOEmbedMeta(videoId);
        title = title || oembed?.title || `YouTube Video (${videoId})`;
        channel = channel || oembed?.channel || 'YouTube';
      }
      segments = customSegments.slice(0, 36).map((s, i) => ({
        idx: i + 1,
        start: Number(s.start) || i * 6,
        end: Number(s.end) || (i + 1) * 6,
        text: String(s.text || '').trim(),
        vi: String(s.vi || '').trim(),
        keywords: Array.isArray(s.keywords) ? s.keywords : [],
      })).filter((s) => s.text);
    }

    const ai = await enrichWithAI(title || 'English Video', segments, env, classId);
    const enriched = ai?.parsed || null;

    if (enriched && Array.isArray(enriched.translations)) {
      segments = segments.map((s, i) => ({
        ...s,
        vi: s.vi || String(enriched.translations[i] || '').trim(),
      }));
    }

    const quiz = Array.isArray(enriched?.quiz)
      ? enriched.quiz
          .filter((q) => q && q.q && Array.isArray(q.options) && q.options.length >= 2)
          .slice(0, 5)
          .map((q) => ({
            q: String(q.q).trim(),
            options: q.options.slice(0, 4).map((o) => String(o).trim()),
            answer: Math.max(0, Math.min(q.options.length - 1, Number(q.answer) || 0)),
            segIdx: Math.max(0, Math.min(segments.length - 1, Number(q.segIdx) || 0)),
            explain: String(q.explain || '').trim(),
          }))
      : [];

    const lesson = {
      id: `dict-custom-${Date.now()}`,
      title: title || `YouTube (${videoId})`,
      titleVi: String(enriched?.titleVi || '').trim() || `Video tự nhập · ${segments.length} câu`,
      channel: channel || (videoId ? 'YouTube' : 'IELTS Audio tự thêm'),
      topic: String(payload?.topic || enriched?.topic || 'Tự thêm').trim(),
      level: ['5.5', '6.5+', '7.5+'].includes(payload?.level) ? payload.level : (['5.5', '6.5+', '7.5+'].includes(enriched?.level) ? enriched.level : '6.5+'),
      cefr: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].includes(enriched?.cefr) ? enriched.cefr : 'B2',
      accent: enriched?.accent === 'UK' ? 'UK' : 'US',
      duration: fmtDur(durationSec) || `${segments.length} câu`,
      sourceType: videoId ? 'youtube' : 'tts',
      videoId: videoId || '',
      isCustom: true,
      desc: `Video tự thêm (${segments.length} câu) — tự động chia câu, dịch Việt & tạo Quiz bằng AI.`,
      segments,
      quiz,
    };

    return jsonResponse(
      {
        ok: true,
        lesson,
        aiEngine: ai?.engine || 'none',
      },
      200,
      origin,
      url,
      allowed
    );
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err?.message || 'Lỗi xử lý video YouTube.' },
      500,
      origin,
      url,
      allowed
    );
  }
}
