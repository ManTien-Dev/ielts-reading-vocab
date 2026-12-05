/**
 * Totoro IELTS Master — Free STT Proxy (Cloudflare Pages Function)
 * Endpoint: POST /api/transcribe (multipart/form-data: `file`, `mode`: "word" | "speaking" | "align")
 *
 * Layer 1 (default): Groq Whisper (`whisper-large-v3` with word/segment timestamps + multi-key rotation)
 * Layer 2 (Cloudflare Workers AI via binding `env.AI`):
 *   - Speaking/Align: `@cf/deepgram/nova-3` (true word-level timestamps + per-word confidence)
 *     -> automatic fallback to `@cf/openai/whisper-large-v3-turbo` (10,000 free Neurons/day, segment + VTT timestamps)
 *   - Optional env flag `PREFER_CF_NOVA3=1` (or form `engine=nova3` / `engine=cf`) routes Speaking directly to
 *     Cloudflare Deepgram Nova-3 first, then Groq Whisper / Cloudflare Whisper V3 Turbo fallback.
 */

const ALLOWED_STATIC = [
  'https://totoro-ieltsmaster.pages.dev',
  'https://mantien-dev.github.io',
  'http://localhost',
  'http://127.0.0.1',
];

const VERBATIM_PROMPT =
  'Um, well, I I think, uh, the the main reason is... I mean, it is, like, really useful, you know. So, er, I went, I went there last year.';

const WORD_CONTEXT_PROMPT =
  'Clear English vocabulary word pronunciation spoken aloud.';

const MAX_AUDIO_BYTES = 12 * 1024 * 1024; // 12 MB safety cap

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

function parseKeyList(multiStr, singleStr) {
  const multi = String(multiStr || '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
  const single = String(singleStr || '').trim();
  if (single && !multi.includes(single)) multi.unshift(single);
  return multi;
}

function isClass2Request(classId) {
  const c = String(classId || '').trim().toLowerCase();
  return c === 'lop_gv2' || c === 'class2';
}

function getGroqKeys(env, classId) {
  if (isClass2Request(classId)) {
    const c2 = parseKeyList(env.GROQ_API_KEYS_CLASS2, env.GROQ_API_KEY_CLASS2);
    const hasC2Gemini = parseKeyList(env.GEMINI_API_KEYS_CLASS2, env.GEMINI_API_KEY_CLASS2).length > 0;
    if (c2.length || hasC2Gemini || String(env.STRICT_CLASS2_KEYS || '') === '1') {
      return c2;
    }
  }
  return parseKeyList(env.GROQ_API_KEYS, env.GROQ_API_KEY);
}

async function callGroq(audioBlob, filename, model, useVerbose, prompt, apiKey) {
  const fd = new FormData();
  fd.append('file', audioBlob, filename);
  fd.append('model', model);
  fd.append('language', 'en');
  fd.append('temperature', '0');
  if (prompt) fd.append('prompt', prompt);
  if (useVerbose) {
    fd.append('response_format', 'verbose_json');
    fd.append('timestamp_granularities[]', 'word');
    fd.append('timestamp_granularities[]', 'segment');
  } else {
    fd.append('response_format', 'json');
  }

  const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: fd,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const err = new Error(`Groq HTTP ${res.status}: ${errText.slice(0, 200)}`);
    err.status = res.status;
    throw err;
  }

  const data = await res.json();
  const segments = (Array.isArray(data.segments) ? data.segments : []).map((s) => ({
    start: +Number(s.start || 0).toFixed(2),
    end: +Number(s.end || 0).toFixed(2),
    text: String(s.text || '').trim(),
    avgLogprob: +Number(s.avg_logprob || 0).toFixed(3),
    noSpeechProb: +Number(s.no_speech_prob || 0).toFixed(3),
  }));

  const rawWords = (Array.isArray(data.words) ? data.words : [])
    .map((w) => {
      const s = Number(w.start);
      const e = Number(w.end);
      const word = String(w.word || '').trim();
      if (!word || !Number.isFinite(s) || !Number.isFinite(e)) return null;
      const item = { w: word, s: +s.toFixed(2), e: +Math.max(s, e).toFixed(2) };
      // Attach approximate confidence from enclosing Whisper segment logprob if available
      if (segments.length) {
        const mid = (s + e) / 2;
        const seg = segments.find((sg) => mid >= sg.start - 0.12 && mid <= sg.end + 0.12);
        if (seg && Number.isFinite(seg.avgLogprob) && seg.avgLogprob < 0) {
          item.c = +Math.min(1, Math.max(0.05, Math.exp(seg.avgLogprob))).toFixed(2);
        }
      }
      return item;
    })
    .filter(Boolean);

  const words = rawWords.length ? rawWords : deriveWordsFromSegments(segments);
  const granularity = rawWords.length ? 'word' : (segments.length ? 'segment' : 'text');

  return {
    ok: true,
    engine: `groq:${model}`,
    granularity,
    text: String(data.text || '').trim(),
    words,
    segments,
    lowConfWords: extractLowConfidenceWords(words),
  };
}

export function parseVttTimestamp(ts) {
  const parts = String(ts || '').trim().replace(',', '.').split(':');
  if (parts.length === 3) {
    return Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2]);
  }
  if (parts.length === 2) {
    return Number(parts[0]) * 60 + Number(parts[1]);
  }
  return NaN;
}

export function parseVttSegments(vttText) {
  const raw = String(vttText || '').replace(/\r\n/g, '\n');
  if (!raw.includes('-->')) return [];
  const blocks = raw.split(/\n{2,}/);
  const segs = [];
  for (const blk of blocks) {
    const lines = blk.split('\n').map((l) => l.trim()).filter(Boolean);
    const arrowIdx = lines.findIndex((l) => l.includes('-->'));
    if (arrowIdx < 0) continue;
    const m = lines[arrowIdx].match(/([\d:.,]+)\s*-->\s*([\d:.,]+)/);
    if (!m) continue;
    const start = parseVttTimestamp(m[1]);
    const end = parseVttTimestamp(m[2]);
    const text = lines.slice(arrowIdx + 1).join(' ').replace(/<[^>]+>/g, '').trim();
    if (text && Number.isFinite(start) && Number.isFinite(end)) {
      segs.push({
        start: +start.toFixed(2),
        end: +Math.max(start, end).toFixed(2),
        text,
      });
    }
  }
  return segs;
}

export function deriveWordsFromSegments(segments) {
  const words = [];
  for (const seg of Array.isArray(segments) ? segments : []) {
    const start = Number(seg?.start);
    const end = Number(seg?.end);
    const tokens = String(seg?.text || '').trim().split(/\s+/).filter(Boolean);
    if (!tokens.length || !Number.isFinite(start) || !Number.isFinite(end)) continue;
    const dur = Math.max(0.15, end - start);
    const weights = tokens.map((t) => Math.max(2, t.replace(/[^a-z0-9]/gi, '').length));
    const totalW = weights.reduce((a, b) => a + b, 0) || tokens.length;
    let cursor = start;
    for (let i = 0; i < tokens.length; i++) {
      const slice = (dur * weights[i]) / totalW;
      const wStart = cursor;
      const wEnd = i === tokens.length - 1 ? Math.max(end, wStart + 0.05) : cursor + slice;
      words.push({
        w: tokens[i],
        s: +wStart.toFixed(2),
        e: +wEnd.toFixed(2),
        est: true,
      });
      cursor = wEnd;
    }
  }
  return words;
}

export function buildSegmentsFromWords(words) {
  const segs = [];
  let cur = null;
  for (let i = 0; i < (Array.isArray(words) ? words.length : 0); i++) {
    const w = words[i];
    if (!cur) {
      cur = { start: w.s, end: w.e, parts: [w.w] };
    } else {
      const gap = w.s - cur.end;
      const prevTxt = cur.parts[cur.parts.length - 1] || '';
      const endsSentence = /[.?!]$/.test(prevTxt);
      if (endsSentence || gap >= 0.65 || cur.parts.length >= 18) {
        segs.push({ start: +cur.start.toFixed(2), end: +cur.end.toFixed(2), text: cur.parts.join(' ') });
        cur = { start: w.s, end: w.e, parts: [w.w] };
      } else {
        cur.parts.push(w.w);
        cur.end = Math.max(cur.end, w.e);
      }
    }
  }
  if (cur && cur.parts.length) {
    segs.push({ start: +cur.start.toFixed(2), end: +cur.end.toFixed(2), text: cur.parts.join(' ') });
  }
  return segs;
}

export function extractLowConfidenceWords(words, threshold = 0.72) {
  const out = [];
  for (const item of Array.isArray(words) ? words : []) {
    if (typeof item?.c === 'number' && Number.isFinite(item.c) && item.c < threshold) {
      const clean = String(item.w || '').replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '');
      if (clean.length < 2) continue;
      out.push({ w: item.w, s: item.s, e: item.e, c: item.c });
      if (out.length >= 16) break;
    }
  }
  return out;
}

export function parseNova3Response(out) {
  const alt = out?.results?.channels?.[0]?.alternatives?.[0] || null;
  const rawWordsArr = Array.isArray(alt?.words)
    ? alt.words
    : (Array.isArray(out?.words) ? out.words : []);
  const words = rawWordsArr
    .map((w) => {
      const token = String(w.punctuated_word || w.word || '').trim();
      const s = Number(w.start);
      const e = Number(w.end);
      if (!token || !Number.isFinite(s) || !Number.isFinite(e)) return null;
      const item = { w: token, s: +s.toFixed(2), e: +Math.max(s, e).toFixed(2) };
      if (w.confidence != null && Number.isFinite(Number(w.confidence))) {
        item.c = +Math.min(1, Math.max(0, Number(w.confidence))).toFixed(2);
      }
      return item;
    })
    .filter(Boolean);

  const text = String(alt?.transcript || out?.text || words.map((x) => x.w).join(' ')).trim();
  const segments = buildSegmentsFromWords(words);
  return {
    ok: true,
    engine: 'cloudflare:deepgram-nova-3',
    granularity: words.length ? 'word' : 'text',
    text,
    words,
    segments,
    lowConfWords: extractLowConfidenceWords(words),
  };
}

export function parseWhisperTurboResponse(out) {
  const text = String(out?.text || '').trim();
  let segments = (Array.isArray(out?.segments) ? out.segments : [])
    .map((s) => ({
      start: +Number(s.start || 0).toFixed(2),
      end: +Number(s.end || 0).toFixed(2),
      text: String(s.text || '').trim(),
    }))
    .filter((s) => s.text && Number.isFinite(s.start) && Number.isFinite(s.end));

  if (!segments.length && out?.vtt) {
    segments = parseVttSegments(out.vtt);
  }

  const rawWords = (Array.isArray(out?.words) ? out.words : [])
    .map((w) => ({
      w: String(w.word || '').trim(),
      s: +Number(w.start).toFixed(2),
      e: +Math.max(Number(w.start), Number(w.end)).toFixed(2),
    }))
    .filter((w) => w.w && Number.isFinite(w.s) && Number.isFinite(w.e));

  const words = rawWords.length ? rawWords : deriveWordsFromSegments(segments);
  const granularity = rawWords.length ? 'word' : (segments.length ? 'segment' : 'text');

  return {
    ok: true,
    engine: 'cloudflare:whisper-large-v3-turbo',
    granularity,
    text: text || segments.map((s) => s.text).join(' ').trim(),
    words,
    segments,
    lowConfWords: [],
  };
}

async function callCloudflareNova3(audioBuffer, mime, env) {
  if (!env.AI || typeof env.AI.run !== 'function') {
    throw new Error('Workers AI binding (AI) is not configured');
  }
  const cleanMime = String(mime || 'audio/wav').split(';')[0].trim() || 'audio/wav';
  const out = await env.AI.run('@cf/deepgram/nova-3', {
    audio: {
      body: new Uint8Array(audioBuffer),
      contentType: cleanMime,
    },
    language: 'en',
    smart_format: true,
    punctuate: true,
  });
  const parsed = parseNova3Response(out);
  if (!parsed.text && !parsed.words.length) {
    throw new Error('Deepgram Nova-3 returned empty transcript');
  }
  return parsed;
}

async function callCloudflareWhisperTurbo(audioBuffer, env) {
  if (!env.AI || typeof env.AI.run !== 'function') {
    throw new Error('Workers AI binding (AI) is not configured');
  }
  const bytes = new Uint8Array(audioBuffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  const audioB64 = btoa(binary);

  const out = await env.AI.run('@cf/openai/whisper-large-v3-turbo', {
    audio: audioB64,
    task: 'transcribe',
    language: 'en',
    vad_filter: true,
  });

  return parseWhisperTurboResponse(out);
}

async function callCloudflareAI(audioBuffer, mime, env, preferNova3 = false) {
  if (preferNova3) {
    try {
      return await callCloudflareNova3(audioBuffer, mime, env);
    } catch (_) {
      // Fall through cleanly to free-tier Whisper Large V3 Turbo
    }
  }
  return await callCloudflareWhisperTurbo(audioBuffer, env);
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
    const form = await request.formData();
    const file = form.get('file');
    if (!file || typeof file.arrayBuffer !== 'function') {
      return jsonResponse({ ok: false, error: 'Missing audio file' }, 400, origin, url, allowed);
    }
    if (file.size === 0 || file.size > MAX_AUDIO_BYTES) {
      return jsonResponse(
        { ok: false, error: 'Audio file is empty or exceeds 12 MB limit' },
        400,
        origin,
        url,
        allowed
      );
    }

    const t0 = Date.now();
    const mode = String(form.get('mode') || 'word').toLowerCase();
    const enginePref = String(form.get('engine') || 'auto').toLowerCase();
    const classId = String(form.get('classId') || '').trim().toLowerCase();
    const isSpeaking = mode === 'speaking';
    const isAlign = mode === 'align';
    const useVerbose = isSpeaking || isAlign;
    // Use full `whisper-large-v3` by default for BOTH single words & speaking:
    // far more accurate on quiet voices, short isolated words, and non-native accents than turbo!
    const model = (enginePref === 'turbo' || isAlign) ? 'whisper-large-v3-turbo' : 'whisper-large-v3';
    // Never inject target answer or artificial word prompt for `word` or `align` mode (prevents silence hallucinations)
    const prompt = isSpeaking ? VERBATIM_PROMPT : '';

    const audioBuffer = await file.arrayBuffer();
    const mime = file.type || 'audio/webm';
    const ext = /mp4|m4a|aac/i.test(mime)
      ? 'm4a'
      : /ogg/i.test(mime)
        ? 'ogg'
        : /wav/i.test(mime)
          ? 'wav'
          : /mpeg|mp3/i.test(mime)
            ? 'mp3'
            : 'webm';
    const filename = `speech.${ext}`;
    const audioBlob = new Blob([audioBuffer], { type: mime });

    // Optional explicit Cloudflare Workers AI modes (`nova3`, `cf`, `cf-whisper`)
    if ((enginePref === 'cf' || enginePref === 'nova3' || enginePref === 'cf-whisper') && env.AI) {
      const preferNova3 = enginePref === 'nova3' || (enginePref === 'cf' && useVerbose);
      const cfResult = await callCloudflareAI(audioBuffer, mime, env, preferNova3);
      cfResult.latencyMs = Date.now() - t0;
      return jsonResponse(cfResult, 200, origin, url, allowed);
    }

    let lastErr = null;

    // Optional Layer 0: Cloudflare Deepgram Nova-3 primary for Speaking when PREFER_CF_NOVA3=1
    if (String(env.PREFER_CF_NOVA3 || '').trim() === '1' && useVerbose && env.AI) {
      try {
        const novaResult = await callCloudflareNova3(audioBuffer, mime, env);
        novaResult.latencyMs = Date.now() - t0;
        return jsonResponse(novaResult, 200, origin, url, allowed);
      } catch (novaErr) {
        lastErr = novaErr;
      }
    }

    // Layer 1: Groq Whisper with per-class multi-key rotation on 429/503
    const keys = getGroqKeys(env, classId);
    for (const key of keys) {
      try {
        const result = await callGroq(audioBlob, filename, model, useVerbose, prompt, key);
        result.latencyMs = Date.now() - t0;
        return jsonResponse(result, 200, origin, url, allowed);
      } catch (err) {
        lastErr = err;
        if (err.status !== 429 && err.status !== 503) break;
      }
    }

    // Layer 2: Automatic fallback to Cloudflare Workers AI
    // (Speaking/Align tries @cf/deepgram/nova-3 first for exact word timestamps + confidence,
    //  then falls back to free-tier @cf/openai/whisper-large-v3-turbo with segment/VTT alignment)
    if (env.AI) {
      try {
        const cfResult = await callCloudflareAI(audioBuffer, mime, env, useVerbose);
        cfResult.latencyMs = Date.now() - t0;
        return jsonResponse(cfResult, 200, origin, url, allowed);
      } catch (cfErr) {
        lastErr = cfErr;
      }
    }

    return jsonResponse(
      { ok: false, error: lastErr?.message || 'STT provider unavailable' },
      502,
      origin,
      url,
      allowed
    );
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err?.message || 'Internal error' },
      500,
      origin,
      url,
      allowed
    );
  }
}
