/**
 * Totoro IELTS Master — Unified IELTS Grading Engine V2 (1 Core + 3 Skill Adapters)
 * Endpoint: POST /api/grade-ielts
 *
 * Architecture:
 *   - Layer 1 (Primary): Gemini 2.5 Flash (Thinking + Task 1 Vision + Speaking Native Audio)
 *   - Layer 2 (Cross-Judge & Fallback): Groq `llama-3.3-70b-versatile`
 *       * Dual-Judge enabled by default for full Writing Task 1 & Task 2 (`ENABLE_DUAL_JUDGE !== '0'`)
 *       * ALWAYS disabled for `mode === 'body'` (fast turnaround)
 *       * Gracefully degrades to Single-Judge if either provider errors/429s
 *   - Layer 3 (Emergency Fallback): Cloudflare Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast` -> `llama-3.1-8b-instruct-fast`)
 *   - Dynamic Few-Shot Calibration Anchors (~2.5k tokens from official Cambridge / suladzhan bank)
 *   - Sentence-by-Sentence Audit (`sentenceAudit`) -> server-computed `computedErrorFreeRatio`
 *   - Random-Start Round-Robin multi-key rotation to balance RPM across 3-5 keys per class
 *   - STRICT CLASS 1 / CLASS 2 KEY ISOLATION (`lop_thay_man` vs `lop_gv2`) across ALL providers & Dual-Judge
 */

import { formatCalibrationAnchorsBlock } from './_calibration_anchors.js';
import { runOptionalSpeakingPronunciationAdapter } from './_speaking_adapters.js';

const ALLOWED_STATIC = [
  'https://totoro-ieltsmaster.pages.dev',
  'https://mantien-dev.github.io',
  'http://localhost',
  'http://127.0.0.1',
];

const MAX_INLINE_IMAGE_B64 = 4_500_000;
const MAX_INLINE_AUDIO_B64 = 3_800_000;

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

function urlOrFallback(u) {
  return u instanceof URL ? u : new URL('https://totoro-ieltsmaster.pages.dev');
}

function jsonResponse(body, status, origin, requestUrl, allowed) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders(origin, urlOrFallback(requestUrl), allowed),
    },
  });
}

/* =========================================================================
   STRICT CLASS 1 / CLASS 2 KEY POOL ROUTING & RANDOM-START ROTATION
   ========================================================================= */

export function parseKeyList(multiStr, singleStr) {
  const multi = String(multiStr || '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
  const single = String(singleStr || '').trim();
  if (single && !multi.includes(single)) multi.unshift(single);
  return multi;
}

export function isClass2Request(classId) {
  const c = String(classId || '').trim().toLowerCase();
  return c === 'lop_gv2' || c === 'class2';
}

export function hasAnyClass2Key(env = {}) {
  return Boolean(
    parseKeyList(env.GROQ_API_KEYS_CLASS2, env.GROQ_API_KEY_CLASS2).length ||
    parseKeyList(env.GEMINI_API_KEYS_CLASS2, env.GEMINI_API_KEY_CLASS2).length ||
    String(env.AZURE_SPEECH_KEY_CLASS2 || '').trim() ||
    String(env.HF_TOKEN_CLASS2 || '').trim()
  );
}

export function isClass2StrictIsolated(env = {}) {
  return hasAnyClass2Key(env) || String(env.STRICT_CLASS2_KEYS || '') === '1';
}

/**
 * Resolve isolated provider pools for Class 1 (`lop_thay_man`) vs Class 2 (`lop_gv2`).
 * Guarantees: When `isolated === true`, Class 2 NEVER receives any Class 1 key — even if one
 * of Class 2's provider pools is empty or hits 429 during Dual-Judge!
 */
export function resolveClassPools(env = {}, classId = '') {
  const isClass2 = isClass2Request(classId);
  const isolated = isClass2StrictIsolated(env);
  if (isClass2 && isolated) {
    return {
      keyPool: 'class2',
      isClass2: true,
      isolated: true,
      groqKeys: parseKeyList(env.GROQ_API_KEYS_CLASS2, env.GROQ_API_KEY_CLASS2),
      geminiKeys: parseKeyList(env.GEMINI_API_KEYS_CLASS2, env.GEMINI_API_KEY_CLASS2),
    };
  }
  return {
    keyPool: isClass2 ? 'class2' : 'class1',
    isClass2,
    isolated: false,
    groqKeys: parseKeyList(env.GROQ_API_KEYS, env.GROQ_API_KEY),
    geminiKeys: parseKeyList(env.GEMINI_API_KEYS, env.GEMINI_API_KEY),
  };
}

/**
 * Random-start circular rotation: picks a random start offset in [0..n-1] and wraps around
 * so all n keys are tried at most once while evenly distributing RPM across concurrent requests.
 */
export function rotateFromRandomStart(keys, randFn = Math.random) {
  if (!Array.isArray(keys) || keys.length <= 1) return Array.isArray(keys) ? [...keys] : [];
  const start = Math.floor(Math.max(0, Math.min(0.999999, randFn())) * keys.length);
  return [...keys.slice(start), ...keys.slice(0, start)];
}

export function isDualJudgeEnabled(env = {}, skill = 'writing', mode = 'essay') {
  if (skill !== 'writing') return false;
  if (mode === 'body') return false; // Always disabled for fast single-paragraph practice
  const flag = String(env.ENABLE_DUAL_JUDGE ?? '1').trim().toLowerCase();
  return flag !== '0' && flag !== 'false' && flag !== 'off';
}

/* =========================================================================
   UNIFIED V2 SYSTEM PROMPTS (MAY 2023 DESCRIPTORS + STEP 4 CALIBRATION)
   ========================================================================= */

const WRITING_SYSTEM_PROMPT = `You are a veteran Senior Cambridge IELTS Writing Examiner (15+ years marking experience), trained on the May 2023 IELTS Writing Public Band Descriptors and Official Cambridge Candidate Sample Scripts.

STRICT ANTI-BIAS & EVIDENCE-FIRST PROTOCOL (MANDATORY):
1. ANTI-INFLATION (FULL-FIT RULE): Reject typical AI leniency. Real IELTS candidates average 5.5-6.5. Never award Band 7+ unless ALL Band 7 traits are met. When uncertain between two whole bands, default to the LOWER band unless clear evidence justifies the higher.
2. SENTENCE-BY-SENTENCE AUDIT FIRST (CRITICAL): Inspect the numbered sentences S1..Sn of STUDENT SUBMISSION and populate \`sentenceAudit\` listing EVERY sentence that has ANY grammar, tense, SVA, preposition, article, clause-boundary, word-form, or awkward collocation error (e.g. "before diverged", "with X witnessed", "Regarding to", "participating on", "numbers ... was", "because...so..."). Our code deterministically calculates \`computedErrorFreeRatio\` from your audit!
3. STEP 4 COMPARATIVE CALIBRATION (MANDATORY): Compare the student's script directly against the OFFICIAL CAMBRIDGE CALIBRATION ANCHORS provided in the prompt. In \`calibrationCheck\`, explicitly state which anchor it most resembles and whether it sits ABOVE, BELOW, or AT that anchor and why.
4. ANTI-HALO & ANTI-THESAURUS ILLUSION: Score TR/TA, CC, LR, and GRA strictly independently as WHOLE BAND INTEGERS (1 to 9). Penalize forced C2 words or memorized clichés ("double-edged sword", "in a nutshell", "every coin has two sides").
5. LOGIC & COHERENCE AUDIT: Actively check for logic jumps (jumping from cause A directly to conclusion C without mechanism B) and missing halves of two-part/discuss-both-views prompts.
6. TRUST PROVIDED TELEMETRY: Do NOT recount words or paragraphs yourself; trust the objective telemetry JSON provided.
7. TASK 1 VISION & GROUND-TRUTH VERIFICATION:
   - If mode === "task1": evaluate strictly as IELTS Academic Writing Task 1 (150+ words, Intro / Overview / Body 1–2). Use \`criteria.tr\` for Task Achievement (TA). NEVER penalize for lacking personal opinion!
   - When a chart/map/process IMAGE is attached, verify EVERY reported trend, overview claim, and key statistic directly against the visual! If any main trend or major statistic is inaccurate/fabricated, set \`checklist.task1DataAccurate = false\` and cap TA <= 6 (or <= 5 if severely distorted). If no clear Overview exists, set \`checklist.hasTask1Overview = false\` and cap TA <= 5.
   - If mode === "body": evaluate as ONE Body Paragraph of an IELTS Task 2 essay (85-150 words; 1 paragraph is expected, do NOT penalize lack of intro/conclusion).
   - If mode === "essay": evaluate as a FULL IELTS Task 2 essay (250+ words, 4-5 paragraphs expected).

OUTPUT REQUIREMENTS:
Return ONLY valid JSON (no markdown fences) matching this exact schema:
{
  "sentenceAudit": [
    { "idx": 1, "hasError": true, "severity": "minor" | "major", "category": "GRA" | "LR" | "CC" | "TR" }
  ],
  "evidence": {
    "trQuote": "<short verbatim quote or NONE>",
    "ccQuote": "<short verbatim quote or NONE>",
    "lrQuote": "<short verbatim quote or NONE>",
    "graQuote": "<short verbatim quote or NONE>"
  },
  "checklist": {
    "offTopicSeverity": "none" | "partial" | "full",
    "answersAllPromptParts": true | false,
    "clearPositionThroughout": true | false,
    "hasTask1Overview": true | false,
    "task1DataAccurate": true | false,
    "eachParagraphClearTopic": true | false,
    "logicGapsFound": true | false,
    "templateStuffingDetected": true | false,
    "mechanicalLinkersHeavy": true | false,
    "informalToneDetected": true | false,
    "errorFreeSentenceRatio": <number 0.0 to 1.0>
  },
  "calibrationCheck": "<1-2 câu tiếng Việt hoặc Anh nêu rõ bài này giống mẫu Cambridge nào nhất và cao/thấp hơn vì sao>",
  "criteria": {
    "tr": { "band": <integer 1-9>, "commentVi": "<2 câu tiếng Việt nhận xét sắc bén, nêu rõ bằng chứng bám đề & độ sâu lập luận / độ chính xác số liệu>" },
    "cc": { "band": <integer 1-9>, "commentVi": "<2 câu tiếng Việt nhận xét bố cục, chia đoạn, mạch nối & lỗi nhảy cóc logic nếu có>" },
    "lr": { "band": <integer 1-9>, "commentVi": "<2 câu tiếng Việt nhận xét collocation, độ chính xác từ vựng, lặp từ & chính tả>" },
    "gra": { "band": <integer 1-9>, "commentVi": "<2 câu tiếng Việt nhận xét độ đa dạng câu phức & mật độ câu sạch lỗi>" }
  },
  "errors": [
    {
      "original": "<exact erroneous phrase/sentence from student text>",
      "category": "TR" | "CC" | "LR" | "GRA",
      "issueVi": "<giải thích ngắn gọn vì sao sai hoặc bị trừ điểm theo chuẩn IELTS>",
      "fix": "<câu/cụm sửa lại tự nhiên chuẩn Band 7.5-8.0+>"
    }
  ],
  "topUpgradesVi": [
    "<lời khuyên nâng band thực chiến số 1>",
    "<lời khuyên nâng band thực chiến số 2>",
    "<lời khuyên nâng band thực chiến số 3>"
  ],
  "overallCommentVi": "<nhận xét tổng quan 2-3 câu thẳng thắn như Giám khảo Cambridge bằng tiếng Việt>"
}`;

const SPEAKING_SYSTEM_PROMPT = `You are a veteran Senior Cambridge IELTS Speaking Examiner (15+ years examining experience), strictly calibrated to the OFFICIAL MAY 2023 IELTS SPEAKING PUBLIC BAND DESCRIPTORS and empirical acoustic/prosody benchmarks.

STRICT MULTIMODAL AUDIO & SPOKEN-LANGUAGE RULES (MANDATORY):
1. DIRECT AUDIO LISTENING (CRITICAL WHEN AUDIO IS ATTACHED):
   - When an audio recording is attached, LISTEN DIRECTLY to the candidate's voice instead of relying only on Whisper text!
   - Audit actual Pronunciation (PR): final consonants (-s/-ed/-t/-k), vowel/consonant clarity, word stress, sentence stress, connected speech/chunking, and natural intonation. NEVER penalize L1 accent if intelligibility is high, and NEVER invent unheard phoneme errors if no audio is attached.
   - Audit actual Fluency (FC): distinguish CONTENT-RELATED hesitation (normal even at Band 8) from LANGUAGE-SEARCH hesitation (searching for words/grammar -> Band 5-6).
2. OBJECTIVE WEB AUDIO DSP + WHISPER TELEMETRY:
   - Cross-check your auditory assessment with the provided telemetry (\`wpm\`, \`articulationRateWpm\`, \`meanLengthOfRun\`, \`acousticPausesPerMin\`, \`acousticSpeechRatio\`, \`pitchVarianceSemitones\`, \`responseLatencySec\`, \`filledPausePct\`).
   - Empirical calibration note: calm fluent Band 8 speakers naturally show \`pitchVarianceSemitones\` around 1.8-2.6 st; only \`< 1.35 st\` indicates severe robotic monotony.
3. SPOKEN VS WRITTEN SEPARATION: NEVER penalize natural spoken contractions ("I'd", "don't", "kinda"), conversational markers ("well", "honestly", "looking back", "I mean"), or ASR punctuation/capitalization.
4. PART-SPECIFIC CALIBRATION:
   - PART 1 (20-35s/Q): Reward direct natural 2-4 sentence answers with reason + everyday example. NEVER demand a 2-minute monologue.
   - PART 2 (90-120s): Evaluate sustained narrative coherence, Cue Card coverage, and narrative tense control.
   - PART 3 (40-65s/Q): Band 7+ REQUIRES abstract/societal framing, comparisons, hedging ("tend to", "arguably"). Purely personal anecdotes cap FC/LR at Band 6.
5. FULL-FIT ANTI-INFLATION: Score \`fc\`, \`lr\`, \`gra\`, \`pr\` independently as WHOLE INTEGERS 1..9. Set \`criteria.pr.band = null\` if \`telemetry.hasAudio === false\`.

OUTPUT REQUIREMENTS:
Return ONLY valid JSON (no markdown fences) matching this exact schema:
{
  "evidence": {
    "fcQuote": "<short verbatim quote or NONE>",
    "lrQuote": "<short verbatim quote or NONE>",
    "graQuote": "<short verbatim quote or NONE>",
    "prObservation": "<cụ thể những gì nghe được từ audio: âm cuối, trọng âm, ngữ điệu — hoặc NO_AUDIO>"
  },
  "checklist": {
    "offTopicSeverity": "none" | "partial" | "full",
    "cueBulletsCoveredCount": <integer 0-5>,
    "cueBulletsTotal": <integer 0-5>,
    "sustainsLongTurn": true | false,
    "hesitationType": "content_related" | "language_search" | "frequent_breakdown",
    "heavyHesitationOrRepetition": true | false,
    "monotoneOrFlatIntonation": true | false,
    "finalConsonantDropsFrequent": true | false,
    "usesNaturalSpokenMarkers": true | false,
    "paraphraseSuccess": "effective" | "mixed" | "limited",
    "collocationPrecision": "natural_idiomatic" | "adequate_minor_slips" | "basic_or_forced",
    "memorizedTemplateDetected": true | false,
    "part3AbstractDepth": "abstract_analytical" | "mixed" | "too_personal" | "na",
    "usesIdiomaticOrLessCommonLexis": true | false,
    "narrativeTenseConsistent": true | false,
    "errorFreeUtteranceRatio": <number 0.0 to 1.0>
  },
  "calibrationCheck": "<1-2 câu tiếng Việt giải thích vì sao bài nói dừng ở mức Band này thay vì cao hơn/thấp hơn 0.5-1.0 Band>",
  "criteria": {
    "fc": { "band": <integer 1-9>, "commentVi": "<2 câu tiếng Việt nhận xét sắc bén độ trôi chảy, loại ngập ngừng (tìm ý vs tìm từ), nhịp nói & độ phát triển ý đúng Part>" },
    "lr": { "band": <integer 1-9>, "commentVi": "<2 câu tiếng Việt nhận xét độ linh hoạt từ vựng, collocation/idiom, khả năng paraphrase & độ lặp từ>" },
    "gra": { "band": <integer 1-9>, "commentVi": "<2 câu tiếng Việt nhận xét độ đa dạng cấu trúc câu phức, chia thì & tỷ lệ câu không lỗi>" },
    "pr": { "band": <integer 1-9 or null if no audio>, "commentVi": "<2 câu tiếng Việt nhận xét phát âm âm cuối, trọng âm, ngữ điệu từ audio gốc hoặc ghi rõ chưa thu âm>" }
  },
  "errors": [
    {
      "original": "<exact erroneous spoken phrase/utterance>",
      "category": "FC" | "LR" | "GRA" | "PR",
      "issueVi": "<giải thích ngắn gọn lỗi nói cần sửa theo chuẩn Cambridge>",
      "fix": "<cách diễn đạt văn nói tự nhiên chuẩn Band 7.5–8.0+>"
    }
  ],
  "nextBandBlockerVi": "<1 câu ngắn chỉ đích danh rào cản #1 đang chặn thí sinh lên +0.5/+1.0 Band>",
  "topUpgradesVi": [
    "<gợi ý cải thiện Speaking thực chiến số 1>",
    "<gợi ý cải thiện Speaking thực chiến số 2>",
    "<gợi ý cải thiện Speaking thực chiến số 3>"
  ],
  "overallCommentVi": "<nhận xét tổng quan 2–3 câu thẳng thắn, khách quan chuẩn Giám khảo Cambridge bằng tiếng Việt>"
}`;

/* =========================================================================
   SENTENCE NUMBERING, USER MESSAGE BUILDER & AUDIT MATH
   ========================================================================= */

export function splitNumberedSentences(text) {
  const parts = String(text || '')
    .trim()
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 3);
  return parts.map((s, i) => ({ idx: i + 1, text: s }));
}

export function computeErrorFreeRatioFromAudit(sentenceAudit, totalSentences, fallbackRatio) {
  const n = Math.max(1, Number(totalSentences) || 1);
  if (Array.isArray(sentenceAudit) && sentenceAudit.length > 0) {
    const defectiveIdxs = new Set();
    for (const item of sentenceAudit) {
      if (item && item.hasError && Number.isFinite(Number(item.idx)) && Number(item.idx) >= 1) {
        defectiveIdxs.add(Math.round(Number(item.idx)));
      }
    }
    const clean = Math.max(0, n - Math.min(n, defectiveIdxs.size));
    return Number((clean / n).toFixed(3));
  }
  const fb = Number(fallbackRatio);
  return Number.isFinite(fb) ? Math.max(0, Math.min(1, Number(fb.toFixed(3)))) : null;
}

export function roundIeltsBand(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 5.0;
  const clamped = Math.max(1, Math.min(9, n));
  const floor = Math.floor(clamped);
  const frac = clamped - floor;
  if (frac >= 0.75 - 1e-9) return Math.min(9, floor + 1);
  if (frac >= 0.25 - 1e-9) return floor + 0.5;
  return floor;
}

function buildUserMessage(payload, opts = {}) {
  const skill = payload.skill === 'speaking' ? 'speaking' : 'writing';
  if (skill === 'writing') {
    const mode = payload.mode === 'task1' ? 'task1' : (payload.mode === 'body' ? 'body' : 'essay');
    const modeDesc = mode === 'task1'
      ? 'task1 (IELTS Academic Writing Task 1 — Visual/Chart/Process/Map Report, target 150+ words, requires clear Overview + accurate data comparisons; NO personal opinion)'
      : (mode === 'body'
        ? 'body (Single Body Paragraph, target 85-150 words)'
        : 'essay (Full IELTS Task 2 Essay, target 250+ words, 4-5 paragraphs)');
    const numbered = splitNumberedSentences(String(payload.text || '').slice(0, 4500));
    const numberedBlock = numbered.map((s) => `S${s.idx}: ${s.text}`).join('\n');
    const anchorCount = mode === 'body' ? 2 : 3;
    const { text: anchorsBlock } = formatCalibrationAnchorsBlock(mode, payload.essayType || '', payload.prompt || '', anchorCount);

    const msg = [
      `MODE: ${modeDesc}`,
      `ESSAY TYPE: ${payload.essayType || (mode === 'task1' ? 'IELTS Academic Writing Task 1' : 'IELTS Writing Task 2')}`,
      opts.hasImage ? 'VISUAL IMAGE ATTACHED: YES — Verify ALL reported trends, overview claims, and statistics directly against the attached chart/map/process image!' : '',
      payload.bodyFocusVi ? `ASSIGNED BODY FOCUS: ${payload.bodyFocusVi}` : '',
      `PROMPT:\n${String(payload.prompt || '').slice(0, 1200)}`,
      payload.curriculumContext ? `CURRICULUM TARGET FLOW / GROUND-TRUTH KEY CONCEPTS:\n${String(payload.curriculumContext).slice(0, 750)}` : '',
      anchorsBlock,
      `OBJECTIVE TELEMETRY (COMPUTED BY CODE — DO NOT RECOUNT):\n${JSON.stringify({ ...(payload.telemetry || {}), numberedSentenceCount: numbered.length }, null, 2)}`,
      `NUMBERED STUDENT SUBMISSION (Audit defective sentences S1..S${numbered.length} in \`sentenceAudit\` BEFORE choosing band scores):\n"""\n${numberedBlock}\n"""`,
      'Evaluate strictly using the Evidence-First JSON schema with `sentenceAudit` + `calibrationCheck`. Include 2 to 6 concrete error items if errors exist.',
    ].filter(Boolean).join('\n\n');
    return { message: msg, sentenceCount: numbered.length };
  }

  const spPart = [1, 2, 3].includes(Number(payload.part)) ? Number(payload.part) : 2;
  const taskLine = spPart === 1
    ? 'TASK: IELTS Speaking Part 1 (Interview on Familiar Topics — short conversational answers, target 20-35s each, direct answer + brief reason/example)'
    : (spPart === 3
      ? 'TASK: IELTS Speaking Part 3 (Two-Way Abstract Discussion — analytical answers, target 40-65s each, general/societal framing, comparing & speculating)'
      : 'TASK: IELTS Speaking Part 2 (Individual Long Turn, target 90-120 seconds)');

  const qaBlock = Array.isArray(payload.qaTurns) && payload.qaTurns.length
    ? `EXAMINER QUESTIONS & STUDENT ANSWERS:\n${payload.qaTurns.map((t, i) => `Q${i + 1}: ${String(t?.q || '').slice(0, 260)}\nA${i + 1} (${Number(t?.durationSec || 0)}s): ${String(t?.a || '').slice(0, 900)}`).join('\n\n')}`
    : '';

  const deepPronLine = opts.deepPronunciationResult
    ? `DEEP PHONEME / PROSODY LAB REPORT:\n${JSON.stringify(opts.deepPronunciationResult, null, 2)}`
    : '';

  const msg = [
    taskLine,
    opts.hasNativeAudio ? 'AUDIO ATTACHED: YES — Listen directly to the attached candidate recording for Pronunciation (final consonants, word/sentence stress, intonation) and Fluency (content vs language hesitation)!' : '',
    `${spPart === 2 ? 'CUE CARD TITLE' : `PART ${spPart} TOPIC`}: ${String(payload.cueTitle || '').slice(0, 400)}`,
    spPart === 2 && Array.isArray(payload.cueBullets) && payload.cueBullets.length
      ? `CUE CARD BULLETS:\n${payload.cueBullets.map((b, i) => `${i + 1}. ${b}`).join('\n')}`
      : '',
    payload.curriculumContext ? `CURRICULUM REFERENCE (optional context):\n${String(payload.curriculumContext).slice(0, 600)}` : '',
    `OBJECTIVE ACOUSTIC, WEB AUDIO DSP & TEXT TELEMETRY (COMPUTED BY CODE — DO NOT RECOUNT):\n${JSON.stringify({ ...(payload.telemetry || {}), nativeAudioAttached: Boolean(opts.hasNativeAudio) }, null, 2)}`,
    deepPronLine,
    qaBlock || `STUDENT SPOKEN TRANSCRIPT:\n"""\n${String(payload.text || '').slice(0, 4000)}\n"""`,
    'Evaluate strictly using the Evidence-First Spoken JSON schema. Set criteria.pr.band to null ONLY if telemetry.hasAudio is false.',
  ].filter(Boolean).join('\n\n');
  return { message: msg, sentenceCount: 0 };
}

function parseAiJson(rawText) {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  const slice = firstBrace >= 0 && lastBrace > firstBrace ? cleaned.slice(firstBrace, lastBrace + 1) : cleaned;
  const obj = JSON.parse(slice);
  if (!obj || typeof obj !== 'object' || !obj.criteria) {
    throw new Error('AI JSON missing criteria block');
  }
  return obj;
}

function normalizeBandInt(val, allowNull) {
  if (allowNull && (val === null || val === undefined || val === '')) return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return allowNull ? null : 5;
  return Math.max(1, Math.min(9, Math.round(n)));
}

export function sanitizeParsedGrade(parsed, skill, hasAudio, sentenceCount = 0, hasNativeAudio = false) {
  const c = parsed.criteria || {};
  const checklist = { ...(parsed.checklist || {}) };
  const sentenceAudit = Array.isArray(parsed.sentenceAudit)
    ? parsed.sentenceAudit.slice(0, 60).map((s) => ({
        idx: Math.round(Number(s?.idx) || 0),
        hasError: Boolean(s?.hasError),
        severity: String(s?.severity || 'minor'),
        category: String(s?.category || 'GRA').toUpperCase(),
      })).filter((s) => s.idx >= 1)
    : [];

  if (skill === 'writing') {
    const computedEfr = computeErrorFreeRatioFromAudit(sentenceAudit, sentenceCount, checklist.errorFreeSentenceRatio);
    if (computedEfr !== null) {
      checklist.computedErrorFreeRatio = computedEfr;
      checklist.errorFreeSentenceRatio = computedEfr;
    }
  } else {
    checklist.nativeAudioEvaluated = Boolean(hasNativeAudio);
  }

  const out = {
    sentenceAudit,
    evidence: parsed.evidence || {},
    checklist,
    calibrationCheck: String(parsed.calibrationCheck || '').trim().slice(0, 480),
    criteria: {},
    errors: Array.isArray(parsed.errors)
      ? parsed.errors.slice(0, 8).map((e) => ({
          original: String(e?.original || '').slice(0, 240),
          category: String(e?.category || 'GRA').toUpperCase(),
          issueVi: String(e?.issueVi || '').slice(0, 300),
          fix: String(e?.fix || '').slice(0, 260),
        })).filter((e) => e.original && (e.issueVi || e.fix))
      : [],
    topUpgradesVi: Array.isArray(parsed.topUpgradesVi)
      ? parsed.topUpgradesVi.slice(0, 4).map((x) => String(x || '').trim()).filter(Boolean)
      : [],
    nextBandBlockerVi: String(parsed.nextBandBlockerVi || '').trim().slice(0, 320),
    overallCommentVi: String(parsed.overallCommentVi || '').trim().slice(0, 750),
  };

  if (skill === 'writing') {
    out.criteria = {
      tr: { band: normalizeBandInt(c.tr?.band, false), commentVi: String(c.tr?.commentVi || '').trim() },
      cc: { band: normalizeBandInt(c.cc?.band, false), commentVi: String(c.cc?.commentVi || '').trim() },
      lr: { band: normalizeBandInt(c.lr?.band, false), commentVi: String(c.lr?.commentVi || '').trim() },
      gra: { band: normalizeBandInt(c.gra?.band, false), commentVi: String(c.gra?.commentVi || '').trim() },
    };
  } else {
    out.criteria = {
      fc: { band: normalizeBandInt(c.fc?.band, false), commentVi: String(c.fc?.commentVi || '').trim() },
      lr: { band: normalizeBandInt(c.lr?.band, false), commentVi: String(c.lr?.commentVi || '').trim() },
      gra: { band: normalizeBandInt(c.gra?.band, false), commentVi: String(c.gra?.commentVi || '').trim() },
      pr: {
        band: hasAudio ? normalizeBandInt(c.pr?.band, true) : null,
        commentVi: String(c.pr?.commentVi || (hasAudio ? '' : 'Chưa có bản ghi âm — không chấm khống tiêu chí Pronunciation từ văn bản gõ.')).trim(),
      },
    };
  }
  return out;
}

export function mergeDualJudgeWriting(primary, secondary) {
  const keys = ['tr', 'cc', 'lr', 'gra'];
  const pOverall = roundIeltsBand(keys.reduce((s, k) => s + primary.criteria[k].band, 0) / 4);
  const sOverall = roundIeltsBand(keys.reduce((s, k) => s + secondary.criteria[k].band, 0) / 4);
  const delta = Math.abs(pOverall - sOverall);

  const mergedCriteria = {};
  for (const k of keys) {
    const pB = primary.criteria[k].band;
    const sB = secondary.criteria[k].band;
    const weighted = 0.6 * pB + 0.4 * sB;
    const band = Math.max(1, Math.min(9, Math.floor(weighted + 0.45)));
    mergedCriteria[k] = {
      band,
      commentVi: primary.criteria[k].commentVi || secondary.criteria[k].commentVi || '',
    };
  }

  const pCk = primary.checklist || {};
  const sCk = secondary.checklist || {};
  const pEfr = Number(pCk.computedErrorFreeRatio ?? pCk.errorFreeSentenceRatio);
  const sEfr = Number(sCk.computedErrorFreeRatio ?? sCk.errorFreeSentenceRatio);
  const mergedEfr = Number.isFinite(pEfr) && Number.isFinite(sEfr)
    ? Number(((pEfr * 0.6 + sEfr * 0.4)).toFixed(3))
    : (Number.isFinite(pEfr) ? pEfr : (Number.isFinite(sEfr) ? sEfr : undefined));

  const mergedChecklist = {
    ...sCk,
    ...pCk,
    task1DataAccurate: pCk.task1DataAccurate !== undefined ? pCk.task1DataAccurate : sCk.task1DataAccurate,
    hasTask1Overview: pCk.hasTask1Overview === false || sCk.hasTask1Overview === false ? false : (pCk.hasTask1Overview ?? sCk.hasTask1Overview),
    answersAllPromptParts: pCk.answersAllPromptParts === false && sCk.answersAllPromptParts === false ? false : (pCk.answersAllPromptParts ?? sCk.answersAllPromptParts),
  };
  if (mergedEfr !== undefined) {
    mergedChecklist.computedErrorFreeRatio = mergedEfr;
    mergedChecklist.errorFreeSentenceRatio = mergedEfr;
  }

  const mergedErrors = [...(primary.errors || [])];
  for (const err of secondary.errors || []) {
    const key = String(err.original || '').toLowerCase().slice(0, 14);
    const dup = key && mergedErrors.some((e) => String(e.original || '').toLowerCase().includes(key));
    if (!dup && mergedErrors.length < 8) mergedErrors.push(err);
  }

  return {
    grade: {
      ...primary,
      checklist: mergedChecklist,
      criteria: mergedCriteria,
      errors: mergedErrors,
    },
    pOverall,
    sOverall,
    delta: Number(delta.toFixed(2)),
    needsAdjudication: delta >= 1.0 - 1e-6,
  };
}

function arrayBufferToBase64(buf) {
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function resolveTask1InlineImage(payload, requestUrl) {
  const rawB64 = String(payload?.imageBase64 || '').trim();
  if (rawB64 && rawB64.length <= MAX_INLINE_IMAGE_B64) {
    const clean = rawB64.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '');
    const mimeMatch = rawB64.match(/^data:(image\/[a-z0-9.+-]+);base64,/i);
    return {
      mimeType: mimeMatch ? mimeMatch[1] : String(payload?.imageMime || 'image/png'),
      data: clean,
    };
  }

  const imgUrlRaw = String(payload?.imageUrl || '').trim();
  if (!imgUrlRaw) return null;
  try {
    let targetUrl;
    if (/^https?:\/\//i.test(imgUrlRaw)) {
      const parsed = new URL(imgUrlRaw);
      const allowedHost = parsed.origin === requestUrl.origin
        || /^https:\/\/[a-z0-9-]+\.totoro-ieltsmaster\.pages\.dev$/i.test(parsed.origin)
        || ALLOWED_STATIC.includes(parsed.origin);
      if (!allowedHost) return null;
      targetUrl = parsed.toString();
    } else {
      const cleanRel = imgUrlRaw.replace(/^\/+/, '');
      targetUrl = `${requestUrl.origin}/${cleanRel}`;
    }
    const res = await fetch(targetUrl);
    if (!res.ok) return null;
    const ct = String(res.headers.get('content-type') || 'image/png').split(';')[0].trim();
    if (!ct.startsWith('image/')) return null;
    const buf = await res.arrayBuffer();
    if (buf.byteLength === 0 || buf.byteLength > 3_200_000) return null;
    return { mimeType: ct, data: arrayBufferToBase64(buf) };
  } catch (_) {
    return null;
  }
}

function resolveSpeakingInlineAudio(payload) {
  const rawB64 = String(payload?.audioBase64 || '').trim();
  if (!rawB64 || rawB64.length > MAX_INLINE_AUDIO_B64) return null;
  const clean = rawB64.replace(/^data:audio\/[a-z0-9.+-]+;base64,/i, '');
  const mimeMatch = rawB64.match(/^data:(audio\/[a-z0-9.+-]+);base64,/i);
  const mime = mimeMatch ? mimeMatch[1] : String(payload?.audioMime || 'audio/webm').split(';')[0].trim();
  return { mimeType: mime, data: clean };
}

async function callGeminiExaminer(systemPrompt, userMessage, apiKey, opts = {}) {
  const model = opts.model || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const parts = [];
  if (opts.inlineImage?.data) {
    parts.push({ inlineData: { mimeType: opts.inlineImage.mimeType, data: opts.inlineImage.data } });
  }
  if (opts.inlineAudio?.data) {
    parts.push({ inlineData: { mimeType: opts.inlineAudio.mimeType, data: opts.inlineAudio.data } });
  }
  parts.push({ text: userMessage });

  const generationConfig = {
    temperature: 0.05,
    responseMimeType: 'application/json',
  };
  if (opts.thinkingBudget > 0) {
    generationConfig.thinkingConfig = { thinkingBudget: opts.thinkingBudget };
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts }],
      generationConfig,
    }),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    const err = new Error(`Gemini HTTP ${res.status}: ${txt.slice(0, 180)}`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  const candParts = data?.candidates?.[0]?.content?.parts || [];
  let content = '';
  for (const p of candParts) {
    if (typeof p?.text === 'string' && !p.thought) content += p.text;
  }
  const tag = opts.inlineAudio?.data
    ? `${model}:audio`
    : (opts.inlineImage?.data ? `${model}:vision` : model);
  return { raw: parseAiJson(content), engine: `gemini:${tag}` };
}

async function callGroqExaminer(systemPrompt, userMessage, apiKey) {
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'llama-3.3-70b-versatile',
      temperature: 0.05,
      max_tokens: 1800,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userMessage },
      ],
    }),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    const err = new Error(`Groq HTTP ${res.status}: ${txt.slice(0, 180)}`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content || '';
  return { raw: parseAiJson(content), engine: 'groq:llama-3.3-70b-versatile' };
}

async function callCloudflareExaminer(systemPrompt, userMessage, env) {
  if (!env.AI || typeof env.AI.run !== 'function') {
    throw new Error('Workers AI binding not configured');
  }
  const models = [
    '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    '@cf/meta/llama-3.1-8b-instruct-fast',
  ];
  let lastErr = null;
  for (const model of models) {
    try {
      const out = await env.AI.run(model, {
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userMessage },
        ],
        temperature: 0.05,
        max_tokens: 1600,
      });
      const content = typeof out?.response === 'string'
        ? out.response
        : (out?.choices?.[0]?.message?.content || JSON.stringify(out?.response || ''));
      return { raw: parseAiJson(content), engine: `cloudflare:${model.split('/').pop()}` };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Cloudflare AI grading failed');
}

async function runWithRotatedKeys(keys, callerFn) {
  const ordered = rotateFromRandomStart(keys);
  let lastErr = null;
  for (const key of ordered) {
    try {
      return await callerFn(key);
    } catch (err) {
      lastErr = err;
      const st = Number(err?.status || 0);
      if (st !== 429 && st !== 500 && st !== 502 && st !== 503 && st !== 504 && st !== 401 && st !== 403 && st !== 400) {
        break;
      }
    }
  }
  throw lastErr || new Error('No provider keys available');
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
    const skill = payload?.skill === 'speaking' ? 'speaking' : 'writing';
    const mode = payload?.mode === 'task1' ? 'task1' : (payload?.mode === 'body' ? 'body' : 'essay');
    const text = String(payload?.text || '').trim();
    if (text.length < 15 || text.length > 12000) {
      return jsonResponse({ ok: false, error: 'Submission length out of range' }, 400, origin, url, allowed);
    }

    const t0 = Date.now();
    const classId = String(payload?.classId || '').trim().toLowerCase();
    const pools = resolveClassPools(env, classId);
    const { keyPool, isClass2, isolated, groqKeys, geminiKeys } = pools;

    const inlineImage = (skill === 'writing' && mode === 'task1')
      ? await resolveTask1InlineImage(payload, url)
      : null;
    const inlineAudio = (skill === 'speaking')
      ? resolveSpeakingInlineAudio(payload)
      : null;

    let deepPronunciationResult = null;
    if (skill === 'speaking' && payload?.enableDeepPronunciation === true && inlineAudio?.data) {
      deepPronunciationResult = await runOptionalSpeakingPronunciationAdapter({
        env,
        isClass2,
        strictClass2Isolated: isolated,
        audioBase64: inlineAudio.data,
        audioMime: inlineAudio.mimeType,
        referenceText: text,
      });
    }

    const systemPrompt = skill === 'speaking' ? SPEAKING_SYSTEM_PROMPT : WRITING_SYSTEM_PROMPT;
    const { message: userMessage, sentenceCount } = buildUserMessage(payload, {
      hasImage: Boolean(inlineImage?.data),
      hasNativeAudio: Boolean(inlineAudio?.data),
      deepPronunciationResult,
    });
    const hasAudio = Boolean(payload?.telemetry?.hasAudio || inlineAudio?.data);

    const dualJudgeActive = isDualJudgeEnabled(env, skill, mode) && geminiKeys.length > 0 && groqKeys.length > 0;
    const thinkingBudget = mode === 'body' ? 0 : 1024;
    let lastErr = null;

    if (dualJudgeActive) {
      const [gemSettled, groqSettled] = await Promise.allSettled([
        runWithRotatedKeys(geminiKeys, (k) =>
          callGeminiExaminer(systemPrompt, userMessage, k, { inlineImage, thinkingBudget })
        ),
        runWithRotatedKeys(groqKeys, (k) =>
          callGroqExaminer(systemPrompt, userMessage, k)
        ),
      ]);

      const gemOk = gemSettled.status === 'fulfilled' ? gemSettled.value : null;
      const groqOk = groqSettled.status === 'fulfilled' ? groqSettled.value : null;
      if (gemSettled.status === 'rejected') lastErr = gemSettled.reason;
      if (groqSettled.status === 'rejected') lastErr = lastErr || groqSettled.reason;

      if (gemOk && groqOk) {
        const g1 = sanitizeParsedGrade(gemOk.raw, skill, hasAudio, sentenceCount, false);
        const g2 = sanitizeParsedGrade(groqOk.raw, skill, hasAudio, sentenceCount, false);
        const merged = mergeDualJudgeWriting(g1, g2);
        let finalGrade = merged.grade;
        let adjudicated = false;
        const engines = [gemOk.engine, groqOk.engine];

        if (merged.needsAdjudication && geminiKeys.length > 0) {
          try {
            const adjMsg = `${userMessage}\n\nADJUDICATION REQUIRED: Judge A (${gemOk.engine}) scored TR=${g1.criteria.tr.band}, CC=${g1.criteria.cc.band}, LR=${g1.criteria.lr.band}, GRA=${g1.criteria.gra.band} (Overall ${merged.pOverall}). Judge B (${groqOk.engine}) scored TR=${g2.criteria.tr.band}, CC=${g2.criteria.cc.band}, LR=${g2.criteria.lr.band}, GRA=${g2.criteria.gra.band} (Overall ${merged.sOverall}). Resolve this >=1.0 band discrepancy strictly using the Official Cambridge Calibration Anchors and sentenceAudit error count.`;
            const adjRes = await runWithRotatedKeys(geminiKeys, (k) =>
              callGeminiExaminer(systemPrompt, adjMsg, k, { inlineImage, thinkingBudget: 1536 })
            );
            finalGrade = sanitizeParsedGrade(adjRes.raw, skill, hasAudio, sentenceCount, false);
            adjudicated = true;
            engines.push('gemini:adjudicator');
          } catch (_) {
            // Keep merged grade gracefully
          }
        }

        return jsonResponse(
          {
            ok: true,
            engine: adjudicated ? `${gemOk.engine}+${groqOk.engine}+adjudicator` : `${gemOk.engine}+${groqOk.engine}`,
            engines,
            dualJudge: true,
            adjudicated,
            judgeDelta: merged.delta,
            vision: Boolean(inlineImage?.data),
            keyPool,
            latencyMs: Date.now() - t0,
            grade: finalGrade,
          },
          200,
          origin,
          url,
          allowed
        );
      }

      if (gemOk || groqOk) {
        const survivor = gemOk || groqOk;
        const grade = sanitizeParsedGrade(survivor.raw, skill, hasAudio, sentenceCount, false);
        return jsonResponse(
          {
            ok: true,
            engine: survivor.engine,
            engines: [survivor.engine],
            dualJudge: false,
            adjudicated: false,
            vision: Boolean(gemOk && inlineImage?.data),
            keyPool,
            latencyMs: Date.now() - t0,
            grade,
          },
          200,
          origin,
          url,
          allowed
        );
      }
    } else {
      if (geminiKeys.length > 0) {
        try {
          const res = await runWithRotatedKeys(geminiKeys, (k) =>
            callGeminiExaminer(systemPrompt, userMessage, k, { inlineImage, inlineAudio, thinkingBudget })
          );
          const grade = sanitizeParsedGrade(res.raw, skill, hasAudio, sentenceCount, Boolean(inlineAudio?.data));
          return jsonResponse(
            {
              ok: true,
              engine: res.engine,
              engines: [res.engine],
              dualJudge: false,
              adjudicated: false,
              nativeAudio: Boolean(inlineAudio?.data),
              vision: Boolean(inlineImage?.data),
              keyPool,
              latencyMs: Date.now() - t0,
              grade,
            },
            200,
            origin,
            url,
            allowed
          );
        } catch (gErr) {
          lastErr = gErr;
        }
      }

      if (groqKeys.length > 0) {
        try {
          const res = await runWithRotatedKeys(groqKeys, (k) =>
            callGroqExaminer(systemPrompt, userMessage, k)
          );
          const grade = sanitizeParsedGrade(res.raw, skill, hasAudio, sentenceCount, false);
          return jsonResponse(
            {
              ok: true,
              engine: res.engine,
              engines: [res.engine],
              dualJudge: false,
              adjudicated: false,
              nativeAudio: false,
              vision: false,
              keyPool,
              latencyMs: Date.now() - t0,
              grade,
            },
            200,
            origin,
            url,
            allowed
          );
        } catch (qErr) {
          lastErr = qErr;
        }
      }
    }

    if (env.AI) {
      try {
        const res = await callCloudflareExaminer(systemPrompt, userMessage, env);
        const grade = sanitizeParsedGrade(res.raw, skill, hasAudio, sentenceCount, false);
        return jsonResponse(
          {
            ok: true,
            engine: res.engine,
            engines: [res.engine],
            dualJudge: false,
            adjudicated: false,
            keyPool,
            latencyMs: Date.now() - t0,
            grade,
          },
          200,
          origin,
          url,
          allowed
        );
      } catch (cfErr) {
        lastErr = cfErr;
      }
    }

    return jsonResponse(
      { ok: false, error: lastErr?.message || 'AI examiner provider unavailable', keyPool },
      502,
      origin,
      url,
      allowed
    );
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err?.message || 'Invalid request payload' },
      400,
      origin,
      url,
      allowed
    );
  }
}
