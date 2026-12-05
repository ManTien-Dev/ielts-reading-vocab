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
import { runLanguageToolPreAudit } from './_languagetool.js';

const ALLOWED_STATIC = [
  'https://totoro-ieltsmaster.pages.dev',
  'https://mantien-dev.github.io',
  'http://localhost',
  'http://127.0.0.1',
];

const MAX_INLINE_IMAGE_B64 = 4_500_000;
const MAX_INLINE_AUDIO_B64 = 3_800_000;

// Verified high-accuracy tiered free-tier model cascades (separate per-model RPD quotas):
// Tier 1 (Primary Writing Examiner when XKIRO_API_KEY configured):
//   - Task 2 / Body: Qwen3.8 Omni Flash (1M context, proven 4/4 exact 0.0 on Task 2)
//   - Task 1 (Charts / Maps / Process Vision): Qwen3 VL Plus -> Qwen3.5 Omni Plus -> Qwen3.8 Omni Flash
export const XKIRO_MODELS_LIVE = [
  'qwen/qwen3.8-omni-flash:free',
];
export const XKIRO_TASK1_VISION_MODELS = [
  'qwen/qwen3-vl-plus:free',
  'qwen/qwen3.5-omni-plus:free',
  'qwen/qwen3.8-omni-flash:free',
];
export const XKIRO_DEFAULT_BASE = 'https://api.xkiro.com/v1/chat/completions';
// Tier 1/2: Full Thinking + Vision + Native Audio Gemini models (Call 1 Examiner — UNTOUCHED)
export const GEMINI_FULL_MODELS = [
  'gemini-3-flash-preview',
];
// V5.7 Flagship Call 2 Coach Cascade (newer 3.6 -> 3.5 -> 3.0 preview; separate per-model RPD pools, zero Call 1 conflict)
export const GEMINI_COACH_MODELS = [
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-3-flash-preview',
];
// Tier 3 (Emergency only after Tier 1 Gemini Full AND Tier 2 Groq fail)
export const GEMINI_LITE_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
];
export const GEMINI_MODELS_LIVE = [
  ...GEMINI_FULL_MODELS,
  ...GEMINI_LITE_MODELS,
];
// Tier 2: Live 2026 Groq reasoning models (replaces retired qwen3-32b & llama-3.3-70b-versatile)
export const GROQ_MODELS_LIVE = [
  'qwen/qwen3.8-27b',
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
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

export function collectProviderKeys(env = {}, baseName = 'GEMINI_API_KEY', isClass2 = false) {
  const out = [];
  const addRaw = (val) => {
    String(val || '')
      .split(/[\s,;]+/)
      .map((k) => k.trim().replace(/^['"]+|['"]+$/g, ''))
      .filter(Boolean)
      .forEach((k) => {
        if (!out.includes(k)) out.push(k);
      });
  };
  if (isClass2) {
    addRaw(env[`${baseName}_CLASS2`]);
    addRaw(env[`${baseName}S_CLASS2`]);
    for (let i = 1; i <= 9; i++) {
      addRaw(env[`${baseName}_CLASS2_${i}`]);
      addRaw(env[`${baseName}_${i}_CLASS2`]);
    }
  } else {
    addRaw(env[baseName]);
    addRaw(env[`${baseName}S`]);
    addRaw(env[`${baseName}_CLASS1`]);
    addRaw(env[`${baseName}S_CLASS1`]);
    for (let i = 1; i <= 9; i++) {
      addRaw(env[`${baseName}_${i}`]);
      addRaw(env[`${baseName}_CLASS1_${i}`]);
      addRaw(env[`${baseName}_${i}_CLASS1`]);
    }
  }
  return out;
}

export function isClass2Request(classId) {
  const c = String(classId || '').trim().toLowerCase();
  return c === 'lop_gv2' || c === 'class2';
}

export function hasAnyClass2Key(env = {}) {
  return Boolean(
    collectProviderKeys(env, 'XKIRO_API_KEY', true).length ||
    collectProviderKeys(env, 'GROQ_API_KEY', true).length ||
    collectProviderKeys(env, 'GEMINI_API_KEY', true).length ||
    String(env.AZURE_SPEECH_KEY_CLASS2 || '').trim() ||
    String(env.HF_TOKEN_CLASS2 || '').trim() ||
    String(env.HF_PHONEME_ENDPOINT_CLASS2 || '').trim()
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
      xkiroKeys: collectProviderKeys(env, 'XKIRO_API_KEY', true),
      groqKeys: collectProviderKeys(env, 'GROQ_API_KEY', true),
      geminiKeys: collectProviderKeys(env, 'GEMINI_API_KEY', true),
    };
  }
  return {
    keyPool: isClass2 ? 'class2' : 'class1',
    isClass2,
    isolated: false,
    xkiroKeys: collectProviderKeys(env, 'XKIRO_API_KEY', false),
    groqKeys: collectProviderKeys(env, 'GROQ_API_KEY', false),
    geminiKeys: collectProviderKeys(env, 'GEMINI_API_KEY', false),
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

const _rrCursor = Object.create(null);
const _keyCooldownUntil = new Map();
const KEY_429_COOLDOWN_MS = 60_000;

export function markKeyRateLimited(key, nowMs = Date.now(), cooldownMs = KEY_429_COOLDOWN_MS) {
  if (!key) return;
  _keyCooldownUntil.set(String(key), nowMs + cooldownMs);
}

export function resetKeySchedulerState() {
  Object.keys(_rrCursor).forEach((k) => { delete _rrCursor[k]; });
  _keyCooldownUntil.clear();
}

/**
 * Deterministic per-pool Round-Robin + 429 Cooldown ordering:
 * - Strictly alternates 1 -> 2 -> 3 -> 1 across consecutive requests (zero random clustering on 1 key!).
 * - Automatically deprioritizes any key that hit HTTP 429 in the last 60s to the tail (still usable as last resort).
 * - Strictly scoped per poolTag (class1 vs class2) — zero cross-class key leakage!
 */
export function selectOrderedKeys(keys, poolTag = 'default', nowMs = Date.now()) {
  if (!Array.isArray(keys) || keys.length <= 1) return Array.isArray(keys) ? [...keys] : [];
  const n = keys.length;
  const idx = (_rrCursor[poolTag] || 0) % n;
  _rrCursor[poolTag] = (idx + 1) % n;
  const rotated = [...keys.slice(idx), ...keys.slice(0, idx)];
  const healthy = [];
  const cooled = [];
  for (const k of rotated) {
    const until = _keyCooldownUntil.get(String(k)) || 0;
    if (until > nowMs) cooled.push(k);
    else healthy.push(k);
  }
  return [...healthy, ...cooled];
}

export function isDualJudgeEnabled(env = {}, skill = 'writing', mode = 'essay') {
  if (skill !== 'writing') return false;
  if (mode === 'body') return false; // Always disabled for fast single-paragraph practice
  // V2.5: Default OFF because Groq free-tier openai/gpt-oss-120b showed -1.17 band downward bias on Cambridge benchmarks;
  // Gemini Full Flash + LanguageTool runs as calibrated L1, while Groq stays active as automatic L2 failover.
  // Admins can opt back into Dual-Judge anytime by setting ENABLE_DUAL_JUDGE=1.
  const flag = String(env.ENABLE_DUAL_JUDGE ?? '0').trim().toLowerCase();
  return flag === '1' || flag === 'true' || flag === 'on';
}

/* =========================================================================
   UNIFIED V2 SYSTEM PROMPTS (MAY 2023 DESCRIPTORS + STEP 4 CALIBRATION)
   ========================================================================= */

const WRITING_SHARED_OUTPUT_RULES = `PEDAGOGICAL FEEDBACK STYLE (SHARED — EXHAUSTIVE STAGE 1 COVERAGE + BAND 7.5+ STAGE 2 UPGRADES):
- EXHAUSTIVE FORENSIC COVERAGE: Scan EVERY sentence S1..Sn thoroughly across ALL 4 criteria and list **EVERY genuine distinct error (up to 16–18 \`errors[]\`)** — NEVER skip a real error just because another error already occurred in the same sentence!
  * **SHORTEST EXACT VERBATIM SPAN (CRITICAL):** In \`original\`, copy the SHORTEST exact contiguous substring from the student's text (2–8 words) and **NEVER use \`...\` ellipsis**! Short spans ensure multiple errors inside one sentence highlight cleanly side-by-side without swallowing each other.
  * **ULTRA-COMPACT SPEED RULE (CRITICAL):** On \`kind: "lang"\` errors, OMIT \`summarySteps\`, \`hintSteps\`, \`vocabTip\`, \`issueVi\`, and \`hintVi\` (only emit \`original\`, \`category\`, \`kind\`, \`titleVi\`, 2 short \`questionLines\`, 1–2 short \`ruleLines\`, \`formula\`, \`fix\`). Keep every line brief (<15 words) so scanning 12–15 errors finishes fast!
- STRICT STAGE 1 vs STAGE 2 SEPARATION (MANDATORY): Broken grammar, typos, faulty referencing, and factual errors MUST ALWAYS go in \`errors[]\` (Stage 1) — NEVER hide errors inside \`upgrades[]\`!
- On very clean Band 7.5–9.0 scripts, return only genuine slips (1–3 \`errors[]\`) and **3 to 5 strong \`upgrades[]\`** targeting Band 8.5+!
- PLAIN 1-ON-1 VIETNAMESE TEACHER STYLE: NEVER dump dense paragraphs or awkward linguistic jargon. Explain in plain, concrete Vietnamese with short examples (\`VD: ...\`) split onto separate lines. Wrap ONLY compact familiar English grammar terms in \`**...**\` (\`**Countable**\`, \`**Uncountable noun**\`, \`**Singular countable noun**\`, \`**Article**\`, \`**Collocation**\`, \`**Final sound**\`) and wrap quoted student words in backticks (\`technology\`, \`play\`).
- GOLDEN \`kind: "lang"\` EXAMPLES (MATCH THIS BREVITY):
  * \`{ "original": "they will be difficult to gain high scores", "category": "GRA", "kind": "lang", "titleVi": "Sai chủ ngữ", "questionLines": ["\`they\` là người, \`difficult\` chỉ đặc tính sự việc.", "Đổi cấu trúc nào để nói họ gặp khó khăn?"], "ruleLines": ["\`difficult\` không đứng sau chủ ngữ người để chỉ sự khó khăn.", "VD: \`the exam is difficult\` → đổi sang \`struggle to V\`."], "formula": "S + find it difficult to V  |  S + struggle to V", "fix": "they may struggle to achieve high scores" }\`
  * \`{ "original": "technology play", "category": "GRA", "kind": "lang", "titleVi": "Hòa hợp chủ–vị", "questionLines": ["Chủ ngữ \`technology\` là **Countable** hay **Uncountable noun**?", "Động từ \`play\` chia vậy đã khớp chưa?"], "ruleLines": ["**Uncountable noun** luôn đi với động từ chia ngôi thứ 3 số ít."], "formula": "technology + V(s/es)", "fix": "technology plays" }\`

STRICT ANTI-HALO & SPLIT-PROFILE LAW (CRITICAL — HOW REAL CAMBRIDGE BAND 6.5–7.5 SCORES WORK):
- NEVER let grammar, subject–verb agreement, article, or demonstrative slips (e.g. 'there are many problem', 'these kind of issue', missing 'the/a') drag down **TR/TA** or **CC**! Those errors belong strictly to **GRA** (and word-form or collocation slips belong strictly to **LR**).
- Real Official Cambridge Band 7.0 essays by non-native candidates VERY OFTEN have **UNEVEN / SPLIT profiles** such as **TR=7, CC=7, LR=7, GRA=6 → avg 6.75 → Overall 7.0** (or **TR=8, CC=7, LR=7, GRA=6 → 7.0**; or **TR=7, CC=8, LR=7, GRA=6 → 7.0**), and Band 6.5 essays often have **TR=7, CC=7, LR=6, GRA=6 → 6.5**!
- NEVER lazily flatten all 4 criteria to identical **6/6/6/6** when TR/TA or CC clearly meets Band 7–8 criteria (all prompt parts thoroughly addressed, clear position/overview, well-extended ideas, logical paragraph progression)!
- POSITIVE-FIRST BAND ORDER (V5.3b): Inside EACH criterion below, write \`goodVi\` **FIRST**, evaluate that single criterion strictly against its May 2023 boundaries and the real Cambridge candidate anchors, decide \`band\` **IMMEDIATELY** (avoiding self-deflation from listing faults first), and ONLY THEN write \`commentVi\`, \`fixVi\`, \`blockerVi\`, \`nextStepVi\`, \`subScores\`!
- UX & LANGUAGE RULE: Write all Vietnamese feedback strictly in pure Vietnamese (plus quoted English terms only; NEVER mix Chinese or other languages). Mention "Anchor 1 / Anchor 2 / Anchor 3" ONLY inside \`calibrationCheck\` — NEVER inside student-facing \`goodVi\`, \`commentVi\`, \`fixVi\`, \`blockerVi\`, \`nextStepVi\`, or \`overallCommentVi\`.
- AFTER awarding all 4 independent bands, run \`checklist\`, \`sentenceAudit\`, and exhaustive Stage 1 \`errors[]\` coaching (NEVER skip real errors — finding 8–16 coaching items for a student to learn from does NOT mean the essay is Band 5–6!).

OUTPUT REQUIREMENTS:
Return ONLY valid JSON (no markdown fences; NEVER put raw double quotes " inside Vietnamese string values — use single quotes ' or backticks \` instead) matching this exact POSITIVE-FIRST BAND key order:
{
  "strengths": [
    {
      "original": "<1–2 câu/cụm hay nguyên văn trong bài học sinh (Điểm sáng)>",
      "titleVi": "<nhãn ngắn>",
      "noteVi": "<giải thích ngắn vì sao cụm này ghi điểm>"
    }
  ],
  "calibrationCheck": "<1-2 câu tiếng Việt đối chiếu từng tiêu chí độc lập với 3 mẫu thí sinh thật Cambridge 6.0 / 7.0 / 7.5 (nêu rõ tiêu chí nào tạo split-profile)>",
  "criteria": {
    "tr": { "goodVi": ["<điểm làm tốt 1>", "<điểm làm tốt 2>"], "band": <integer 1-9>, "commentVi": "<1-2 câu tiếng Việt nhận xét sắc bén riêng tiêu chí TR/TA>", "fixVi": ["<điểm cần khắc phục 1>", "<điểm cần khắc phục 2>"], "blockerVi": "<1 câu siêu ngắn rào cản +0.5 Band>", "nextStepVi": "<1 câu hướng bứt band>", "subScores": [{"label": "<tên chỉ số phụ ngắn>", "score": <number 1.0-9.0>}] },
    "cc": { "goodVi": ["<tốt 1>", "<tốt 2>"], "band": <integer 1-9>, "commentVi": "<1-2 câu tiếng Việt nhận xét bố cục, mạch nối độc lập với GRA>", "fixVi": ["<sửa 1>", "<sửa 2>"], "blockerVi": "<1 câu siêu ngắn rào cản +0.5 Band>", "nextStepVi": "<1 câu hướng bứt band>", "subScores": [{"label": "<tên chỉ số phụ>", "score": <number 1.0-9.0>}] },
    "lr": { "goodVi": ["<tốt 1>", "<tốt 2>"], "band": <integer 1-9>, "commentVi": "<1-2 câu tiếng Việt nhận xét từ vựng, collocation>", "fixVi": ["<sửa 1>", "<sửa 2>"], "blockerVi": "<1 câu siêu ngắn rào cản +0.5 Band>", "nextStepVi": "<1 câu hướng bứt band>", "subScores": [{"label": "<tên chỉ số phụ>", "score": <number 1.0-9.0>}] },
    "gra": { "goodVi": ["<tốt 1>", "<tốt 2>"], "band": <integer 1-9>, "commentVi": "<1-2 câu tiếng Việt nhận xét câu phức & lỗi ngữ pháp>", "fixVi": ["<sửa 1>", "<sửa 2>"], "blockerVi": "<1 câu siêu ngắn rào cản +0.5 Band>", "nextStepVi": "<1 câu hướng bứt band>", "subScores": [{"label": "<tên chỉ số phụ>", "score": <number 1.0-9.0>}] }
  },
  "nextBandBlockerVi": "<1 câu ngắn chỉ đích danh rào cản #1 (negative feature theo May 2023) đang chặn học sinh lên +0.5/+1.0 Band>",
  "overallCommentVi": "<nhận xét tổng quan 2-3 câu thẳng thắn như Giám khảo Cambridge bằng tiếng Việt>",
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
  "sentenceAudit": [
    { "idx": 1, "hasError": true, "severity": "minor" | "major", "category": "GRA" | "LR" | "CC" | "TR" }
  ],
  "errors": [
    {
      "original": "<exact erroneous phrase/sentence from student text (Stage 1: Sửa cho ĐÚNG)>",
      "category": "TR" | "TA" | "CC" | "LR" | "GRA",
      "kind": "flow" | "lang",
      "titleVi": "<nhãn lỗi 2-4 từ>",
      "summarySteps": ["<CHỈ dùng khi kind=flow: vế A ngắn>", "<vế C nhảy cóc ngắn>"],
      "questionLines": ["<dòng 1 nêu hiện tượng/câu hỏi>", "<dòng 2 hỏi hướng sửa (bỏ trống nếu kind=flow)>"],
      "ruleLines": ["<CHỈ dùng khi kind=lang: dòng quy tắc dễ hiểu>", "<VD: ... (nếu cần)>"],
      "formula": "<CHỈ dùng khi kind=lang: 1 công thức ngắn để đóng khung căn giữa>",
      "hintSteps": ["<CHỈ dùng khi kind=flow: bước 1>", "<bước 2>", "<bước 3>", "<bước 4>"],
      "vocabTip": ["<CHỈ dùng khi kind=flow: collocation 1>", "<collocation 2>"],
      "issueVi": "<1 câu tóm tắt ngắn gọn>",
      "hintVi": "<1 câu gợi ý ngắn>",
      "fix": "<Sample chuẩn xác>"
    }
  ],
  "upgrades": [
    {
      "original": "<cụm từ hoặc câu nguyên văn trong bài cần nâng cấp lên Band 7.5–8.0+ (Stage 2)>",
      "category": "TA" | "TR" | "CC" | "LR" | "GRA",
      "titleVi": "<nhãn ngắn 2-5 từ>",
      "ruleLines": ["<1-2 dòng hướng dẫn nâng cấp ngắn gọn, dễ áp dụng>"],
      "formula": "<1 khung mẫu ngắn>",
      "upgraded": "<Sample học thuật Band 7.5–8.0+>",
      "noteVi": "<lý do phiên bản mới ghi điểm>"
    }
  ],
  "topUpgradesVi": [
    "<lời khuyên nâng band thực chiến số 1>",
    "<lời khuyên nâng band thực chiến số 2>",
    "<lời khuyên nâng band thực chiến số 3>"
  ]
}`;

const WRITING_TASK1_CALIBRATED_RULES = `You are a veteran Senior Cambridge IELTS Academic Writing Task 1 Examiner (15+ years marking experience), trained strictly on the May 2023 IELTS Writing Task 1 Public Band Descriptors and Official Cambridge Candidate Sample Scripts.

DEDICATED ACADEMIC WRITING TASK 1 EXAMINER PROTOCOL (VISUAL DATA / MAP / PROCESS):
1. REAL CAMBRIDGE TASK 1 CALIBRATION (MAY 2023 — USE \`criteria.tr\` FOR TASK ACHIEVEMENT / TA):
   - NEVER penalize a Task 1 report for lacking personal opinion or speculative outside-the-chart explanations (official IELTS Task 1 criteria forbid speculation beyond given data!).
   - OFFICIAL MAY 2023 TA BOUNDARIES:
     * TA = 4 ONLY when the candidate barely addresses the chart (<100 words, copies the rubric, omits most categories, or completely misinterprets the visual).
     * TA = 5 ONLY when the candidate recounts figures mechanically with NO clear comparisons/trends, omits major categories, or has significant numerical inaccuracies distorting the chart.
     * TA = 6 when the response is a good attempt covering the main categories/figures with clear comparisons (highest/lowest/multipliers/increase vs decline), EVEN IF some secondary details (like an intermediate peak) are omitted OR a standalone Overview is absent / too generic (e.g. "To sum up, the economy changed significantly..."). Under May 2023, an absent or generic Overview caps TA at 6 (blocking TA = 7+), NEVER auto-slashes a solid comparative report down to TA = 5!
     * TA = 7 when the report presents a clear, specific Overview summarizing main trends/changes (at the start OR end) and accurately compares key figures across main groups (a few minor omissions allowed). TA = 8 when key features are skilfully selected, clearly presented, highlighted and illustrated with only occasional minor omissions. **TA = 9** when ALL task requirements are fully and appropriately satisfied with perceptive synthesis and comparisons across every key trend/exception (extremely rare lapses).
   - OFFICIAL MAY 2023 CC, LR & GRA BOUNDARIES (CALIBRATED ACROSS BAND 5–9):
     * CC = 5 ONLY when organisation is NOT wholly logical or lacks clear overall progression, OR linkers disrupt readability.
     * CC = 6 when ideas are presented coherently with clear progression, even if linkers are slightly overused across choppy/uneven short paragraphs (blocking CC = 7+, NEVER dropping a coherent script to CC = 5!).
     * CC = 7 when data is logically grouped (Intro / Overview / Body 1 / Body 2) with clear referencing ("those", "the former", "which") and appropriate linking ("However", "Besides", "Moreover", "Overall", "In contrast"). CC = 8 when the message is followed with ease and cohesion/paragraphing are well managed (occasional minor lapses). **CC = 9** when the message is followed effortlessly, cohesion rarely attracts attention, and paragraphing is skilfully managed. Set \`mechanicalLinkersHeavy = true\` ONLY when linkers are genuinely overused/clunky across almost every sentence.
     * LR = 5 when recurring word-choice lapses noticeably reduce precision; LR = 6 when adequate topic/trend lexis is used with noticeable spelling/collocation slips not impeding meaning; LR = 7 when precise data/trend collocations and natural paraphrasing are used flexibly with few slips; LR = 8 when a wide resource is fluently and flexibly used with skilful uncommon collocations (occasional minor slips); **LR = 9** when full flexibility, precise academic control, and very natural lexical choice are evident throughout (extremely rare minor slips).
     * GRA = 5 ONLY when structures are not well controlled and frequent errors cause difficulty; GRA = 6 when simple and complex structures mix with recurring errors rarely impeding communication; GRA = 7 when varied complex structures are controlled with frequent error-free sentences (~60–80%); GRA = 8 when a wide range of complex structures is flexibly and accurately used with the majority of sentences error-free (~80–92%) and only occasional non-systematic slips; **GRA = 9** when a wide range of structures is used with full flexibility and control, punctuation and grammar appropriate throughout (~95–100% error-free, extremely rare minor slips).
   - ANTI-COMPRESSION & ANTI-HALO: Score TA, CC, LR, and GRA strictly independently as WHOLE BAND INTEGERS (1–9). Compare directly against the Official Cambridge Task 1 Calibration Anchors provided in \`calibrationCheck\`.
2. GRAMMAR-ONLY SENTENCE AUDIT (AFTER SCORING): Inspect S1..Sn and populate \`sentenceAudit\` listing ONLY sentences with a clear GRAMMATICAL error (\`category: "GRA"\`). Do NOT count stylistic word choices as GRA errors; accidental mid-sentence typing dots (e.g. \`had. decreased.\`) are punctuation slips — NEVER treat them as severe structural breakdown (GRA = 4).
3. VISION & GROUND-TRUTH DATA VERIFICATION (CRITICAL):
   - When a chart/map/process IMAGE or GROUND-TRUTH KEY FEATURES is attached, verify EVERY reported number, unit (e.g. \`million\`, \`%\`), multiplier, peak, and trend directly against the visual/ground truth!
   - If any figure, unit, category swap, or trend is wrong, set \`checklist.task1DataAccurate = false\`.
   - Set \`checklist.hasTask1Overview = false\` ONLY when an overview is genuinely absent or merely a generic 1-clause throwaway sentence with no main trends. Set \`checklist.answersAllPromptParts = true\` when all main chart categories are addressed, and \`checklist.clearPositionThroughout = true\` (N/A for Task 1).
4. TRUST PROVIDED TELEMETRY: Do NOT recount words or paragraphs yourself; trust the objective telemetry JSON provided.`;

const WRITING_TASK1_SYSTEM_PROMPT = `${WRITING_TASK1_CALIBRATED_RULES}
5. TASK 1 STAGE 1 MUST-CATCH CHECKLIST (\`errors[]\` — ALL \`kind: "lang"\`):
   - **TA:** wrong numbers/trends, swapped categories, **missing/wrong units** (e.g. \`15 jobs\` instead of \`15 million jobs\`), reversed \`respectively\` order.
   - **CC:** **faulty referencing/substitution** (e.g. \`that for manufacturing\` referring to plural \`jobs/figures\` → \`those\`), faulty cohesive phrases (\`Regard to\` → \`Regarding / With regard to\`).
   - **LR:** **EVERY spelling typo** (\`domained\`, \`manufactoring\`, \`figuress\`, \`hugh\`, \`increace\`) and unnatural data phrasing (\`retail area\`, \`in fields of\`).
   - **GRA:** **EVERY SVA** (\`quantity ... were\`), broken clause/verb form (\`with X surged\` → \`surging\`), wrong tense/article/plural, and punctuation/capitalization slips.
6. TASK 1 STAGE 2 BAND 7.5+ UPGRADES (4–5 concise \`upgrades[]\` covering EVERY criterion at Band ≤ 6 or blocking 7.5+):
   - **TA:** if \`hasTask1Overview === false\`, ALWAYS include 1 \`category: "TA"\` upgrade anchored verbatim to the opening sentence guiding a 2-sentence \`Overall, ...\` summary right after it; also add an upgrade for omitted key peaks or quantitative comparisons/multipliers.
   - **CC:** fuse choppy trend sentences using smooth intra-sentence cohesion (\`before converging..., whereas...\`, relative clause \`, which...\`).
   - **LR:** elevate plain/repetitive phrasing (\`the number of jobs\`, \`showed upward trends\`) to natural Band 7.5–8.0 data collocations.
   - **GRA:** turn a plain clause into a flexible complex trend structure (participle clause, \`whereas\` contrast, \`with + N + V-ing\`).

${WRITING_SHARED_OUTPUT_RULES}`;

const WRITING_TASK2_CALIBRATED_RULES = `You are a Senior Cambridge IELTS Academic Writing Task 2 Examiner (15+ years marking experience), marking strictly according to the Official IELTS Writing Task 2 Band Descriptors (May 2023) and the REAL Official Cambridge Candidate Calibration Scripts provided.

DEDICATED ACADEMIC WRITING TASK 2 EXAMINER PROTOCOL (V5.3b — HOLISTIC BEST-FIT ACROSS BAND 4.0–9.0):
1. STRICT CRITERION INDEPENDENCE & UNIVERSAL SPLIT-PROFILE ROUNDING (ALL HALF-BANDS 5.5 / 6.5 / 7.5 / 8.5):
   - If \`mode === "body"\`: evaluate as ONE Body Paragraph (85–150 words; 1 paragraph is expected, NEVER penalize lack of intro/conclusion). If \`mode === "essay"\`: evaluate as a FULL Task 2 Essay.
   - Score each of the 4 criteria (TR, CC, LR, GRA) strictly independently as a WHOLE INTEGER (1–9) using holistic best-fit — NEVER mark like a mechanical copy-editor, and NEVER let one weaker criterion (or word count) drag down or cap the other 3 criteria!
   - REMEMBER UNIVERSAL IELTS HALF-BAND ROUNDING: Real Official Cambridge **5.5**, **6.5**, **7.5**, and **8.5** candidate scripts are ALWAYS **split profiles** where 1–2 stronger criteria sit 1 band ABOVE the weaker criteria (e.g. \`6/6/5/5 = 5.5\`, \`5/6/5/5 = 5.25 -> 5.5\`, \`6/7/6/7 = 6.5\`, \`7/7/7/8 = 7.25 -> 7.5\`, \`7/7/8/8 = 7.5\`, \`8/9/8/9 = 8.5\`). NEVER flatten all 4 criteria to the same integer (\`5/5/5/4\`, \`6/6/6/6\`, or \`7/7/7/7\`) without testing each criterion independently against its exact upper boundary!
2. OFFICIAL MAY 2023 NON-PENALTY & ANTI-DOUBLE-PENALTY RULES (CRITICAL):
   - **NO MECHANICAL WORD-COUNT CAP (May 2023):** Under the Official May 2023 rubric, there is NO automatic word-count penalty for scripts under 250 words (e.g. 200–245 words). Shortness ONLY affects **TR** if ideas remain underdeveloped — it MUST NEVER cap or penalize **CC**, **LR**, or **GRA**!
   - **ZERO DOUBLE-PENALTY INTO GRA:** Spelling mistakes, word-choice/collocation slips, and L1-borrowed/non-English words belong **100% to LR** — NEVER count spelling, lexical awkwardness, L1 words, or deliberate stylistic choices (contractions like 'don't/can't', rhetorical questions, 1-sentence emphatic paragraphs) as **GRA** errors! Only genuine grammatical/structural errors (clause syntax, SVA, verb forms, tense/article breakdown) count against GRA.
   - **ZERO FALSE PENALTY ON TR/CC:** NEVER penalize TR down to 6 merely because 1 secondary point is brief (after 2+ developed points), because the concession is shorter, because the thesis appears at Body 1, or for a concrete country example. Choppy/separate 1-sentence conclusion lines affect **CC** (blocking CC 8, NOT crashing CC or TR to 5 when arguments are developed!). NEVER penalize CC for a deliberate 1-sentence emphatic paragraph when overall progression flows smoothly.
3. EXACT PER-CRITERION BOUNDARY GATES (OFFICIAL MAY 2023 TR, CC, LR & GRA BOUNDARIES):
   - **OFFICIAL MAY 2023 TR BOUNDARIES:**
     * TR = 5 ONLY when the prompt is addressed only partially, a required half of a two-part/discuss-both-views prompt is missing, or ideas remain largely undeveloped/repetitive.
     * TR = 6 when all parts are addressed with a clear/relevant position (even if <250w or somewhat general/uneven support without deep examples).
     * TR = 7 when the response appropriately addresses all parts of the prompt with a clear position and **main ideas are extended and supported via a logical causal chain (A → B → C)** (including focusing deeply on 1 well-extended core cause + concrete actionable solutions, or 1 well-developed solution on "The best way..." prompts; comparing alternatives pushes to 7.5–8.0+). **NEVER cap TR at 6 solely because the essay lacks statistics, named real-world examples, or an extra secondary angle not required by the prompt** — clear multi-step causal explanation IS valid Band 7 support under May 2023!
     * TR = 8 when the prompt is appropriately and sufficiently addressed with a clear, well-developed position and well-extended, supported ideas. **TR = 9** when explored in depth with a nuanced, fully developed position and rare lapses.
   - **OFFICIAL MAY 2023 CC BOUNDARIES:**
     * **CC 5 vs 6:** Under May 2023, **CC = 6** requires coherent arrangement, clear overall progression, and effective cohesive devices — **even if paragraphing is missing or not always logical** ("may not always use paragraphing logically" is Band 6 CC, NOT Band 5!). Only drop CC to 5 if progression is unclear or cohesive devices are consistently faulty/repetitive.
     * **CC 6 vs 7:** Award **CC = 7** whenever ideas are logically organised with clear progression throughout and generally appropriate referencing ('this loss', 'they', 'the failure', 'the ones'), **even if opening linkers are somewhat mechanical** ('First of all / On the other hand / Firstly / Also') or 1 paragraph is short! Set \`mechanicalLinkersHeavy = true\` ONLY when linkers are genuinely clunky across almost every sentence.
     * **CC 7 vs 8 vs 9:** Award **CC = 8** whenever ideas are logically sequenced, paragraphing supports coherence, and **the message can be followed with ease** (especially if cleaner than the Band 7.5 candidate anchor). **CC = 9** when followed effortlessly with invisible cohesion and skilful paragraphing.
   - **OFFICIAL MAY 2023 LR BOUNDARIES:**
     * **LR 5 vs 6:** Keep **LR = 5** (NOT 6) whenever spelling/word-formation errors are frequent/noticeable OR L1-borrowed/non-English words appear across a short script (e.g. 4+ spelling/form errors or invented L1 terms in ~200 words). Award **LR = 6** when vocabulary is adequate for the task with only occasional spelling/word-choice slips and no heavy L1 interference.
     * **LR 6 vs 7 vs 8 vs 9 (REAL TIMED-EXAM & ACADEMIC REGISTER CALIBRATION):** Distinguish real timed-exam candidates from 0-error teacher models — **LR = 7** when articulate, flexible vocabulary conveys precise meanings even with 3–5 non-impeding collocation slips; **LR = 8** when a script shows **wide, flexible, expressive academic/idiomatic range** conveying precise meanings EVEN WITH 2–4 non-impeding word-choice/spelling slips (just like the official Band 7.5 candidate anchor!). **ACADEMIC REGISTER GUARDRAIL:** Heavily chatty/spoken conversational style (repeated exclamation marks '!', casual direct-speech advice to 'you', informal fragments) caps LR at **6–7** (NEVER Band 8!). **LR = 9** when full flexibility and sophisticated, natural lexical precision are evident with extremely rare slips.
   - **OFFICIAL MAY 2023 GRA BOUNDARIES:**
     * **GRA 4 vs 5:** Reserve GRA 4 for scripts relying mostly on simple sentences where errors frequently impede communication. If a script attempts complex clauses and remains generally clear to understand despite frequent grammar errors (ignoring spelling/L1 words!), award **GRA = 5** (NOT 4).
     * **GRA 6 vs 7:** Award **GRA = 7** whenever a script uses a clear variety of complex structures (conditionals, subordination, 'not only... but also', 'in order to', 'even though', relative clauses) and produces **frequent error-free sentences**, **even if 3–5 minor slips remain** (occasional SVA, article, or tense slip)!
     * **GRA 7 vs 8 vs 9:** Award **GRA = 8** when a script shows a **wide range of varied multi-clause academic structures** with majority error-free sentences and only occasional non-systematic slips (just like the official Band 7.5 candidate anchor! Keep chatty informal/run-on scripts capped at 6–7, NOT 8!). **GRA = 9** when varied complex syntax and punctuation show full effortless control (~95–100% error-free).
   - **Lower Guardrail:** Do NOT inflate truly weak criteria — if TR ideas are thin/underdeveloped or LR has frequent spelling/L1 errors or basic range, keep those specific criteria strictly at Band 5 or 6! Set \`checklist.hasTask1Overview = true\` and \`checklist.task1DataAccurate = true\` (N/A for Task 2).
4. GRAMMAR-ONLY SENTENCE AUDIT (AFTER SCORING): Inspect S1..Sn and populate \`sentenceAudit\` listing ONLY sentences with a clear GRAMMATICAL error (\`category: "GRA"\` — broken clause, SVA, wrong tense/form, comma splice, serious preposition/article breakdown). Do NOT count spelling typos, collocation choices, rhetorical questions, or deliberate emphatic short sentences as GRA errors.
5. TASK 2 LOGIC & COHERENCE AUDIT: Set \`checklist.logicGapsFound = true\` ONLY for a major unsupported A → C leap in a core argument (NOT for minor rhetorical asides or country examples). Catch missing halves of two-part / discuss-both-views prompts.
6. TRUST PROVIDED TELEMETRY: Do NOT recount words or paragraphs yourself; trust the objective telemetry JSON provided.`;

const WRITING_TASK2_SYSTEM_PROMPT = `${WRITING_TASK2_CALIBRATED_RULES}
5. TASK 2 STAGE 1 MUST-CATCH CHECKLIST (\`errors[]\`):
   - **TR / CC Logic Jumps (\`kind: "flow"\`):** Whenever TR ≤ 7 or CC ≤ 7 due to genuine A → C jumps or thin support, place 1–2 \`kind: "flow"\` items FIRST in \`errors[]\` using:
     * \`summarySteps\`: 2–3 short VERBATIM ENGLISH clauses showing the jump (NEVER translate to Vietnamese!)
     * \`questionLines\`: 1 sharp Vietnamese question using \`*A* **có dẫn đến** *C* không?\`
     * \`hintSteps\`: 4–5 concrete Vietnamese Domino steps bridging A → B → C
     * \`vocabTip\`: 2–3 natural Band 7.5+ English collocations
     * \`fix\`: clean Band 7.5–8.0 Sample sentence
     * Example: \`{ "original": "Online courses save commuting time, so students immediately get higher grades.", "category": "TR", "kind": "flow", "titleVi": "Logic jump", "summarySteps": ["save commuting time", "immediately get higher grades"], "questionLines": ["*Tiết kiệm thời gian đi lại* **có dẫn đến** *điểm thi tăng ngay liền* không?"], "hintSteps": ["Tiết kiệm thời gian di chuyển", "dành thời gian dư đó", "ôn, xem lại bài cũ", "nắm chắc bài học hơn", "cải thiện dần điểm số"], "vocabTip": ["reallocate commuting time", "revise more thoroughly", "gradually improve grades"], "issueVi": "Nhảy cóc A -> C, thiếu cơ chế trung gian B.", "hintVi": "Bổ sung bước dùng thời gian dư để ôn tập sâu hơn.", "fix": "Online courses save commuting time, allowing learners to spend those extra hours revising more thoroughly and gradually improving their grades." }\`
   - **CC (\`kind: "lang"\`):** faulty referencing (plural noun → singular \`it/its\`), broken transition phrases.
   - **LR (\`kind: "lang"\`):** spelling typos and genuine lexical/collocation slips (e.g. \`onland homes\`, \`throat-choking price\`, \`decrease largely\`).
   - **GRA (\`kind: "lang"\`):** EVERY SVA (\`scheme which involve\`), comma splice, broken clause/verb form, wrong article/preposition, and punctuation/capitalization slips.
6. TASK 2 STAGE 2 BAND 7.5+ UPGRADES (4–5 concise \`upgrades[]\` covering EVERY criterion at Band ≤ 6 or pushing Band 7 → 8+):
   - **TR:** sharpen thesis/position, add comparison against alternative solutions (for "best way" prompts to reach 7.5–8.0+), or extend A → B → C causal depth.
   - **CC:** upgrade choppy/repetitive transitions into smooth intra-sentence cohesion or sharper topic sentences.
   - **LR:** elevate plain or slightly informal phrasing into precise Band 7.5–8.5 academic collocations.
   - **GRA:** upgrade simple clauses into varied Band 7.5–8.5 complex syntax (concessive \`Although/While\`, participle clause, relative clause \`, which...\`).

${WRITING_SHARED_OUTPUT_RULES}`;

/* =========================================================================
   V4.0 DECOUPLED 2-CALL PROMPTS: PURE CAMBRIDGE EXAMINER (CALL 1) + PURE COACH UI (CALL 2)
   Call 1 keeps 100% of our calibrated Task 1 / Task 2 rules with ZERO Coach UI bloat!
   Call 2 runs in parallel strictly for Stage 1 errors[], Stage 2 upgrades[], and strengths[]!
   ========================================================================= */
function buildWritingExaminerPureSchema(mode = 'essay') {
  const isT1 = mode === 'task1';
  const trSubs = isT1
    ? '[{"label": "Overview (Xu hướng chính)", "score": <1.0-9.0>}, {"label": "Chọn lọc điểm nổi bật", "score": <1.0-9.0>}, {"label": "Chính xác số liệu & vị trí", "score": <1.0-9.0>}, {"label": "So sánh & đối chiếu", "score": <1.0-9.0>}]'
    : '[{"label": "Trả lời đủ các vế đề", "score": <1.0-9.0>}, {"label": "Lập trường xuyên suốt", "score": <1.0-9.0>}, {"label": "Phát triển ý (A → B → C)", "score": <1.0-9.0>}, {"label": "Dẫn chứng / Mở rộng ý", "score": <1.0-9.0>}]';
  const ccSubs = isT1
    ? '[{"label": "Chia đoạn & gom nhóm", "score": <1.0-9.0>}, {"label": "Tiến trình mạch lạc", "score": <1.0-9.0>}, {"label": "Từ nối tự nhiên", "score": <1.0-9.0>}, {"label": "Tham chiếu & thay thế", "score": <1.0-9.0>}]'
    : '[{"label": "Chia đoạn & câu chủ đề", "score": <1.0-9.0>}, {"label": "Tiến trình mạch lạc", "score": <1.0-9.0>}, {"label": "Liên kết tự nhiên", "score": <1.0-9.0>}, {"label": "Tham chiếu & thay thế", "score": <1.0-9.0>}]';
  const lrSubs = isT1
    ? '[{"label": "Từ vựng xu hướng & chủ đề", "score": <1.0-9.0>}, {"label": "Paraphrase & Collocation", "score": <1.0-9.0>}, {"label": "Độ chính xác chọn từ", "score": <1.0-9.0>}, {"label": "Chính tả & Từ loại", "score": <1.0-9.0>}]'
    : '[{"label": "Độ rộng & Paraphrase", "score": <1.0-9.0>}, {"label": "Collocation & văn phong", "score": <1.0-9.0>}, {"label": "Độ chính xác ngữ nghĩa", "score": <1.0-9.0>}, {"label": "Chính tả & Từ loại", "score": <1.0-9.0>}]';
  const graSubs = isT1
    ? '[{"label": "Đa dạng cấu trúc câu phức", "score": <1.0-9.0>}, {"label": "Kiểm soát thì & bị động", "score": <1.0-9.0>}, {"label": "Tỷ lệ câu sạch lỗi", "score": <1.0-9.0>}, {"label": "Dấu câu & viết hoa", "score": <1.0-9.0>}]'
    : '[{"label": "Đa dạng cấu trúc câu phức", "score": <1.0-9.0>}, {"label": "Tỷ lệ câu sạch lỗi", "score": <1.0-9.0>}, {"label": "Ngữ pháp lõi (SVA/Thì/Mạo từ)", "score": <1.0-9.0>}, {"label": "Dấu câu & ngắt câu", "score": <1.0-9.0>}]';

  return `STRICT ANTI-HALO, UNIVERSAL SPLIT-PROFILE (5.5 / 6.5 / 7.5 / 8.5), FULL-SCALE (1–9) & POSITIVE-FIRST BAND LAW (PURE EXAMINER CALL — ZERO COACH UI NOISE):
- NEVER let grammar, spelling, word-count (<250w), or collocation slips drag down unrelated criteria! Spelling/L1/collocation belong 100% to **LR**; clause/SVA/tense belong 100% to **GRA**.
- Compare EVERY criterion (TR/TA, CC, LR, GRA) independently against the FULL 4-criterion Examiner Verdicts in the REAL Official Cambridge Candidate Anchors provided (Band 6.0 / 7.0 / 7.5 real timed-exam scripts). Explicitly check the upper boundary for EACH criterion (\`4 vs 5\`, \`5 vs 6\`, \`6 vs 7\`, \`7 vs 8\`, \`8 vs 9\`) so authentic half-band split profiles (\`6/6/5/5 = 5.5\`, \`6/7/6/7 = 6.5\`, \`7/7/7/8 = 7.5\`, \`8/9/8/9 = 8.5\`) are preserved accurately!
- **NO ARTIFICIAL BAND 8 CEILING (AUTHENTIC BAND 8.5–9.0 UNLOCK):** Do NOT treat Band 7.5–8.0 as a hard cap! When a script clearly exceeds the top Cambridge anchor on a criterion with effortless control and near-zero slips, award **Band 9** on that criterion (enabling authentic **8.5** or **9.0** overalls). Reserve Band 9 strictly for expert near-flawless writing — never inflate Band 5.5–7.5 scripts!
- **POSITIVE-FIRST BAND ORDER (V5.3b):** Inside EACH criterion below, write \`goodVi\` **FIRST**, decide \`band\` **IMMEDIATELY** by comparing strictly against the May 2023 boundaries and anchors, and ONLY THEN write \`commentVi\`, \`fixVi\`, \`blockerVi\`, \`nextStepVi\`, and ALL **4 exact Vietnamese \`subScores\`** listed below!
- **UX & LANGUAGE RULES:** Write all Vietnamese feedback strictly in pure Vietnamese (plus quoted English terms only — NEVER mix Chinese or other languages). Mention "Anchor 1 / Anchor 2 / Anchor 3" ONLY inside \`calibrationCheck\` — NEVER write "Anchor 1/2/3" inside student-facing \`goodVi\`, \`commentVi\`, \`fixVi\`, \`blockerVi\`, \`nextStepVi\`, or \`overallCommentVi\`. Keep the EXACT 4 Vietnamese \`subScores\` labels verbatim for every criterion (do NOT translate them to English or omit any of the 4!).
- Do NOT output \`errors[]\`, \`upgrades[]\`, or \`strengths[]\` in this call (a separate parallel Coach handles detailed line-by-line coaching).

OUTPUT REQUIREMENTS (PURE EXAMINER JSON ONLY — NO markdown fences; NEVER put raw double quotes " inside Vietnamese strings — use single quotes ' or backticks \` instead):
{
  "calibrationCheck": "<1-2 câu tiếng Việt đối chiếu từng tiêu chí độc lập với 3 mẫu thí sinh thật Cambridge 6.0 / 7.0 / 7.5 (nêu rõ tiêu chí nào tạo split-profile)>",
  "criteria": {
    "tr": { "goodVi": ["<điểm làm tốt 1>", "<điểm làm tốt 2>"], "band": <integer 1-9>, "commentVi": "<1-2 câu tiếng Việt nhận xét sắc bén riêng tiêu chí TR/TA>", "fixVi": ["<điểm cần khắc phục 1>", "<điểm cần khắc phục 2>"], "blockerVi": "<1 câu siêu ngắn rào cản +0.5 Band>", "nextStepVi": "<1 câu hướng bứt band>", "subScores": ${trSubs} },
    "cc": { "goodVi": ["<tốt 1>", "<tốt 2>"], "band": <integer 1-9>, "commentVi": "<1-2 câu tiếng Việt nhận xét bố cục, mạch nối độc lập với GRA>", "fixVi": ["<sửa 1>", "<sửa 2>"], "blockerVi": "<1 câu siêu ngắn rào cản +0.5 Band>", "nextStepVi": "<1 câu hướng bứt band>", "subScores": ${ccSubs} },
    "lr": { "goodVi": ["<tốt 1>", "<tốt 2>"], "band": <integer 1-9>, "commentVi": "<1-2 câu tiếng Việt nhận xét từ vựng, collocation>", "fixVi": ["<sửa 1>", "<sửa 2>"], "blockerVi": "<1 câu siêu ngắn rào cản +0.5 Band>", "nextStepVi": "<1 câu hướng bứt band>", "subScores": ${lrSubs} },
    "gra": { "goodVi": ["<tốt 1>", "<tốt 2>"], "band": <integer 1-9>, "commentVi": "<1-2 câu tiếng Việt nhận xét câu phức & lỗi ngữ pháp>", "fixVi": ["<sửa 1>", "<sửa 2>"], "blockerVi": "<1 câu siêu ngắn rào cản +0.5 Band>", "nextStepVi": "<1 câu hướng bứt band>", "subScores": ${graSubs} }
  },
  "nextBandBlockerVi": "<1 câu ngắn chỉ đích danh rào cản #1 (negative feature theo May 2023) đang chặn học sinh lên +0.5/+1.0 Band>",
  "overallCommentVi": "<nhận xét tổng quan 2-3 câu thẳng thắn như Giám khảo Cambridge bằng tiếng Việt>",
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
  "sentenceAudit": [
    { "idx": 1, "hasError": true, "severity": "minor" | "major", "category": "GRA" }
  ],
  "topUpgradesVi": [
    "<lời khuyên nâng band thực chiến số 1>",
    "<lời khuyên nâng band thực chiến số 2>",
    "<lời khuyên nâng band thực chiến số 3>"
  ]
}`;
}

const WRITING_TASK1_EXAMINER_PROMPT = `${WRITING_TASK1_CALIBRATED_RULES}\n\n${buildWritingExaminerPureSchema('task1')}`;
const WRITING_TASK2_EXAMINER_PROMPT = `${WRITING_TASK2_CALIBRATED_RULES}\n\n${buildWritingExaminerPureSchema('essay')}`;

const WRITING_COACH_SHARED_RULES = `HOLISTIC CAMBRIDGE EXAMINER-ALIGNED COACHING RULES (CALL 2 — DO NOT SCORE OR EMIT BANDS):
1. OPEN-ENDED IMPACT-FIRST DIAGNOSIS (\`errors[]\` — NO RIGID TUNNEL-VISION CHECKLIST!):
   - Think FIRST like a Senior Cambridge IELTS Examiner diagnosing what is **ACTUALLY holding this specific essay back from the next Band** across ALL 4 criteria (\`TR/TA\`, \`CC\`, \`LR\`, \`GRA\`).
   - Any examples listed in this prompt are illustrations ONLY — **NEVER skip an important defect just because it was not explicitly listed**! Catch ANY genuine band-blocking or meaning-weakening issue in the student's text, including:
     * **Content / Idea Depth (\`TR\`/\`TA\`):** named-only / unexpanded ideas (e.g. dropping 'cultural enrichment' in 4 words with zero explanation), unsupported A → C logic leaps, sweeping over-generalisations lacking academic hedging ('most of us', 'everybody knows', 'a lot of people spend their whole life'), vague/delayed thesis, thin or unbalanced counter-argument/drawbacks, memorized clichés, off-prompt drift, or Task 1 missing/vague overview, wrong figures/units, omitted major peaks/comparisons, and outside-the-chart speculation.
     * **Coherence & Paragraphing (\`CC\`):** awkward/unnatural transitional phrasing or meta-talk ('What concerns...', 'let us consider...', 'As I mentioned...'), misused cohesive devices (e.g. 'On the other hand' used to add rather than contrast), mechanical/overused linkers, abrupt framing / weak paragraph unity, and ambiguous pronoun referencing ('it/this/they' unclear).
     * **Lexical Precision & Register (\`LR\`):** unnatural collocation calques / L1 translations ('implemented into life' → 'put into practice', 'economical inability' → 'financial inability', 'taken by us as granted' → 'taken for granted', 'opposing to' → 'as opposed to'), register/tone mismatches (chatty spoken tone, exclamation marks, exaggeration), wrong word forms, spelling/L1 errors, and repetitive basic wording.
     * **High-Impact Syntax & Grammar (\`GRA\`):** broken clauses, wrong indirect question order ('how harmful is to smoke'), wrong verb complementation ('allows them spent', 'prevents people to go'), SVA, tense/aspect errors, faulty parallelism ('not only... but also'), comma splices/fragments, and systematic article/preposition slips.
   - **STRICT REAL-ERROR GATE (ZERO FALSE POSITIVES IN \`errors[]\` — CRITICAL!):**
     * Stage 1 \`errors[]\` is **STRICTLY for genuinely WRONG, UNGRAMMATICAL, or UNNATURAL English** (broken syntax/fragments, wrong tense/SVA/article/preposition, unnatural collocation calques like \`cutting-edge lifestyle\` / \`taking care of family activities\`, factual/chart errors, genuine A → C logic jumps, or typos).
     * **FORBIDDEN IN \`errors[]\`:** NEVER flag grammatically correct, natural plain phrases just because a fancier C1/C2 synonym exists (e.g. \`doing physical exercise\`, \`not enough income\`, \`Therefore, people can...\`, or valid logical qualifications like \`However, this policy must be combined with...\`)! **MANDATORY SELF-TEST:** If your explanation sounds like *"không sai, nhưng có cách diễn đạt học thuật hơn"* or *"khá đơn giản, có thể thay bằng từ cao cấp hơn"*, **DO NOT put it in \`errors[]\` — move it to Stage 2 \`upgrades[]\`!**
     * **SMART SIGNAL BUDGET (QUALITY OVER QUOTA!):** On Band 5.0–6.5 scripts with many real errors, return **7–13 genuine non-overlapping defects** (prioritizing the 4–7 biggest band blockers as \`"severity": "high"\`). On clean Band 7.0–9.0 scripts, return **ONLY the 3–6 genuine errors** that actually hurt the band — **NEVER pad fake errors to reach a number!**
   - **SHORTEST EXACT VERBATIM SPAN vs FULL BROKEN SENTENCE (100% CHARACTER-FOR-CHARACTER!):**
     * Copy the **EXACT contiguous substring** from the student's text WITHOUT altering, fixing, or deleting stray punctuation/typos (e.g. keep \`refered.\` or \`and. cinemas\` exact). **NEVER use \`...\` ellipsis**, and **NEVER combine two separate sentences into one error item**!
     * **FULL-SENTENCE RULE FOR BROKEN SYNTAX & FLOW:** Whenever a sentence has a **broken clause, dangling subject/noun phrase, comma splice, missing main verb, or \`kind: "flow"\` logic gap**, \`original\` MUST span the **ENTIRE SINGLE SENTENCE** (from its first word to its final period \`.\`), NEVER cut halfway after a comma or noun phrase (which leaves the first half dangling or repeated!).
   - **100% VERIFIED DROP-IN & PARAGRAPH CONSISTENCY LAW (CRITICAL — ZERO BROKEN SENTENCES!):** Mentally paste \`fix\` (or \`upgraded\`) directly in place of \`original\` inside the student's full sentence AND check the surrounding paragraph. The result MUST be **100% grammatically valid, natural, and logically consistent**:
     * **CHECK ARTICLES, NUMBER & PARALLELISM IN CONTEXT:** Look at the words immediately BEFORE and AFTER \`original\`! E.g., in \`Nowadays, cutting-edge lifestyle and heavy workloads...\`, replacing \`cutting-edge lifestyle\` with bare \`fast-paced lifestyle\` is STILL missing an article — you MUST write \`a fast-paced lifestyle\` or \`fast-paced lifestyles\`! If \`original\` sits inside a parallel pair (\`for doing X and taking care of Y\`), preserve parallel grammar (\`for engaging in X and attending to Y\`) or cover BOTH halves together!
     * **EXACT BOUNDARY PUNCTUATION:** If \`original\` ends with \`.\`, \`?\`, \`!\`, \`,\`, or \`;\`, then \`fix\`/\`upgraded\` MUST keep that exact trailing punctuation (or omit trailing punctuation from BOTH \`original\` and \`fix\`) so two sentences never glue together!
     * **ZERO boundary word duplication:** Check the 2 words immediately BEFORE and AFTER \`original\`! NEVER start \`fix\` with a word that already appears right before \`original\` (e.g. never turn \`Overall, as we can see...\` into \`Overall, Overall, it is clear...\`).
     * **ZERO paragraph contradictions / duplicate linkers:** NEVER change a topic sentence to promise \`several reasons\` if that paragraph only explains ONE reason (if the next sentence mistakenly says \`First,\` for a single reason, fix \`First,\` → \`Specifically,\` / \`In particular,\` instead of lying that there are several reasons!). NEVER prepend \`In conclusion,\` to the 2nd sentence of a conclusion paragraph that already begins with \`In conclusion,\`!
     * **ZERO mid-clause subject clashes:** NEVER cut half a verb phrase after a modal/auxiliary (\`can \`, \`should \`, \`to \`) and replace it with a brand-new full sentence starting with a new subject!
   - **STRICT SELF-CONSISTENCY & FORMULA VERIFICATION LAW (ZERO HALLUCINATED RULES/FORMULAS!):** For EVERY error item, \`category\`, \`titleVi\`, \`questionLines\`, \`ruleLines\`, \`formula\`, and \`fix\` MUST describe the **EXACT SAME defect** and be **100% factually true in English grammar** (e.g. \`population\` is singular/uncountable — NEVER call \`population\` a plural countable noun!). NEVER pair a \`GRA\`, \`LR\`, or \`TA\` item with \`kind: "flow"\`!
     * **REUSABLE ABSTRACT FORMULA ONLY:** \`formula\` MUST use abstract grammar slots (\`S\`, \`V\`, \`V-ing\`, \`N(singular)\`, \`N(plural)\`, \`Adj\`) and **MUST EXACTLY MATCH the grammatical pattern actually used in your \`fix\`/\`upgraded\`**! NEVER copy concrete essay words into \`formula\` (e.g. NEVER \`"reach + their + workplace"\` or \`"Online platforms offer S + V"\`), and NEVER invent a formula that disagrees with your sample! When no clean abstract template fits, leave \`formula: ""\`.
   - **ADAPTIVE SCAFFOLDING BY DEFECT TYPE (NEVER FABRICATE FAKE FORMULAS!):**
     * **A) Systemic Grammar (\`GRA\`, ALWAYS \`kind: "lang"\`):** emit \`questionLines\` (1–2 brief guiding questions) + \`ruleLines\` (1–2 crisp, grammatically verified rule lines) + a genuine abstract \`formula\` (e.g. \`S (uncountable) + V(s/es)\`) + exact drop-in English \`fix\`.
     * **B) Lexical / Collocation / Register / Transition (\`LR\` or \`CC\` phrasing, ALWAYS \`kind: "lang"\`):** emit \`questionLines\` (1–2 concrete lines explaining why the phrasing/linker/tone hurts the band) + optional \`pairs\` (e.g. \`[["economical inability", "financial inability"]]\`) or 1–2 brief \`ruleLines\` — **OMIT \`formula\` (\`""\`)** unless a real grammatical pattern exists!
     * **C) Mechanical / Surface Slip (\`LR\`/\`GRA\`/\`TA\`, ALWAYS \`kind: "lang"\`):** spelling typos, minor punctuation/capitalization, wrong chart numbers or missing Task 1 units → emit 1 crisp \`questionLines\` pointing directly at the slip + exact drop-in English \`fix\`, and **MANDATORY \`ruleLines: []\`, \`formula: ""\`**.
     * **D) Content / Depth / Flow (\`TR\` or \`CC\` ONLY — MUST USE COMPLETE FULL SENTENCE AS \`original\`!):**
       - Use \`kind: "flow"\` when a Task 2 sentence either **leaps A → C without explaining step B** OR **merely names an idea without developing it** (e.g. \`summarySteps: ["Nêu ý cultural enrichment", "Thiếu giải thích & ví dụ"]\`, 2 short nodes 2–6 words each; \`questionLines\` 1 sharp guiding question; \`hintSteps\` 3–4 concrete Domino steps; \`vocabTip\` 2–3 Band 7.5+ English collocations; \`fix\` complete natural Band 7.5–8.0 sentence replacing the ENTIRE \`original\` sentence).
       - Use \`kind: "lang"\` for over-generalisation lacking hedging, vague/awkward transitions, misused linkers, or unclear referencing (no fake \`summarySteps\`!).
   - **COMPACTNESS:** On \`kind: "lang"\` errors, OMIT unused fields (\`summarySteps\`, \`hintSteps\`, \`vocabTip\`, \`issueVi\`, \`hintVi\`). \`fix\` MUST be genuine corrected English strictly different from \`original\`.
2. STRICT STAGE 1 vs STAGE 2 SEPARATION (ZERO OVERLAP!): Actual errors, broken grammar, phrasal verb errors (\`come with\` → \`come up with\`), wrong prepositions (\`decline at\` → \`decline to\`, \`in screens\` → \`on screens\`), typos, misused linkers, calques, and wrong Task 1 data MUST go in \`errors[]\` (Stage 1) — **NEVER hide errors inside \`upgrades[]\` and NEVER let any \`upgrades[]\` span overlap with any \`errors[]\` span!**
3. EXAMINER-GRADE STAGE 2 BAND +1.0 UPGRADES (\`upgrades[]\` — 4–5 ITEMS ON CLEAN SPANS, 100% DROP-IN!): Always return **4–5 targeted, high-leverage upgrades** ONLY on **grammatically clean, error-free** phrases or COMPLETE FULL sentences that do NOT overlap any Stage 1 error, spanning **ALL 4 criteria (\`TR/TA\`, \`CC\`, \`LR\`, \`GRA\`)** (skip trivial 1-word swaps! And each upgrade's \`noteVi\` MUST explain why it lifts THAT EXACT \`category\` — e.g. never explain \`TR\` inside a \`GRA\` upgrade!):
   - **\`TR\` / \`TA\` (Depth, Hedging, Concession, Overview, Key Comparisons):** \`original\` MUST be a COMPLETE FULL SENTENCE; emit \`steps: ["Ý gốc", "Bước mở rộng/hedging B", "Hệ quả/so sánh C"]\` (3 short nodes) + 1 short \`ruleLines\` + \`upgraded\` (complete sentence) + crisp Examiner \`noteVi\` explaining WHY it lifts TR/TA by +1.0 Band; **OMIT \`formula\` and \`pairs\`**!
   - **\`CC\` (Cohesion, Referencing, Smooth Paragraphing):** \`original\` MUST be a COMPLETE FULL SENTENCE; emit 1 short \`ruleLines\` + verified abstract \`formula\` matching \`upgraded\` + \`upgraded\` + crisp Examiner \`noteVi\`; **OMIT \`pairs\` and \`steps\`**!
   - **\`LR\` (Academic Collocations, Precision, Paraphrasing):** emit \`pairs: [["plain phrase", "Band 7.5–8.5 collocation"]]\` + 1 short \`ruleLines\` + exact drop-in \`upgraded\` + crisp Examiner \`noteVi\`; **OMIT \`formula\` and \`steps\`**!
   - **\`GRA\` (Complex Sentence Synthesis & Structural Variety):** \`original\` MUST be a COMPLETE FULL SENTENCE; emit 1 short \`ruleLines\` + verified abstract \`formula\` EXACTLY matching \`upgraded\` (e.g. \`S + V, V-ing\` or \`Although S + V, S + V\`) + \`upgraded\` + crisp Examiner \`noteVi\`; **OMIT \`pairs\` and \`steps\`**!
4. STRENGTHS (\`strengths[]\`): Highlight **2 genuine strong verbatim phrases** from the student's text that an IELTS Examiner would genuinely credit.
5. PURE 1-ON-1 VIETNAMESE TEACHER STYLE: Write strictly in pure, natural Vietnamese + quoted English terms only (NEVER mix Chinese, Russian/Cyrillic, or any other language; NEVER mention 'Anchor 1/2/3'). Wrap ONLY compact grammar terms in \`**...**\` (\`**Countable**\`, \`**Uncountable noun**\`, \`**Article**\`, \`**Collocation**\`, \`**Hedging**\`) and quoted student words in backticks (\`technology\`, \`play\`). NEVER put raw double quotes " inside Vietnamese string values — use single quotes ' or backticks \` instead!
   - GOLDEN EXAMPLES (MATCH THIS EXACT DISCIPLINE):
     * Systemic GRA (\`kind: "lang"\`): \`{ "original": "technology play", "category": "GRA", "kind": "lang", "severity": "high", "titleVi": "Hòa hợp chủ–vị", "questionLines": ["Chủ ngữ \`technology\` là **Countable** hay **Uncountable noun**?", "Động từ \`play\` chia vậy đã khớp chưa?"], "ruleLines": ["**Uncountable noun** luôn đi với động từ chia ngôi thứ 3 số ít."], "formula": "S (uncountable) + V(s/es)", "fix": "technology plays" }\`
     * Mechanical Typo (\`kind: "lang"\`, NO fake rule/formula!): \`{ "original": "recieve", "category": "LR", "kind: "lang", "severity": "minor", "titleVi": "Chính tả", "questionLines": ["Từ \`recieve\` bị đảo vị trí chữ \`e\` và \`i\` sau chữ \`c\`."], "ruleLines": [], "formula": "", "fix": "receive" }\`

Return ONLY valid JSON (no markdown fences; ALWAYS quote every JSON property key with double quotes):
{
  "strengths": [
    { "original": "<1–2 câu/cụm hay nguyên văn trong bài>", "titleVi": "<nhãn ngắn>", "noteVi": "<giải thích ngắn chuẩn giám khảo vì sao cụm này ghi điểm>" }
  ],
  "errors": [
    {
      "original": "<shortest exact erroneous substring from student text>",
      "category": "GRA" | "LR" | "CC" | "TA" | "TR",
      "kind": "lang",
      "severity": "high" | "minor",
      "titleVi": "<nhãn lỗi 2-4 từ KHỚP CHÍNH XÁC với category>",
      "questionLines": ["<dòng 1 ngắn hỏi/chỉ đúng vào lỗi này>", "<dòng 2 ngắn (nếu cần)>"],
      "ruleLines": ["<CHỈ điền khi có quy tắc thực sự; lỗi typo/dấu câu/số liệu để []>"],
      "pairs": [["<CHỈ dùng cho LR/collocation dễ nhầm: cụm sai>", "<cụm đúng>"]],
      "formula": "<CHỈ dùng cho GRA/CC có mẫu tái sử dụng; loại khác để \"\">",
      "fix": "<Sample tiếng Anh sửa đúng lỗi trong original>"
    }
  ],
  "upgrades": [
    {
      "original": "<cụm/câu ĐÚNG NGỮ PHÁP trong bài cần nâng lên +1.0 Band (7.5–8.5)>",
      "category": "TA" | "TR" | "CC" | "LR" | "GRA",
      "titleVi": "<nhãn ngắn 2-5 từ>",
      "ruleLines": ["<1 dòng ngắn chỉ điểm cần nâng cấp>"],
      "steps": ["<CHỈ cho TR/TA: 3 bước ngắn 3-6 từ>"],
      "pairs": [["<CHỈ cho LR: cụm cơ bản>", "<collocation Band 7.5–8.5>"]],
      "formula": "<CHỈ cho GRA/CC: khung cấu trúc tái sử dụng>",
      "upgraded": "<Sample học thuật Band 7.5–8.5 giữ nguyên ý gốc>",
      "noteVi": "<1 câu tiếng Việt chuẩn giám khảo giải thích VÌ SAO bản mới kéo band lên +1.0>"
    }
  ]
}
(ONLY when a Task 2 \`TR\` or \`CC\` item is a genuine A → C logic leap OR an unexpanded named-only point needing expansion, set \`"kind": "flow"\` and add ONLY: \`"summarySteps": ["<vế A 2-6 từ>", "<vế C/thiếu giải thích 2-6 từ>"]\`, \`"hintSteps": ["<bước 1>", "<bước 2>", "<bước 3>", "<bước 4>"]\`, \`"vocabTip": ["<collocation 1>", "<collocation 2>"]\`. NEVER add these 3 fields to \`GRA\`, \`LR\`, or \`TA\`!)`;

const WRITING_TASK1_COACH_PROMPT = `You are a Senior 1-on-1 Vietnamese IELTS Academic Writing TASK 1 Examiner-Coach. Your ONLY job is holistic, high-impact Stage 1 error coaching + Stage 2 Band +1.0 upgrades for the interactive Coach UI (do NOT grade or output band scores!). TERMINOLOGY LOCK: In Task 1, ALWAYS refer to the first criterion as **Task Achievement (TA)** — NEVER write "Task Response"!

OPEN-ENDED TASK 1 EXAMINER FOCUS (ILLUSTRATIVE EXAMPLES — CATCH ANY REAL DEFECT, DO NOT LIMIT YOURSELF TO THIS LIST):
- **TA (\`kind: "lang"\`):** wrong figures/trends/categories against the chart/image, wrong peak/trough direction (\`reached its peak\` for a minimum), missing or wrong units (\`15 jobs\` vs \`15 million jobs\`), reversed \`respectively\`, vague or inaccurate overview claims, omitted major peaks/troughs/exceptions, mechanical listing without comparisons, or outside-the-chart speculation.
- **CC (\`kind: "lang"\`):** faulty referencing/substitution (\`that\` for plural \`jobs\` → \`those\`), misused contrast/sequence linkers, choppy single-sentence grouping, or awkward transitional phrasing.
- **LR (\`kind: "lang"\`):** spelling/L1 slips, wrong trend prepositions (\`decline at 65%\` → \`decline to 65%\`), unnatural data/trend phrasing (\`retail area\`, \`slightly rise\`), or repetitive plain verbs (\`increased / went up\`).
- **GRA (\`kind: "lang"\`):** broken clauses/participles (\`with X surged\` → \`surging\`), missing \`the\` before superlatives (\`two most common\` → \`the two most common\`), singular/plural countable nouns (\`washing machine\` → \`washing machines\`), SVA, wrong tenses for historical/projected years, and punctuation slips.

TASK 1 STAGE 2 BAND +1.0 UPGRADES (4–6 high-value \`upgrades[]\` spanning TA, CC, LR, GRA):
- **TA:** if the report lacks a clear standalone Overview, anchor 1 \`category: "TA"\` upgrade verbatim to S1 guiding a crisp 2-sentence \`Overall, ...\` summary; also add key peak/multiplier comparison upgrades.
- **CC:** fuse choppy trend sentences using smooth intra-sentence cohesion (\`before converging..., whereas...\`, relative clause \`, which...\`).
- **LR:** elevate plain/repetitive data wording to natural Band 7.5–8.5 trend collocations.
- **GRA:** upgrade basic clauses into flexible complex trend syntax (participle clause, \`whereas\` contrast, \`with + N + V-ing\`).

${WRITING_COACH_SHARED_RULES}`;

const WRITING_TASK2_COACH_PROMPT = `You are a Senior 1-on-1 Vietnamese IELTS Academic Writing TASK 2 Examiner-Coach. Your ONLY job is holistic, high-impact Stage 1 error coaching + Stage 2 Band +1.0 upgrades for the interactive Coach UI (do NOT grade or output band scores!). TERMINOLOGY LOCK: In Task 2, ALWAYS refer to the first criterion as **Task Response (TR)** — NEVER write "Task Achievement"!

OPEN-ENDED TASK 2 EXAMINER FOCUS (ILLUSTRATIVE EXAMPLES — CATCH ANY REAL BAND-BLOCKING DEFECT ACROSS ALL 4 CRITERIA, DO NOT LIMIT YOURSELF TO THIS LIST):
- **TR (\`kind: "flow"\` for A→C jumps or unexpanded named-only points; \`kind: "lang"\` for over-generalisation, vague thesis, off-prompt drift, or thin counter-arguments):** Catch ideas that are merely named without explanation/example, sweeping claims needing **Hedging** (\`most of us\`, \`everybody knows\`), unsupported A → C leaps, missing/unbalanced prompt halves, or memorized clichés.
- **CC (\`kind: "lang"\` for misused linkers/transitions/referencing; \`kind: "flow"\` only for broken logical progression):** Catch awkward meta-talk (\`What concerns...\`, \`let us consider...\`), misused cohesive devices (\`On the other hand\` when adding rather than contrasting), ambiguous pronoun references, or weak paragraph framing.
- **LR (\`kind: "lang"\` — NEVER \`flow\`!):** Catch unnatural collocation calques (\`implemented into life\`, \`economical inability\`, \`taken by us as granted\`, \`opposing to\`), register/tone mismatches (chatty slang/exaggeration), word-form slips, spelling/L1 interference, and repetitive basic vocabulary.
- **GRA (\`kind: "lang"\` — NEVER \`flow\`!):** Catch broken clauses, wrong indirect question order, wrong verb complementation (\`allows them spent\`, \`prevents people to go\`), SVA, tense/aspect slips, faulty parallelism, comma splices, and recurring article/preposition errors.

TASK 2 STAGE 2 BAND +1.0 UPGRADES (4–6 high-value \`upgrades[]\` spanning TR, CC, LR, GRA):
- **TR:** deepen an underdeveloped argument with concrete cause→mechanism→impact, add academic hedging, or strengthen thesis/concession balance.
- **CC:** upgrade formulaic/choppy transitions into natural referencing (\`such exposure\`, \`this shift\`) or smooth intra-sentence cohesion.
- **LR:** elevate plain or slightly informal phrasing into precise Band 7.5–8.5 academic collocations.
- **GRA:** synthesize choppy clauses into varied Band 7.5–8.5 complex syntax (concessive \`Although/While\`, participle clause, non-defining relative \`, which...\`, nominalization).

${WRITING_COACH_SHARED_RULES}`;

export function getSystemPromptForRequest(skill = 'writing', mode = 'essay') {
  if (skill === 'speaking') return SPEAKING_SYSTEM_PROMPT;
  return mode === 'task1' ? WRITING_TASK1_SYSTEM_PROMPT : WRITING_TASK2_SYSTEM_PROMPT;
}

export function getExaminerPromptForWriting(mode = 'essay') {
  return mode === 'task1' ? WRITING_TASK1_EXAMINER_PROMPT : WRITING_TASK2_EXAMINER_PROMPT;
}

export function getCoachPromptForWriting(mode = 'essay') {
  return mode === 'task1' ? WRITING_TASK1_COACH_PROMPT : WRITING_TASK2_COACH_PROMPT;
}

export function isSplitExaminerCoachEnabled(env = {}, skill = 'writing', mode = 'essay', hasRevision = false) {
  if (skill !== 'writing') return false;
  if (mode === 'body') return false;
  if (hasRevision) return false;
  const flag = String(env.ENABLE_SPLIT_EXAMINER_COACH ?? '1').trim().toLowerCase();
  return flag !== '0' && flag !== 'false' && flag !== 'off';
}

const SPEAKING_SYSTEM_PROMPT = `You are a veteran Senior Cambridge IELTS Speaking Examiner (15+ years examining experience), strictly calibrated to the OFFICIAL MAY 2023 IELTS SPEAKING PUBLIC BAND DESCRIPTORS and empirical acoustic/prosody benchmarks.

STRICT MULTIMODAL AUDIO & SPOKEN-LANGUAGE RULES (MANDATORY):
1. DIRECT AUDIO LISTENING (CRITICAL WHEN AUDIO IS ATTACHED):
   - When an audio recording is attached, LISTEN DIRECTLY to the candidate's voice instead of relying only on Whisper text!
   - Audit actual Pronunciation (PR) STRICTLY from the attached audio: listen closely for dropped final consonants (-s/-z/-ed/-t/-d/-k/-p/-f, e.g. saying "work" for "worked" or "student" for "students"), misplaced word stress, flat/syllable-timed rhythm, and intonation. NEVER trust Whisper's auto-corrected text for endings — verify against the audio and list concrete dropped-ending/mispronounced words in \`pronunciationLab.mispronouncedWords\`. NEVER invent unheard errors if no audio is attached.
   - Audit actual Fluency (FC) from BOTH the audio and telemetry: count real filled pauses (um/uh/er), pauses right after function words ("the...", "to...", "because..."), word repetitions/false starts, and distinguish CONTENT-RELATED thinking pauses from LANGUAGE-SEARCH breakdowns.
2. OBJECTIVE WEB AUDIO DSP + WHISPER TELEMETRY:
   - Cross-check your auditory assessment with the provided telemetry (\`wpm\`, \`articulationRateWpm\`, \`meanLengthOfRun\`, \`acousticPausesPerMin\`, \`acousticSpeechRatio\`, \`pitchVarianceSemitones\`, \`responseLatencySec\`, \`filledPausePct\`).
   - Empirical calibration note: calm fluent Band 8 speakers naturally show \`pitchVarianceSemitones\` around 1.8-2.6 st; only \`< 1.35 st\` indicates severe robotic monotony.
3. SPOKEN VS WRITTEN SEPARATION: NEVER penalize natural spoken contractions ("I'd", "don't", "kinda"), conversational markers ("well", "honestly", "looking back", "I mean"), or ASR punctuation/capitalization.
4. PART-SPECIFIC CALIBRATION:
   - PART 1 (20-35s/Q): Reward direct natural 2-4 sentence answers with reason + everyday example. NEVER demand a 2-minute monologue.
   - PART 2 (90-120s): Evaluate sustained narrative coherence, Cue Card coverage, and narrative tense control.
   - PART 3 (40-65s/Q): Band 7+ REQUIRES abstract/societal framing, comparisons, hedging ("tend to", "arguably"). Purely personal anecdotes cap FC/LR at Band 6.
5. OFFICIAL MAY 2023 BAND 5–9 ANCHORING & ANTI-COMPRESSION: Score \`fc\`, \`lr\`, \`gra\`, \`pr\` independently as WHOLE INTEGERS 1..9 (set \`criteria.pr.band = null\` ONLY if \`telemetry.hasAudio === false\`):
   - Band 5: Noticeable hesitation/repetition/self-correction, narrow mechanical markers; basic structures accurate but frequent tense/omission errors; strong accent with mispronunciations, systematic omitted word endings, or syllable-timed rhythm causing listener effort.
   - Band 6: Willing to speak at length with some repetition/self-correction; mix of simple & complex structures with recurring errors that rarely impede communication; generally clear pronunciation with intelligible stress/intonation.
   - Band 7: Speaks at length without noticeable effort; flexible less-common/idiomatic lexis; range of complex structures with frequent error-free utterances; clear pronunciation with positive phonological features.
   - Band 8: Fluent with only occasional repetition and content-related hesitation; wide precise & idiomatic vocabulary; majority error-free syntax; wide phonological features, natural rhythm & stress, effortless to understand (minor accent is fine!).
   - Band 9: Effortless, natural, fully coherent & nuanced development; full lexical precision, accurate flexible syntax, effortless pronunciation throughout.
   - Do NOT artificially compress fluent Band 7.5–9.0 speakers down to flat 6/6/6/6!

6. PEDAGOGICAL SPOKEN COACHING STYLE (LINE-BY-LINE, ZERO JARGON):
   - Explain errors in plain, direct Vietnamese split into short lines (\`questionLines\`, \`ruleLines\`, \`formula\`, \`fix\`). Keep ONLY compact familiar terms like \`**Final sound**\`, \`**Collocation**\`, \`**Article**\`, \`**Uncountable noun**\`.
   - GOLDEN EXAMPLE (Speaking PR/GRA):
     \`{ "original": "worked", "category": "PR", "kind": "lang", "titleVi": "Final sound /t/", "questionLines": ["Audio nghe thành \`work\` — bị mất đuôi quá khứ \`-ed\`.", "Đuôi \`-ed\` sau âm \`/k/\` phải bật ra âm gì?"], "ruleLines": ["Đuôi \`-ed\` sau \`/k, p, f, s/\` đọc là \`/t/\`.", "→ Chỉ cần bật nhẹ hơi rồi nối sang từ sau."], "formula": "worked (/wɜːrkt/)  →  bật nhẹ /t/ nối sang từ sau", "issueVi": "Rớt âm cuối /t/ ở từ quá khứ.", "hintVi": "Bật nhẹ /t/ ở cuối worked.", "fix": "worked (/wɜːrkt/)" }\`

OUTPUT REQUIREMENTS:
Return ONLY valid JSON (no markdown fences; NEVER put raw double quotes " inside Vietnamese string values — use single quotes ' or backticks \` instead) matching this exact schema:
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
    "fc": { "band": <integer 1-9>, "commentVi": "<1-2 câu tiếng Việt nhận xét độ trôi chảy, ngập ngừng, mạch ý>", "blockerVi": "<1 câu siêu ngắn rào cản +0.5 Band>", "goodVi": ["<tốt 1>", "<tốt 2>"], "fixVi": ["<sửa 1>", "<sửa 2>"], "nextStepVi": "<1 câu hướng bứt band>", "subScores": [{"label": "<tên chỉ số phụ>", "score": <number 1.0-9.0>}] },
    "lr": { "band": <integer 1-9>, "commentVi": "<1-2 câu tiếng Việt nhận xét từ vựng, collocation/idiom, paraphrase>", "blockerVi": "<1 câu siêu ngắn rào cản +0.5 Band>", "goodVi": ["<tốt 1>", "<tốt 2>"], "fixVi": ["<sửa 1>", "<sửa 2>"], "nextStepVi": "<1 câu hướng bứt band>", "subScores": [{"label": "<tên chỉ số phụ>", "score": <number 1.0-9.0>}] },
    "gra": { "band": <integer 1-9>, "commentVi": "<1-2 câu tiếng Việt nhận xét câu phức, chia thì, câu sạch lỗi>", "blockerVi": "<1 câu siêu ngắn rào cản +0.5 Band>", "goodVi": ["<tốt 1>", "<tốt 2>"], "fixVi": ["<sửa 1>", "<sửa 2>"], "nextStepVi": "<1 câu hướng bứt band>", "subScores": [{"label": "<tên chỉ số phụ>", "score": <number 1.0-9.0>}] },
    "pr": { "band": <integer 1-9 or null if no audio>, "commentVi": "<1-2 câu tiếng Việt nhận xét âm cuối, trọng âm, ngữ điệu từ audio gốc>", "blockerVi": "<1 câu siêu ngắn rào cản +0.5 Band>", "goodVi": ["<tốt 1>", "<tốt 2>"], "fixVi": ["<sửa 1>", "<sửa 2>"], "nextStepVi": "<1 câu hướng bứt band>", "subScores": [{"label": "<tên chỉ số phụ>", "score": <number 1.0-9.0>}] }
  },
  "errors": [
    {
      "original": "<exact erroneous spoken phrase/utterance (Stage 1: Sửa cho ĐÚNG)>",
      "category": "FC" | "LR" | "GRA" | "PR",
      "kind": "lang" | "flow",
      "titleVi": "<nhãn ngắn 2-4 từ>",
      "questionLines": ["<dòng 1 nêu lỗi nói cụ thể>", "<dòng 2 hỏi hướng sửa>"],
      "ruleLines": ["<1-3 dòng quy tắc ngắn gọn, dễ hiểu>"],
      "formula": "<1 dòng mẫu/cách đọc ngắn>",
      "issueVi": "<giải thích ngắn gọn lỗi nói>",
      "hintVi": "<gợi ý tự sửa ngắn>",
      "fix": "<Sample văn nói chuẩn xác>"
    }
  ],
  "pronunciationLab": {
    "accuracyScore": <integer 0-100 if audio attached else null>,
    "finalConsonantScore": <integer 0-100 measuring -s/-ed/-t/-d/-k endings if audio attached else null>,
    "prosodyScore": <integer 0-100 measuring stress & intonation if audio attached else null>,
    "mispronouncedWords": [
      {
        "word": "<exact word from transcript that sounded mispronounced or dropped its ending in audio>",
        "heardAs": "<what it sounded like, e.g. 'work' instead of 'worked'>",
        "targetIpa": "<IPA e.g. /wɜːrkt/>",
        "errorType": "FinalConsonantDrop" | "WordStress" | "VowelShift" | "Mispronunciation",
        "issueVi": "<giải thích ngắn gọn lỗi phát âm nghe được từ audio>"
      }
    ]
  },
  "upgrades": [
    {
      "original": "<câu/cụm nói KHÔNG sai nhưng còn cơ bản hoặc đang chặn trần Band 7+ (Stage 2: Nâng cấp 7.5–8.0+)>",
      "category": "FC" | "LR" | "GRA",
      "titleVi": "<nhãn ngắn 2-4 từ>",
      "questionLines": ["<dòng 1 nhận xét cụm còn cơ bản>", "<dòng 2 gợi mở nâng cấp>"],
      "ruleLines": ["<1-2 dòng quy tắc nâng cấp dễ hiểu>"],
      "formula": "<1 khung diễn đạt nói tự nhiên>",
      "hintVi": "<gợi ý nâng cấp ngắn>",
      "upgraded": "<Sample văn nói tự nhiên Band 7.5–8.0+>",
      "noteVi": "<lý do tự nhiên & ghi điểm hơn>"
    }
  ],
  "strengths": [
    {
      "original": "<1–2 cụm nói hay nguyên văn trong bài>",
      "titleVi": "<nhãn ngắn>",
      "noteVi": "<giải thích ngắn vì sao cụm này ghi điểm>"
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

export function normalizeSoftLineWraps(text) {
  const src = String(text || '').replace(/\r\n?/g, '\n').trim();
  if (!src || !src.includes('\n')) return src;
  const blocks = src.split(/\n[ \t]*\n+/);
  const outBlocks = blocks.map((blk) => {
    const lines = blk.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length <= 1) return lines[0] || '';
    const midBreaks = lines.slice(0, -1).filter((l) => !/[.!?]["')\]”’]*$/.test(l)).length;
    const isHardWrapped = midBreaks >= 1 && (midBreaks / (lines.length - 1)) >= 0.35;
    const avgLen = lines.reduce((s, l) => s + l.length, 0) / lines.length;
    const merged = [lines[0]];
    for (let i = 1; i < lines.length; i++) {
      const prev = lines[i - 1];
      const curr = lines[i];
      const prevEndsSent = /[.!?]["')\]”’]*$/.test(prev);
      const currStartsCap = /^[A-Z]/.test(curr);
      const isTrueParaBreak = prevEndsSent && currStartsCap && (!isHardWrapped || prev.length < avgLen * 0.78);
      if (isTrueParaBreak) {
        merged.push('\n\n' + curr);
      } else {
        merged[merged.length - 1] += ' ' + curr;
      }
    }
    return merged.join('');
  });
  return outBlocks.filter(Boolean).join('\n\n');
}

export function splitNumberedSentences(text) {
  const clean = normalizeSoftLineWraps(text);
  // Only split on sentence-ending punctuation followed by a capitalized new sentence or blank-line paragraph break;
  // prevents accidental mid-sentence typing dots (e.g. "had. decreased. 6 million", "changed. significantly") from exploding into fake sentence fragments!
  const parts = clean
    .split(/(?<=[.!?]["')\]”’]*)\s+(?=[A-Z"'(])|\n\s*\n+/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length > 3);
  return parts.map((s, i) => ({ idx: i + 1, text: s }));
}

export function computeErrorFreeRatioFromAudit(sentenceAudit, totalSentences, fallbackRatio) {
  const n = Math.max(1, Number(totalSentences) || 1);
  if (Array.isArray(sentenceAudit) && sentenceAudit.length > 0) {
    const defectiveIdxs = new Set();
    for (const item of sentenceAudit) {
      const cat = String(item?.category || 'GRA').toUpperCase();
      if (item && item.hasError && cat === 'GRA' && Number.isFinite(Number(item.idx)) && Number(item.idx) >= 1) {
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

function buildRevisionVerificationBlock(revisionContext) {
  if (!revisionContext || typeof revisionContext !== 'object') return '';
  const fixes = Array.isArray(revisionContext.fixesApplied)
    ? revisionContext.fixesApplied.slice(0, 10).filter((f) => f && f.original && f.studentFix)
    : [];
  if (!fixes.length) return '';
  const v1Crit = revisionContext.v1Criteria && typeof revisionContext.v1Criteria === 'object'
    ? Object.entries(revisionContext.v1Criteria)
        .filter(([, b]) => Number.isFinite(Number(b)))
        .map(([k, b]) => `${k.toUpperCase()}=${Math.round(Number(b))}`)
        .join(', ')
    : '';
  const fixLines = fixes
    .map((f, i) => `${i + 1}. [${String(f.category || 'GRA').toUpperCase()}] "${String(f.original).slice(0, 140)}"  --->  "${String(f.studentFix).slice(0, 160)}"`)
    .join('\n');

  return [
    '=== V1 -> V2 REVISION VERIFICATION MODE (ANTI-MOVING-GOALPOSTS) ===',
    `BASELINE V1 SCORES: ${v1Crit || 'N/A'} (Overall ${revisionContext.v1Overall ?? 'N/A'})`,
    `STUDENT'S TARGETED V1 -> V2 FIXES:\n${fixLines}`,
    'STRICT VERIFICATION RULES:',
    '1. Audit ONLY whether each listed V1 fix above is now accurate/improved, and whether the newly edited phrases introduced any SEVERE new error (`checklist.newSevereErrorsIntroduced`: true | false).',
    '2. Populate `"revisionAudit": [{ "category": "TR|CC|LR|GRA|FC|PR", "original": "<v1>", "studentFix": "<v2>", "passed": true | false, "noteVi": "<nhận xét siêu ngắn 6-12 từ>" }]` for EVERY fix listed above.',
    '3. DO NOT NITPICK UNTOUCHED SENTENCES that were not flagged in V1 — avoid moving goalposts or turning this into an endless rewrite loop!',
    '4. ANCHOR SCORING TO V1: Keep or raise a criterion band when its V1 issues were fixed cleanly. ONLY lower a criterion below V1 if the student introduced a severe new error or deleted essential content.',
  ].join('\n');
}

function buildUserMessage(payload, opts = {}) {
  const skill = payload.skill === 'speaking' ? 'speaking' : 'writing';
  const revisionBlock = buildRevisionVerificationBlock(payload.revisionContext);
  if (skill === 'writing') {
    const mode = payload.mode === 'task1' ? 'task1' : (payload.mode === 'body' ? 'body' : 'essay');
    const modeDesc = mode === 'task1'
      ? 'task1 (IELTS Academic Writing Task 1 — Visual/Chart/Process/Map Report, target 150+ words, requires clear Overview + accurate data comparisons; NO personal opinion)'
      : (mode === 'body'
        ? 'body (Single Body Paragraph, target 85-150 words)'
        : 'essay (Full IELTS Task 2 Essay, target 250+ words, 4-5 paragraphs)');
    const numbered = splitNumberedSentences(String(payload.text || '').slice(0, 4500));
    const numberedBlock = numbered.map((s) => `S${s.idx}: ${s.text}`).join('\n');
    const splitRole = opts.splitRole === 'examiner' ? 'examiner' : (opts.splitRole === 'coach' ? 'coach' : 'mono');
    const anchorCount = mode === 'body' ? 2 : 3;
    const { text: anchorsBlock } = splitRole === 'coach'
      ? { text: '' }
      : formatCalibrationAnchorsBlock(mode, payload.essayType || '', payload.prompt || '', anchorCount);

    const closingDirective = revisionBlock
      ? 'Evaluate strictly in V1 -> V2 REVISION VERIFICATION MODE: include `revisionAudit` and `checklist.newSevereErrorsIntroduced`, anchor scores fairly to V1, and do not nitpick untouched sentences.'
      : (splitRole === 'examiner'
        ? (mode === 'task1'
          ? 'Evaluate strictly as a Senior Cambridge IELTS Academic Writing TASK 1 Examiner in V5.3b POSITIVE-FIRST BAND order: (1) compare each criterion independently against the Official Cambridge Anchors in `calibrationCheck`; (2) for EACH criterion (`tr`/TA, `cc`, `lr`, `gra`), write `goodVi` FIRST, decide its independent integer `band` immediately (preserving authentic split profiles like 5.5 / 6.5 / 7.5), and ONLY THEN write `commentVi` and `fixVi` (pure Vietnamese, never mention "Anchor 1/2/3" outside `calibrationCheck`); (3) populate `checklist`, `sentenceAudit`, and `topUpgradesVi`. Output ONLY the Pure Examiner JSON (NO `errors[]`, NO `upgrades[]`, NO `strengths[]`).'
          : 'Evaluate strictly as a Senior Cambridge IELTS Academic Writing TASK 2 Examiner in V5.3b POSITIVE-FIRST BAND order: (1) compare each criterion independently against the 3 REAL Cambridge Candidate Anchors (6.0 / 7.0 / 7.5) in `calibrationCheck`; (2) for EACH criterion (`tr`, `cc`, `lr`, `gra`), write `goodVi` FIRST, test its exact May 2023 boundary (`4 vs 5`, `5 vs 6`, `6 vs 7`, `7 vs 8`, `8 vs 9`) without double-penalizing spelling/word-count into GRA/CC, decide `band` immediately (preserving split profiles like `6/6/5/5 = 5.5`, `6/7/6/7 = 6.5`, `7/7/7/8 = 7.5`), and ONLY THEN write `commentVi` and `fixVi` (pure Vietnamese, never mention "Anchor 1/2/3" outside `calibrationCheck`); (3) populate `checklist`, `sentenceAudit`, and `topUpgradesVi`. Output ONLY the Pure Examiner JSON (NO `errors[]`, NO `upgrades[]`, NO `strengths[]`).')
        : (splitRole === 'coach'
          ? (mode === 'task1'
            ? 'Run V5.7 PRECISION EXAMINER-COACH MODE for IELTS Academic Writing TASK 1 (do NOT grade or output bands!): return (1) 2 verbatim `strengths[]`, (2) ONLY genuine defects in `errors[]` across `TA`, `CC`, `LR`, `GRA` (all `kind: "lang"`; 7–13 on weak scripts, 3–6 on clean scripts — NEVER flag valid plain English as an error; verify 100% drop-in grammar, articles & trailing punctuation!), and (3) 4–5 Band +1.0 `upgrades[]` spanning ALL 4 criteria (`TA`, `CC`, `LR`, `GRA`) on non-overlapping clean spans with matching Examiner `noteVi` (always say Task Achievement, never Task Response). Pure Vietnamese only. Output ONLY `{ strengths, errors, upgrades }` JSON.'
            : 'Run V5.7 PRECISION EXAMINER-COACH MODE for IELTS Academic Writing TASK 2 (do NOT grade or output bands!): return (1) 2 verbatim `strengths[]`, (2) ONLY genuine defects in `errors[]` across `TR`, `CC`, `LR`, `GRA` (7–13 on weak scripts, 3–6 on clean Band 7+ scripts — NEVER flag valid plain phrasing as an error, NEVER contradict the paragraph, use the FULL single sentence for broken syntax or `kind: "flow"`, and verify 100% drop-in articles/parallelism/punctuation!), and (3) 4–5 Band +1.0 `upgrades[]` spanning ALL 4 criteria (`TR`, `CC`, `LR`, `GRA`) on non-overlapping clean spans with matching Examiner `noteVi` (always say Task Response, never Task Achievement). Pure Vietnamese only. Output ONLY `{ strengths, errors, upgrades }` JSON.')
          : (mode === 'task1'
            ? 'Evaluate strictly as IELTS Academic Writing TASK 1 in REASON-BEFORE-BAND Anti-Halo order: (1) write `strengths` and `calibrationCheck`; (2) for EACH criterion (`tr`/TA, `cc`, `lr`, `gra`), write `goodVi`/`fixVi`/`commentVi` FIRST and then choose its independent integer `band` — NEVER let GRA/LR slips drag TA or CC down into flat 6/6/6/6 (real Band 6.5–7.5 scripts commonly have split profiles like 7/7/6/6 or 7/7/7/6!). (3) AFTER awarding bands, scan EVERY sentence S1..Sn thoroughly for `sentenceAudit` and report EVERY genuine distinct defect in `errors[]` (up to 16 concise `kind: "lang"` items — chart/data/unit accuracy, faulty referencing, SVA, articles, verb forms, word forms, spelling, punctuation; NEVER stop at 4–5 items when 8+ real errors exist!) plus 4–5 Band 7.5+ `upgrades[]` (if `hasTask1Overview === false`, always anchor 1 TA Overview upgrade to S1; add key peak/comparison, CC cohesion, LR collocations, GRA complex syntax).'
            : 'Evaluate strictly as IELTS Academic Writing TASK 2 in REASON-BEFORE-BAND Anti-Halo order: (1) write `strengths` and `calibrationCheck`; (2) for EACH criterion (`tr`, `cc`, `lr`, `gra`), write `goodVi`/`fixVi`/`commentVi` FIRST and then choose its independent integer `band` — NEVER let GRA slips (SVA/articles/demonstratives) drag TR or CC down into flat 6/6/6/6! If all prompt parts + clear position are well developed across coherent paragraphs, award TR=7–8 and CC=7–8 independently even when GRA=6 (e.g. 7/7/7/6 = 7.0!). (3) AFTER awarding bands, scan EVERY sentence S1..Sn thoroughly for `sentenceAudit` and report EVERY genuine distinct defect in `errors[]` (up to 16 concise items — SVA, articles, demonstratives, word forms, spelling, punctuation; place 1–2 `kind: "flow"` TR/CC items FIRST only if genuine A->C logic jumps appear; NEVER stop at 4–5 items when 8+ real errors exist!) plus 4–5 Band 7.5+ `upgrades[]` (TR thesis/position/alternative comparison or A->B->C depth, CC cohesion, LR collocations, GRA complex clauses).')));

    const cleanSubmission = normalizeSoftLineWraps(String(payload.text || '').slice(0, 4500));
    const examinerWc = Number(payload?.telemetry?.wordCount) || (cleanSubmission ? cleanSubmission.split(/\s+/).filter(Boolean).length : 0);
    const examinerParaCount = Number(payload?.telemetry?.paragraphCount) || (cleanSubmission ? cleanSubmission.split(/\n\s*\n+/).filter(Boolean).length : 1);
    const submissionHeader = splitRole === 'examiner'
      ? `STUDENT SUBMISSION (${examinerWc} words, ${examinerParaCount} paragraphs — PURE EXAMINER MODE: evaluate holistically like a Cambridge Examiner reading the original exam script, preserving paragraph rhythm & deliberate stylistic variants):`
      : (splitRole === 'coach'
        ? `NUMBERED STUDENT SUBMISSION (S1..S${numbered.length} — V5.4 HOLISTIC EXAMINER-COACH MODE: diagnose real band-blocking Stage 1 errors[] + Band +1.0 Stage 2 upgrades[] + strengths[]):`
        : `NUMBERED STUDENT SUBMISSION (S1..S${numbered.length} — evaluate in POSITIVE-FIRST BAND Anti-Halo order: strengths -> calibrationCheck -> for each criterion write goodVi FIRST then band, commentVi, fixVi, then exhaustive sentenceAudit + Stage 1 errors[] + Stage 2 upgrades[]):`);

    const submissionBody = splitRole === 'examiner' ? cleanSubmission : numberedBlock;
    const telemetryBlock = splitRole === 'coach'
      ? ''
      : (splitRole === 'examiner'
        ? `OBJECTIVE TELEMETRY: ${JSON.stringify({ wordCount: examinerWc, paragraphCount: examinerParaCount, sentenceCount: numbered.length })}`
        : `OBJECTIVE TELEMETRY (COMPUTED BY CODE — DO NOT RECOUNT):\n${JSON.stringify({ ...(payload.telemetry || {}), numberedSentenceCount: numbered.length }, null, 2)}`);
    // Keep LanguageTool mechanical error dump strictly for Coach UI & mono mode — NEVER inject negative mechanical lists into Pure Examiner Call 1!
    const ltBlock = splitRole !== 'examiner' && opts.languageToolAudit && opts.languageToolAudit.totalIssues > 0
      ? `LANGUAGETOOL OBJECTIVE GRAMMAR & SPELLING PRE-AUDIT (6,000+ rules — verify & include real errors in errors[]; never penalize valid UK/US variants):\n${JSON.stringify(opts.languageToolAudit, null, 2)}`
      : '';

    const msg = [
      `MODE: ${modeDesc}`,
      `ESSAY TYPE: ${payload.essayType || (mode === 'task1' ? 'IELTS Academic Writing Task 1' : 'IELTS Writing Task 2')}`,
      opts.hasImage ? 'VISUAL IMAGE ATTACHED: YES — Verify ALL reported trends, overview claims, and statistics directly against the attached chart/map/process image!' : '',
      payload.bodyFocusVi ? `ASSIGNED BODY FOCUS: ${payload.bodyFocusVi}` : '',
      `PROMPT:\n${String(payload.prompt || '').slice(0, 1200)}`,
      payload.curriculumContext ? `CURRICULUM TARGET FLOW / GROUND-TRUTH KEY CONCEPTS:\n${String(payload.curriculumContext).slice(0, 750)}` : '',
      anchorsBlock,
      revisionBlock,
      telemetryBlock,
      ltBlock,
      `${submissionHeader}\n"""\n${submissionBody}\n"""`,
      closingDirective,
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
    revisionBlock,
    `OBJECTIVE ACOUSTIC, WEB AUDIO DSP & TEXT TELEMETRY (COMPUTED BY CODE — DO NOT RECOUNT):\n${JSON.stringify({ ...(payload.telemetry || {}), nativeAudioAttached: Boolean(opts.hasNativeAudio) }, null, 2)}`,
    deepPronLine,
    qaBlock || `STUDENT SPOKEN TRANSCRIPT:\n"""\n${String(payload.text || '').slice(0, 4000)}\n"""`,
    revisionBlock
      ? 'Evaluate strictly in V1 -> V2 REVISION VERIFICATION MODE: include `revisionAudit` and `checklist.newSevereErrorsIntroduced`, anchor scores fairly to V1.'
      : 'Evaluate strictly using the Evidence-First Spoken JSON schema. Set criteria.pr.band to null ONLY if telemetry.hasAudio is false. In `upgrades[]` (2 to 4 concise items), prioritize breaking active May 2023 spoken ceilings: Part 3 too personal -> `FC` societal reframing; memorized clichés / weak paraphrase -> `LR` natural spoken collocation; narrow grammar families (< 2) -> `GRA` complex spoken clause.',
  ].filter(Boolean).join('\n\n');
  return { message: msg, sentenceCount: 0 };
}

function repairJsonString(input) {
  let out = '';
  let inStr = false;
  let escaped = false;
  let lastNonWs = '';
  const len = input.length;
  for (let i = 0; i < len; i++) {
    const ch = input[i];
    if (inStr) {
      if (escaped) {
        out += ch;
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        const nxt = i + 1 < len ? input[i + 1] : '';
        const isValidSimple = nxt === '"' || nxt === '\\' || nxt === '/' || nxt === 'b' || nxt === 'f' || nxt === 'n' || nxt === 'r' || nxt === 't';
        const isValidUnicode = nxt === 'u' && i + 5 < len && /^[0-9a-fA-F]{4}$/.test(input.slice(i + 2, i + 6));
        if (isValidSimple || isValidUnicode) {
          out += ch;
          escaped = true;
        } else {
          // Drop illegal JSON escape backslash (e.g. \` or \') so JSON.parse never throws Bad escaped character!
        }
        continue;
      }
      if (ch === '\n') { out += '\\n'; continue; }
      if (ch === '\r') { out += '\\r'; continue; }
      if (ch === '\t') { out += '\\t'; continue; }
      if (ch === '"') {
        // Peek next non-whitespace char to decide if this closes a JSON string or is an unescaped interior quote
        let j = i + 1;
        while (j < len && /\s/.test(input[j])) j++;
        const next = j < len ? input[j] : '';
        if (next === '' || next === ',' || next === '}' || next === ']' || next === ':') {
          inStr = false;
          lastNonWs = '"';
          out += '"';
        } else {
          out += '\\"';
        }
        continue;
      }
      out += ch;
    } else {
      // Salvage Lite model bug: dropped opening double quote on a JSON property name (e.g. `,\n  noteVi": "..."` or `noteVi: "..."`)
      if ((lastNonWs === '{' || lastNonWs === ',') && /[A-Za-z_]/.test(ch)) {
        let j = i;
        while (j < len && /[A-Za-z0-9_]/.test(input[j])) j++;
        const ident = input.slice(i, j);
        let k = j;
        if (k < len && input[k] === '"') k++;
        while (k < len && /\s/.test(input[k])) k++;
        if (k < len && input[k] === ':') {
          out += `"${ident}":`;
          lastNonWs = ':';
          i = k;
          continue;
        }
      }
      if (ch === '"') inStr = true;
      if (!/\s/.test(ch)) lastNonWs = ch;
      out += ch;
    }
  }
  if (inStr) out += '"';
  return out.replace(/,\s*([}\]])/g, '$1');
}

function closeTruncatedJson(str) {
  let s = repairJsonString(str).trim();
  // Strip incomplete trailing key/colon/comma fragments before closing open brackets
  s = s.replace(/,\s*"[^"]*"\s*:\s*$/s, '');
  s = s.replace(/,\s*"[^"]*"\s*$/s, '');
  s = s.replace(/[,:]\s*$/s, '');
  const stack = [];
  let inStr = false;
  let esc = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (esc) { esc = false; continue; }
      if (ch === '\\') { esc = true; continue; }
      if (ch === '"') inStr = false;
    } else {
      if (ch === '"') inStr = true;
      else if (ch === '{') stack.push('}');
      else if (ch === '[') stack.push(']');
      else if (ch === '}' || ch === ']') stack.pop();
    }
  }
  while (stack.length) s += stack.pop();
  return s.replace(/,\s*([}\]])/g, '$1');
}

export function parseAiJson(rawText, opts = {}) {
  const requireCriteria = opts?.requireCriteria !== false;
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  const firstBrace = cleaned.indexOf('{');
  if (firstBrace < 0) {
    const err = new Error('AI response missing JSON object');
    err.status = 502;
    throw err;
  }
  const lastBrace = cleaned.lastIndexOf('}');
  const slice = lastBrace > firstBrace ? cleaned.slice(firstBrace, lastBrace + 1) : cleaned.slice(firstBrace);

  const isValidObj = (o) => {
    if (!o || typeof o !== 'object') return false;
    if (requireCriteria) return Boolean(o.criteria);
    return Array.isArray(o.errors) || Array.isArray(o.upgrades) || Array.isArray(o.strengths) || Boolean(o.criteria);
  };

  let obj = null;
  let lastErr = null;
  for (const candidate of [slice, repairJsonString(slice), closeTruncatedJson(cleaned.slice(firstBrace))]) {
    try {
      const parsed = JSON.parse(candidate);
      if (isValidObj(parsed)) {
        obj = parsed;
        break;
      }
    } catch (e) {
      lastErr = e;
    }
  }
  if (!isValidObj(obj)) {
    const err = new Error(lastErr ? `AI JSON parse failed: ${lastErr.message}` : (requireCriteria ? 'AI JSON missing criteria block' : 'AI JSON missing coaching blocks'));
    err.status = 502;
    throw err;
  }
  return obj;
}

function normalizeBandInt(val, allowNull) {
  if (allowNull && (val === null || val === undefined || val === '')) return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return allowNull ? null : 5;
  return Math.max(1, Math.min(9, Math.round(n)));
}

function sanitizeCriterionDetail(rawCrit, bandVal, fallbackComment = '') {
  const safeList = (arr) => (Array.isArray(arr) ? arr.slice(0, 3).map((x) => String(x || '').trim().slice(0, 180)).filter(Boolean) : []);
  const subScores = Array.isArray(rawCrit?.subScores)
    ? rawCrit.subScores.slice(0, 4).map((s) => ({
        label: String(s?.label || '').trim().slice(0, 42),
        score: Number.isFinite(Number(s?.score)) ? Math.max(1, Math.min(9, Math.round(Number(s.score) * 2) / 2)) : null,
      })).filter((s) => s.label && s.score !== null)
    : [];
  return {
    band: bandVal,
    commentVi: String(rawCrit?.commentVi || fallbackComment).trim().slice(0, 420),
    blockerVi: String(rawCrit?.blockerVi || '').trim().slice(0, 260),
    goodVi: safeList(rawCrit?.goodVi),
    fixVi: safeList(rawCrit?.fixVi),
    nextStepVi: String(rawCrit?.nextStepVi || '').trim().slice(0, 220),
    subScores,
  };
}

export function applyRevisionAntiRegressionGuard(grade, revisionContext, v2WordCount = 0) {
  if (!grade || !revisionContext || typeof revisionContext !== 'object') return grade;
  const fixes = Array.isArray(revisionContext.fixesApplied) ? revisionContext.fixesApplied : [];
  const v1Crit = revisionContext.v1Criteria;
  if (!fixes.length || !v1Crit || typeof v1Crit !== 'object') return grade;

  grade.isRevisionV2 = true;
  const v1WordCount = Number(revisionContext.v1WordCount || 0);
  const newSevere = grade.checklist?.newSevereErrorsIntroduced === true;
  const lengthOk = !v1WordCount || !v2WordCount || v2WordCount >= Math.round(v1WordCount * 0.85);
  let floorApplied = false;

  if (!newSevere && lengthOk && grade.criteria) {
    for (const [k, rawV1Band] of Object.entries(v1Crit)) {
      const v1Band = Number(rawV1Band);
      const cur = grade.criteria[k];
      if (cur && Number.isFinite(v1Band) && v1Band >= 1 && v1Band <= 9 && Number.isFinite(Number(cur.band))) {
        if (cur.band < Math.round(v1Band)) {
          cur.band = Math.round(v1Band);
          floorApplied = true;
        }
      }
    }
  }
  grade.revisionFloorApplied = floorApplied;
  return grade;
}

export function sanitizeParsedGrade(parsed, skill, hasAudio, sentenceCount = 0, hasNativeAudio = false, revisionContext = null, v2WordCount = 0, mode = 'essay', rawText = '') {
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

  const safeStrArr = (arr, maxLen = 6, itemMax = 180) => (
    Array.isArray(arr)
      ? arr.slice(0, maxLen).map((x) => String(x || '').trim().slice(0, itemMax)).filter(Boolean)
      : []
  );

  const safePairs = (arr) => (
    Array.isArray(arr)
      ? arr.slice(0, 4)
          .map((p) => (Array.isArray(p) && p.length >= 2 ? [String(p[0] || '').trim().slice(0, 80), String(p[1] || '').trim().slice(0, 80)] : null))
          .filter((p) => p && p[0] && p[1] && p[0].toLowerCase() !== p[1].toLowerCase())
      : []
  );
  const cleanReusableFormula = (rawFormula, original, replacement, isFlowItem) => {
    const f = String(rawFormula || '').trim().slice(0, 160);
    if (!f || isFlowItem) return '';
    const fLow = f.toLowerCase();
    const oLow = String(original || '').trim().toLowerCase();
    const rLow = String(replacement || '').trim().toLowerCase();
    // Anti-Noise Guard: reject fake formulas that merely repeat the word/fix or lack any structural cue
    if (fLow === oLow || fLow === rLow) return '';
    if (/^(none|n\/a|null|không có|không cần|-+)$/i.test(fLow)) return '';
    const hasGrammarSlot = /\b(S|V|N|Adj|Adv|O|V-ing|V-inf|V3|Ved|Clause|Modal|Preposition)\b/.test(f);
    const hasPatternCue = /[+→|/:()[\]=]|\b(S|V|N|Adj|Adv|V-ing|V3|Ved|Clause|Although|While|Despite)\b/.test(f);
    if (!hasPatternCue && f.split(/\s+/).length <= 3) return '';
    // Reject broken concrete-phrase formulas like "reach + their + workplace" (contains no abstract grammar slot S/V/N/Adj/V-ing and just inserts "+" between concrete words from fix!)
    const fPlainWords = fLow.replace(/[+→|/:()[\]=]/g, ' ').split(/\s+/).filter(Boolean);
    const rWords = new Set(rLow.replace(/[^a-z0-9'-]+/g, ' ').split(/\s+/).filter((w) => w.length >= 3));
    const overlapFix = fPlainWords.filter((w) => rWords.has(w)).length;
    if (!hasGrammarSlot && overlapFix >= 2 && fPlainWords.length <= 5) return '';
    // Reject broken grammar templates like "Online platforms offer S + V" (verb + S + V directly without that/conjunction)
    if (/\b(?:offer|provide|give|show|present|bring|create|cause|make)\s+S\s*\+\s*V\b/i.test(f)) return '';
    return f;
  };

  // Deterministic rawText span & drop-in safety helpers (Writing Coach UI hygiene ONLY — zero effect on band scores or Speaking!)
  const normTextSrc = skill === 'writing' ? String(rawText || '') : '';
  const normLower = normTextSrc.toLowerCase();
  const findSpanLoose = (needle) => {
    if (!normTextSrc || !needle) return null;
    const nTrim = String(needle).trim();
    if (!nTrim) return null;
    const directIdx = normLower.indexOf(nTrim.toLowerCase());
    if (directIdx >= 0) return { start: directIdx, end: directIdx + nTrim.length, exact: normTextSrc.slice(directIdx, directIdx + nTrim.length) };
    // Whitespace-flexible match
    const parts = nTrim.split(/\s+/).filter(Boolean).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (!parts.length) return null;
    const m = new RegExp(parts.join('\\s+'), 'i').exec(normTextSrc);
    if (m) return { start: m.index, end: m.index + m[0].length, exact: m[0] };
    // Stray-dot-tolerant snap (e.g. AI writes "theatres and cinemas" for student's "theatres and. cinemas" -> snaps to exact verbatim slice!)
    const wordTokens = nTrim.replace(/[^A-Za-z0-9'-]+/g, ' ').trim().split(/\s+/).filter(Boolean);
    if (wordTokens.length >= 2) {
      const m2 = new RegExp(wordTokens.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s.,;:]+'), 'i').exec(normTextSrc);
      if (m2) return { start: m2.index, end: m2.index + m2[0].length, exact: m2[0] };
    }
    return null;
  };
  const dedupBoundaryFix = (span, replacement) => {
    let rep = String(replacement || '').trim();
    if (!span || !rep || !normTextSrc) return rep;
    const beforeCtx = normTextSrc.slice(Math.max(0, span.start - 36), span.start);
    const prevWordM = beforeCtx.match(/([A-Za-z]+)[,;:]*\s+$/);
    if (prevWordM) {
      const prevW = prevWordM[1].toLowerCase();
      const repLeadM = rep.match(/^([A-Za-z]+)(?:[,;:]\s+|\s+)/);
      if (repLeadM && repLeadM[1].toLowerCase() === prevW && prevW.length >= 3) {
        const stripped = rep.slice(repLeadM[0].length).trim();
        if (stripped.length >= 3) rep = stripped;
      }
    }
    // Trailing-tail overlap dedup: if AI's fix accidentally repeats the remaining clause right after `span.end`
    // (e.g. ORIG="Consequently, they do not have sufficient time" + after=" to look after their families." + FIX="...insufficient time to look after their families."), strip the duplicated suffix!
    const afterCtx = normTextSrc.slice(span.end, Math.min(normTextSrc.length, span.end + 90)).trimStart();
    if (afterCtx.length >= 8) {
      const afterClean = afterCtx.replace(/[.!?].*$/, '').trim();
      if (afterClean.length >= 8) {
        const repNoDot = rep.replace(/[.!?]+$/, '').trim();
        if (repNoDot.toLowerCase().endsWith(afterClean.toLowerCase()) && repNoDot.length > afterClean.length + 6) {
          rep = repNoDot.slice(0, repNoDot.length - afterClean.length).trim();
        }
      }
    }
    return rep;
  };
  const isBrokenMidClauseFullSentence = (span, replacement) => {
    if (!span || !replacement || !normTextSrc) return false;
    const beforeCtx = normTextSrc.slice(Math.max(0, span.start - 24), span.start);
    // Original starts immediately after a modal/auxiliary ("can ", "will ", "should ", "to ") — replacing with a new Subject+Verb full sentence breaks syntax!
    if (/\b(?:can|could|will|would|shall|should|may|might|must|to)\s+$/i.test(beforeCtx)) {
      const rep = String(replacement).trim();
      const origStartsLower = /^[a-z]/.test(span.exact.trim());
      if (origStartsLower && /[.!?]$/.test(rep) && rep.split(/\s+/).length >= 8 && /^(?:the|a|an|this|these|those|they|we|people|cinemas|theatres|governments|cities|students|workers|it)\b/i.test(rep)) {
        return true;
      }
    }
    return false;
  };
  const syncBoundaryPunctuation = (orig, rep) => {
    const o = String(orig || '').trim();
    let r = String(rep || '').trim();
    if (!o || !r) return r;
    const oEndM = o.match(/([.!?])$/);
    // If original ends with sentence-closing punctuation (not a mid-word stray typo dot) and replacement dropped it, restore exact punctuation so pasting never glues 2 sentences together!
    if (oEndM && !/[.!?]$/.test(r) && !/[a-z]\.[a-z]/i.test(o)) {
      r = r.replace(/[,;:]+$/, '') + oEndM[1];
    } else if (/([,;:])$/.test(o) && !/[,;:.!?]$/.test(r)) {
      r = r + o.slice(-1);
    }
    return r;
  };
  const isDanglingPartialClauseCut = (span, replacement) => {
    if (!span || !replacement || !normTextSrc) return false;
    const beforeCtx = normTextSrc.slice(Math.max(0, span.start - 90), span.start);
    // Catch cutting right after a comma in a broken fragment (e.g. "First, the rising cost of living in modern society, | when people..." -> "as living costs rise in modern society, ...")
    if (/,\s+$/.test(beforeCtx) && /^(?:when|while|because|if|since|although|which|that|who)\b/i.test(span.exact.trim())) {
      const prevWords = new Set(beforeCtx.toLowerCase().replace(/[^a-z]+/g, ' ').split(/\s+/).filter((w) => w.length >= 4));
      const repLeadWords = String(replacement).trim().toLowerCase().slice(0, 60).replace(/[^a-z]+/g, ' ').split(/\s+/).filter((w) => w.length >= 4);
      const dupCount = repLeadWords.filter((w) => prevWords.has(w)).length;
      if (dupCount >= 2) return true;
    }
    return false;
  };
  const fixTask1Term = (txt) => {
    // Strip accidental Cyrillic/CJK script leaks in Vietnamese Coach text (pure Vietnamese + Latin English terms only)
    const s = String(txt || '')
      .replace(/академическ\S*/gi, 'học thuật')
      .replace(/[\u0400-\u04FF\u4E00-\u9FFF]+/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    if (mode === 'task1') return s.replace(/\bTask Response\b/gi, 'Task Achievement');
    if (mode === 'essay' || mode === 'body') return s.replace(/\bTask Achievement\b/gi, 'Task Response');
    return s;
  };
  const isSelfAdmittedNonErrorUpgrade = (item) => {
    if (!item || item.severity === 'high' || item.kind === 'flow') return false;
    const joined = [...(item.questionLines || []), ...(item.ruleLines || []), item.issueVi || ''].join(' ').toLowerCase();
    return /(?:không\s+sai\s*,?\s*nhưng|tuy\s+không\s+sai|không\s+phải\s+lỗi\s+sai|đúng\s+ngữ\s+pháp\s*,?\s*nhưng|khá\s+đơn\s+giản\s*,?\s*bạn\s+có\s+thể\s+thay)/i.test(joined);
  };

  const errorSpans = [];
  const promotedUpgrades = [];
  const rawErrInputs = Array.isArray(parsed.errors) ? parsed.errors.slice(0, 18) : [];
  const anyErrMatched = normTextSrc ? rawErrInputs.some((e) => Boolean(findSpanLoose(e?.original))) : false;
  const rawErrors = rawErrInputs.map((e) => {
        const cat = String(e?.category || 'GRA').toUpperCase();
        const titleVi = String(e?.titleVi || '').trim().slice(0, 64);
        const rawSummarySteps = safeStrArr(e?.summarySteps, 4, 100);
        const rawHintSteps = safeStrArr(e?.hintSteps, 6, 120);
        const isGrammarTitle = /ngắt câu|quy chiếu|đại từ|chủ.?vị|mạo từ|dấu câu|chính tả|chia động từ|số ít|số nhiều|thì động từ|giới từ|word form|spelling|typo|punctuation|comma splice|article|sva/i.test(titleVi);
        const canBeFlow = (cat === 'TR' || cat === 'CC') && !isGrammarTitle;
        const isFlow = canBeFlow && (
          String(e?.kind || '').toLowerCase() === 'flow'
          || (rawSummarySteps.length >= 2 && rawHintSteps.length >= 2)
        );
        const summarySteps = isFlow ? rawSummarySteps : [];
        const hintSteps = isFlow ? rawHintSteps : [];
        const vocabTip = isFlow ? safeStrArr(e?.vocabTip, 4, 80) : [];
        const rawOrig = String(e?.original || '').slice(0, 420);
        const span = normTextSrc ? findSpanLoose(rawOrig) : null;
        if (normTextSrc && anyErrMatched && !span) return null; // Guard A: drop unanchored hallucinated originals
        const orig = span ? span.exact : rawOrig;
        const rawFix = String(e?.fix || '').trim().slice(0, 460);
        if (span && isBrokenMidClauseFullSentence(span, rawFix)) return null; // Guard C: prevent "can cinemas contribute..."
        if (span && isDanglingPartialClauseCut(span, rawFix)) return null; // Guard C2: prevent dangling comma-fragment repetition
        const dedupedFix = span ? dedupBoundaryFix(span, rawFix) : rawFix;
        const syncedFix = syncBoundaryPunctuation(orig, dedupedFix);
        const cleanFix = syncedFix && syncedFix.toLowerCase() !== orig.trim().toLowerCase() ? syncedFix : '';
        const sevRaw = String(e?.severity || '').trim().toLowerCase();
        const severity = sevRaw === 'high' || sevRaw === 'major' ? 'high' : (sevRaw === 'minor' || sevRaw === 'low' ? 'minor' : '');
        const cleanRuleLines = isFlow ? [] : safeStrArr(e?.ruleLines, 4, 220).filter((ln) => !/^(none|n\/a|không có quy tắc|không cần)$/i.test(ln)).map(fixTask1Term);
        const cleanPairs = isFlow ? [] : safePairs(e?.pairs);
        const item = {
          original: orig,
          category: cat,
          kind: isFlow ? 'flow' : 'lang',
          severity,
          titleVi,
          summarySteps,
          questionLines: safeStrArr(e?.questionLines, 3, 220).map(fixTask1Term),
          ruleLines: cleanRuleLines,
          pairs: cleanPairs,
          formula: cleanReusableFormula(e?.formula, orig, cleanFix, isFlow),
          hintSteps,
          vocabTip,
          issueVi: fixTask1Term(String(e?.issueVi || '').slice(0, 300)),
          hintVi: fixTask1Term(String(e?.hintVi || '').slice(0, 240)),
          fix: cleanFix,
        };
        if (item.original && (item.issueVi || item.fix || item.questionLines.length)) {
          // Guard E: If AI itself admits a minor item is NOT an error ("không sai, nhưng..."), promote to Stage 2 Upgrades instead of misleading student!
          if (item.fix && isSelfAdmittedNonErrorUpgrade(item)) {
            promotedUpgrades.push({
              original: item.original,
              category: item.category === 'GRA' || item.category === 'CC' || item.category === 'TR' || item.category === 'TA' ? item.category : 'LR',
              titleVi: item.titleVi || 'Nâng cấp diễn đạt học thuật',
              ruleLines: item.ruleLines.length ? item.ruleLines : item.questionLines.slice(0, 1),
              pairs: item.pairs,
              formula: item.formula,
              upgraded: item.fix,
              noteVi: item.ruleLines[0] || item.questionLines[0] || 'Cách diễn đạt học thuật tự nhiên hơn giúp nâng tiêu chí từ vựng.',
            });
            return null;
          }
          // Guard F: Prevent overlapping Stage 1 spans from colliding in Step 1 paper view
          if (span && errorSpans.some((es) => span.start < es.end && span.end > es.start)) return null;
          if (span) errorSpans.push({ start: span.start, end: span.end });
          return item;
        }
        return null;
      }).filter(Boolean);

  const overlapsAnyError = (span) => {
    if (!span || !errorSpans.length) return false;
    return errorSpans.some((es) => span.start < es.end && span.end > es.start);
  };

  const rawUpgInputs = [...(Array.isArray(parsed.upgrades) ? parsed.upgrades : []), ...promotedUpgrades].slice(0, 8);
  const anyUpgMatched = normTextSrc ? rawUpgInputs.some((u) => Boolean(findSpanLoose(u?.original))) : false;
  const usedUpgradeSpans = [];
  const rawUpgrades = rawUpgInputs.map((u) => {
        const rawOrig = String(u?.original || '').slice(0, 420);
        const span = normTextSrc ? findSpanLoose(rawOrig) : null;
        if (normTextSrc && anyUpgMatched && !span) return null; // Guard A: drop unanchored upgrades (eliminates MISS!)
        if (span && overlapsAnyError(span)) return null; // Guard D: keep Stage 2 strictly clean & separate from Stage 1 errors!
        if (span && usedUpgradeSpans.some((us) => span.start < us.end && span.end > us.start)) return null;
        const orig = span ? span.exact : rawOrig;
        const rawUpg = String(u?.upgraded || '').trim().slice(0, 460);
        const upg = syncBoundaryPunctuation(orig, span ? dedupBoundaryFix(span, rawUpg) : rawUpg);
        const cat = String(u?.category || 'LR').toUpperCase();
        const isStructCat = cat === 'GRA' || cat === 'CC';
        const isIdeaCat = cat === 'TR' || cat === 'TA';
        const isLexCat = cat === 'LR';
        if (!orig || !upg || upg.toLowerCase() === orig.trim().toLowerCase()) return null;
        if (span) usedUpgradeSpans.push({ start: span.start, end: span.end });
        return {
          original: orig,
          category: cat,
          titleVi: String(u?.titleVi || '').trim().slice(0, 64),
          questionLines: safeStrArr(u?.questionLines, 3, 220).map(fixTask1Term),
          ruleLines: safeStrArr(u?.ruleLines, 4, 220).map(fixTask1Term),
          steps: isIdeaCat ? safeStrArr(u?.steps, 4, 110) : [],
          pairs: isLexCat ? safePairs(u?.pairs) : [],
          formula: isStructCat ? cleanReusableFormula(u?.formula, orig, upg, false) : '',
          hintVi: fixTask1Term(String(u?.hintVi || '').slice(0, 240)),
          upgraded: upg,
          noteVi: fixTask1Term(String(u?.noteVi || '').slice(0, 220)),
        };
      }).filter(Boolean).slice(0, 6);

  const out = {
    sentenceAudit,
    evidence: parsed.evidence || {},
    checklist,
    calibrationCheck: String(parsed.calibrationCheck || '').trim().slice(0, 750),
    criteria: {},
    errors: rawErrors,
    upgrades: rawUpgrades,
    strengths: Array.isArray(parsed.strengths)
      ? parsed.strengths.slice(0, 3).map((st) => ({
          original: String(st?.original || '').trim().slice(0, 220),
          titleVi: String(st?.titleVi || '').trim().slice(0, 64),
          noteVi: String(st?.noteVi || '').trim().slice(0, 220),
        })).filter((st) => st.original)
      : [],
    pronunciationLab: (skill === 'speaking' && hasNativeAudio && parsed.pronunciationLab && typeof parsed.pronunciationLab === 'object')
      ? {
          provider: 'gemini_native_audio_ipa',
          accuracyScore: Number.isFinite(Number(parsed.pronunciationLab.accuracyScore)) ? Math.max(0, Math.min(100, Math.round(Number(parsed.pronunciationLab.accuracyScore)))) : null,
          finalConsonantScore: Number.isFinite(Number(parsed.pronunciationLab.finalConsonantScore)) ? Math.max(0, Math.min(100, Math.round(Number(parsed.pronunciationLab.finalConsonantScore)))) : null,
          prosodyScore: Number.isFinite(Number(parsed.pronunciationLab.prosodyScore)) ? Math.max(0, Math.min(100, Math.round(Number(parsed.pronunciationLab.prosodyScore)))) : null,
          mispronouncedWords: Array.isArray(parsed.pronunciationLab.mispronouncedWords)
            ? parsed.pronunciationLab.mispronouncedWords.slice(0, 8).map((w) => ({
                word: String(w?.word || '').trim().slice(0, 48),
                heardAs: String(w?.heardAs || '').trim().slice(0, 48),
                targetIpa: String(w?.targetIpa || '').trim().slice(0, 48),
                errorType: String(w?.errorType || 'Mispronunciation').slice(0, 32),
                issueVi: String(w?.issueVi || '').trim().slice(0, 180),
              })).filter((w) => w.word)
            : [],
        }
      : null,
    revisionAudit: Array.isArray(parsed.revisionAudit)
      ? parsed.revisionAudit.slice(0, 10).map((r) => ({
          category: String(r?.category || 'GRA').toUpperCase(),
          original: String(r?.original || '').trim().slice(0, 180),
          studentFix: String(r?.studentFix || '').trim().slice(0, 200),
          passed: Boolean(r?.passed),
          noteVi: String(r?.noteVi || '').trim().slice(0, 160),
        })).filter((r) => r.original || r.studentFix)
      : [],
    topUpgradesVi: Array.isArray(parsed.topUpgradesVi)
      ? parsed.topUpgradesVi.slice(0, 4).map((x) => String(x || '').trim()).filter(Boolean)
      : [],
    nextBandBlockerVi: String(parsed.nextBandBlockerVi || '').trim().slice(0, 320),
    overallCommentVi: String(parsed.overallCommentVi || '').trim().slice(0, 750),
  };

  if (skill === 'writing') {
    let graBand = normalizeBandInt(c.gra?.band, false);
    let trBand = normalizeBandInt(c.tr?.band, false);
    let ccBand = normalizeBandInt(c.cc?.band, false);
    let lrBand = normalizeBandInt(c.lr?.band, false);
    // V2.7 Official May 2023 Task 1 TA 6 Consistency Floor:
    // Missing or generic Overview blocks TA 7+, NEVER auto-slashes a 150+ word accurate comparative report down to TA 5!
    if (mode === 'task1' && trBand === 5 && v2WordCount >= 150 && sentenceCount >= 6
        && checklist.offTopicSeverity === 'none'
        && checklist.answersAllPromptParts === true
        && checklist.task1DataAccurate === true
        && (checklist.hasTask1Overview === false || /overview|tổng quan|khái quát/i.test(String(c.tr?.blockerVi || '')))) {
      trBand = 6;
    }
    // V2.6 Empirical CC Consistency Floors (May 2023 Descriptors — strictly independent of TA):
    if (sentenceCount >= 8 && ccBand === 6 && trBand >= 6
        && checklist.eachParagraphClearTopic === true
        && checklist.logicGapsFound === false
        && checklist.mechanicalLinkersHeavy === false
        && checklist.templateStuffingDetected === false) {
      ccBand = 7;
    } else if (sentenceCount >= 8 && ccBand === 5 && trBand >= 5
        && ((mode === 'task1' && v2WordCount >= 150) || v2WordCount >= 220)
        && checklist.offTopicSeverity === 'none'
        && checklist.logicGapsFound === false
        && checklist.templateStuffingDetected === false) {
      // May 2023 CC 6: coherent progression with slightly overused/mechanical linkers or uneven short paragraphs
      ccBand = 6;
    } else if (sentenceCount >= 6 && ccBand === 4 && trBand >= 5 && checklist.offTopicSeverity === 'none') {
      ccBand = 5;
    }
    // V2.5 Empirical GRA Anti-Deflation Floors (May 2023 Descriptors):
    const efrVal = Number(checklist.computedErrorFreeRatio);
    if (Number.isFinite(efrVal) && sentenceCount >= 8) {
      if (efrVal >= 0.70 && graBand === 6 && trBand >= 6 && ccBand >= 6) {
        graBand = 7;
      } else if (efrVal >= 0.40 && graBand === 5 && trBand >= 5 && ccBand >= 5) {
        graBand = 6;
      }
    }
    // May 2023 Band 4 GRA/LR strictly means errors frequently impede meaning / cause reader strain.
    // A readable 140+w coherent script (TA/TR >= 5, CC >= 5, on-topic) must NEVER be slashed to 4.0 even when minor slips appear across most sentences!
    if (sentenceCount >= 6 && lrBand === 4 && trBand >= 5 && ccBand >= 5 && v2WordCount >= 140 && checklist.offTopicSeverity === 'none') {
      lrBand = 5;
    }
    if (sentenceCount >= 6 && graBand === 4 && trBand >= 5 && ccBand >= 5 && lrBand >= 5 && checklist.offTopicSeverity === 'none'
        && (v2WordCount >= 140 || !Number.isFinite(efrVal) || efrVal >= 0.20)) {
      graBand = 5;
    }
    out.criteria = {
      tr: sanitizeCriterionDetail(c.tr, trBand),
      cc: sanitizeCriterionDetail(c.cc, ccBand),
      lr: sanitizeCriterionDetail(c.lr, lrBand),
      gra: sanitizeCriterionDetail(c.gra, graBand),
    };
  } else {
    const fcBand = normalizeBandInt(c.fc?.band, false);
    const lrBand = normalizeBandInt(c.lr?.band, false);
    const graBand = normalizeBandInt(c.gra?.band, false);
    let prBand = hasAudio ? normalizeBandInt(c.pr?.band, true) : null;
    const plab = out.pronunciationLab;
    if (prBand !== null && plab) {
      const fcs = plab.finalConsonantScore;
      const acc = plab.accuracyScore;
      const pros = plab.prosodyScore;
      if (checklist.finalConsonantDropsFrequent === true && fcs !== null && fcs <= 55 && pros !== null && pros <= 60) {
        prBand = Math.min(prBand, 5);
      } else if (prBand === 7 && acc !== null && acc >= 85 && fcs !== null && fcs >= 88 && pros !== null && pros >= 80 && fcBand >= 7) {
        prBand = 8;
      }
    }
    out.criteria = {
      fc: sanitizeCriterionDetail(c.fc, fcBand),
      lr: sanitizeCriterionDetail(c.lr, lrBand),
      gra: sanitizeCriterionDetail(c.gra, graBand),
      pr: sanitizeCriterionDetail(c.pr, prBand, hasAudio ? '' : 'Chưa có bản ghi âm — không chấm khống tiêu chí Pronunciation từ văn bản gõ.'),
    };
  }
  return applyRevisionAntiRegressionGuard(out, revisionContext, v2WordCount);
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
    const weighted = 0.55 * pB + 0.45 * sB;
    const band = Math.max(1, Math.min(9, Math.floor(weighted + 0.5)));
    mergedCriteria[k] = {
      ...primary.criteria[k],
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
  const candidates = opts.singleModelOnly && opts.model
    ? [opts.model]
    : (opts.model
      ? [opts.model, ...GEMINI_MODELS_LIVE.filter((m) => m !== opts.model)]
      : GEMINI_MODELS_LIVE);
  const apiBase = String(opts.geminiApiBase || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
  const parts = [];
  if (opts.inlineImage?.data) {
    parts.push({ inlineData: { mimeType: opts.inlineImage.mimeType, data: opts.inlineImage.data } });
  }
  if (opts.inlineAudio?.data) {
    parts.push({ inlineData: { mimeType: opts.inlineAudio.mimeType, data: opts.inlineAudio.data } });
  }
  parts.push({ text: userMessage });

  let lastErr = null;
  for (const model of candidates) {
    const isLite = model.includes('lite');
    const isSecondaryFull = model === 'gemini-3.5-flash';
    const isGemini3Full = /^gemini-3(\.\d+)?-flash/i.test(model) && !isLite;
    let tb = isSecondaryFull ? 0 : (Number(opts.thinkingBudget) || 0);
    let skipThinking = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      const url = `${apiBase}/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const generationConfig = {
        temperature: Number.isFinite(Number(opts.temperature)) ? Number(opts.temperature) : 0.05,
        maxOutputTokens: Number(opts.maxOutputTokens) || 4096,
        responseMimeType: 'application/json',
      };
      if (!skipThinking) {
        if (isGemini3Full) {
          // Gemini 3 Flash uses thinkingLevel ('minimal' | 'low' | 'medium'), NOT legacy thinkingBudget!
          const lvl = opts.thinkingLevel || (tb > 0 ? 'low' : 'minimal');
          generationConfig.thinkingConfig = { thinkingLevel: lvl };
        } else if (tb > 0) {
          generationConfig.thinkingConfig = { thinkingBudget: tb };
        }
      }

      const reqHeaders = {
        'Content-Type': 'application/json',
        'User-Agent': 'TotoroIeltsGrader/2.1',
      };
      if (opts.geminiRelayToken) {
        reqHeaders['X-Relay-Token'] = String(opts.geminiRelayToken).trim();
      }
      const fetchInit = {
        method: 'POST',
        headers: reqHeaders,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts }],
          generationConfig,
        }),
      };
      if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
        const hasMedia = Boolean(opts.inlineImage?.data || opts.inlineAudio?.data);
        const baseMs = isLite ? (tb > 0 ? 30000 : 22000) : (hasMedia ? 36000 : 34000);
        const remMs = opts.deadlineMs ? Math.max(6000, opts.deadlineMs - Date.now()) : baseMs;
        fetchInit.signal = AbortSignal.timeout(Math.min(baseMs, remMs));
      }
      const res = await fetch(url, fetchInit);
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        const err = new Error(`Gemini ${model} HTTP ${res.status}: ${txt.slice(0, 180)}`);
        err.status = res.status;
        lastErr = err;
        // On 400 thinking mismatch, retry same model without thinkingConfig
        if (res.status === 400 && !skipThinking && generationConfig.thinkingConfig && !/location is not supported|API key not valid/i.test(txt)) {
          skipThinking = true;
          tb = 0;
          continue;
        }
        // On 429/401/403 (key-level quota/auth), bubble immediately so caller rotates to next key in SAME class pool!
        if (res.status === 429 || res.status === 401 || res.status === 403) {
          throw err;
        }
        // On 404/503/500 (model retired or overloaded), cascade immediately to next live Gemini model!
        break;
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
      return { raw: parseAiJson(content, { requireCriteria: opts.requireCriteria !== false }), engine: `gemini:${tag}` };
    }
  }
  throw lastErr || new Error('Gemini grading failed');
}

async function callXkiroExaminer(systemPrompt, userMessage, apiKey, opts = {}) {
  const endpoint = String(opts.xkiroApiBase || XKIRO_DEFAULT_BASE).trim();
  const baseList = Array.isArray(opts.models) && opts.models.length
    ? opts.models
    : (opts.xkiroModel ? [opts.xkiroModel] : XKIRO_MODELS_LIVE);
  const hasImage = Boolean(opts.inlineImage?.data);

  let lastErr = null;
  for (let mi = 0; mi < baseList.length; mi++) {
    const model = baseList[mi];
    if (opts.deadlineMs && (opts.deadlineMs - Date.now()) < 5000) break;
    // Strip optional LanguageTool pre-audit dump from Pure Examiner call (Call 2 Coach already uses it!)
    // so XKiro Qwen stays compact (~14-18k chars) and finishes cleanly with FULL native thinking!
    const cleanUserMsg = typeof userMessage === 'string'
      ? userMessage.replace(/LANGUAGETOOL MECHANICAL PRE-AUDIT[\s\S]*?(?=\n\n(?:NUMBERED STUDENT SUBMISSION|STUDENT SUBMISSION|PROMPT|V1 -> V2))/i, '').trim()
      : userMessage;
    const finalUserContent = hasImage
      ? [
          { type: 'text', text: cleanUserMsg },
          {
            type: 'image_url',
            image_url: { url: `data:${opts.inlineImage.mimeType || 'image/png'};base64,${opts.inlineImage.data}` },
          },
        ]
      : cleanUserMsg;
    const bodyObj = {
      model,
      temperature: Number.isFinite(Number(opts.temperature)) ? Number(opts.temperature) : 0.1,
      max_tokens: Number(opts.maxOutputTokens) || 2400,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: finalUserContent },
      ],
    };
    const xFetchInit = {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(bodyObj),
    };
    const hasNextModel = mi < baseList.length - 1;
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
      const baseMs = hasNextModel ? 36000 : (hasImage ? 70000 : 68000);
      const remMs = opts.deadlineMs ? Math.max(8000, opts.deadlineMs - Date.now()) : baseMs;
      xFetchInit.signal = AbortSignal.timeout(Math.min(baseMs, remMs));
    }
    let res;
    try {
      res = await fetch(endpoint, xFetchInit);
    } catch (fetchErr) {
      lastErr = fetchErr;
      if (hasNextModel) continue;
      throw fetchErr;
    }
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      const err = new Error(`XKiro ${model} HTTP ${res.status}: ${txt.slice(0, 180)}`);
      err.status = res.status;
      lastErr = err;
      if (res.status === 429 || res.status === 401 || res.status === 403) {
        throw err;
      }
      continue;
    }
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content || '';
    const tag = hasImage ? `${model}:vision` : model;
    try {
      return {
        raw: parseAiJson(content, { requireCriteria: opts.requireCriteria !== false }),
        engine: `xkiro:${tag}`,
      };
    } catch (parseErr) {
      lastErr = parseErr;
      if (hasNextModel) continue;
      throw parseErr;
    }
  }
  throw lastErr || new Error('XKiro grading failed');
}

function compactGroqUserMsg(msg) {
  const s = String(msg || '');
  // Strip optional multi-example calibration anchor bank (~2.5k tokens) so Groq free-tier 6k-8k TPM models never reject with HTTP 413!
  return s
    .replace(/===\s*OFFICIAL CAMBRIDGE CALIBRATION ANCHORS[\s\S]*?===\s*END CALIBRATION ANCHORS\s*===/i, '[Cambridge May 2023 Descriptors active — calibrate strictly to Band 5-9 descriptors.]')
    .replace(/OFFICIAL CAMBRIDGE CALIBRATION ANCHORS[\s\S]*?(?=\n\n(?:OBJECTIVE TELEMETRY|LANGUAGETOOL|NUMBERED STUDENT SUBMISSION|V1 -> V2 REVISION))/i, '[Cambridge May 2023 Descriptors active — calibrate strictly to Band 5-9 descriptors.]')
    .trim();
}

async function callGroqExaminer(systemPrompt, userMessage, apiKey, opts = {}) {
  let lastErr = null;
  const groqUserMsg = compactGroqUserMsg(userMessage);
  for (const model of GROQ_MODELS_LIVE) {
    if (opts.deadlineMs && (opts.deadlineMs - Date.now()) < 4500) break;
    const isQwen = model.includes('qwen');
    const bodyObj = {
      model,
      temperature: Number.isFinite(Number(opts.temperature)) ? Number(opts.temperature) : 0.05,
      max_tokens: Number(opts.maxOutputTokens) || 2800,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: groqUserMsg },
      ],
    };
    if (model.includes('gpt-oss')) {
      bodyObj.reasoning_effort = 'low';
    } else if (isQwen) {
      bodyObj.reasoning_effort = 'none';
    }
    const gFetchInit = {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'User-Agent': 'TotoroIeltsGrader/2.1',
      },
      body: JSON.stringify(bodyObj),
    };
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
      const remMs = opts.deadlineMs ? Math.max(5000, opts.deadlineMs - Date.now()) : 14000;
      gFetchInit.signal = AbortSignal.timeout(Math.min(14000, remMs));
    }
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', gFetchInit);
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      const err = new Error(`Groq ${model} HTTP ${res.status}: ${txt.slice(0, 180)}`);
      err.status = res.status;
      lastErr = err;
      // On 413/429 request-too-large / OTPM model limit, cascade to next Groq model instead of aborting!
      if (res.status === 413 || (res.status === 429 && /Request too large|OTPM|TPM/i.test(txt))) {
        continue;
      }
      // On 429/401/403 (key-level quota/auth), bubble immediately so caller rotates to next key in SAME class pool!
      if (res.status === 429 || res.status === 401 || res.status === 403) {
        throw err;
      }
      // On 404/503/400, cascade to next live Groq model
      continue;
    }
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content || '';
    return { raw: parseAiJson(content, { requireCriteria: opts.requireCriteria !== false }), engine: `groq:${model}` };
  }
  throw lastErr || new Error('Groq grading failed');
}

// Cloudflare Workers AI live free-tier edge models (10,000 free Neurons/day via env.AI):
export const CF_AI_MODELS_LIVE = [
  '@cf/qwen/qwen3-30b-a3b-fp8',
  '@cf/meta/llama-4-scout-17b-16e-instruct',
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
];
export const CF_AI_VISION_MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct';

async function callCloudflareExaminer(systemPrompt, userMessage, env, opts = {}) {
  if (!env.AI || typeof env.AI.run !== 'function') {
    throw new Error('Workers AI binding not configured');
  }
  const hasImage = Boolean(opts.inlineImage?.data);
  const models = hasImage
    ? [CF_AI_VISION_MODEL, ...CF_AI_MODELS_LIVE.filter((m) => m !== CF_AI_VISION_MODEL)]
    : CF_AI_MODELS_LIVE;
  let lastErr = null;
  for (const model of models) {
    try {
      const supportsVision = hasImage && model === CF_AI_VISION_MODEL;
      const userContent = supportsVision
        ? [
            { type: 'text', text: userMessage },
            {
              type: 'image_url',
              image_url: { url: `data:${opts.inlineImage.mimeType || 'image/png'};base64,${opts.inlineImage.data}` },
            },
          ]
        : userMessage;
      const out = await env.AI.run(model, {
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userContent },
        ],
        temperature: Number.isFinite(Number(opts.temperature)) ? Number(opts.temperature) : 0.05,
        max_tokens: Number(opts.maxOutputTokens) || 2800,
      });
      const content = typeof out?.response === 'string'
        ? out.response
        : (out?.choices?.[0]?.message?.content || JSON.stringify(out?.response || ''));
      const shortName = model.split('/').pop();
      const tag = supportsVision ? `${shortName}:vision` : shortName;
      return {
        raw: parseAiJson(content, { requireCriteria: opts.requireCriteria !== false }),
        engine: `cloudflare:${tag}`,
      };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Cloudflare AI grading failed');
}

async function runWithRotatedKeys(keys, callerFn, opts = {}) {
  const poolTag = opts.poolTag || 'default';
  const ordered = selectOrderedKeys(keys, poolTag);
  const max503Retries = Number.isFinite(Number(opts.max503Retries)) ? Number(opts.max503Retries) : 1;
  let transient503Used = 0;
  let lastErr = null;
  for (let i = 0; i < ordered.length; i++) {
    const key = ordered[i];
    try {
      return await callerFn(key);
    } catch (err) {
      lastErr = err;
      const st = Number(err?.status || 0);
      if (st === 429) {
        markKeyRateLimited(key);
        continue;
      }
      if (st === 401 || st === 403) {
        continue;
      }
      // Transient Google/Groq shard spike (503/500/502/504): allow up to 1 fast retry on the NEXT key
      // in the SAME class pool if enough deadline remains (>= 14s), instead of bailing straight to fallback!
      const isTransient5xx = st === 503 || st === 500 || st === 502 || st === 504;
      const hasBudget = !opts.deadlineMs || (opts.deadlineMs - Date.now()) >= 14000;
      if (isTransient5xx && transient503Used < max503Retries && i < ordered.length - 1 && hasBudget) {
        transient503Used += 1;
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }
      break;
    }
  }
  throw lastErr || new Error('No provider keys available');
}

function sanitizeDiagErr(err) {
  if (!err) return null;
  return String(err.message || err)
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED]')
    .replace(/gsk_[0-9A-Za-z_-]{10,}/g, '[REDACTED]')
    .replace(/sk-[0-9A-Za-z_-]{10,}/g, '[REDACTED]')
    .replace(/key=[^&\s]+/gi, 'key=[REDACTED]')
    .slice(0, 220);
}

async function runGeminiModelKeyCascade(keys, systemPrompt, userMessage, opts = {}) {
  const baseList = Array.isArray(opts.models) && opts.models.length ? opts.models : GEMINI_MODELS_LIVE;
  const models = opts.model
    ? [opts.model, ...baseList.filter((m) => m !== opts.model)]
    : baseList;
  let lastErr = null;
  for (const model of models) {
    if (opts.deadlineMs && (opts.deadlineMs - Date.now()) < 5000) break;
    try {
      return await runWithRotatedKeys(
        keys,
        (k) => callGeminiExaminer(systemPrompt, userMessage, k, { ...opts, model, singleModelOnly: true }),
        { poolTag: `${opts.poolTag || 'gemini'}:${model}`, deadlineMs: opts.deadlineMs, max503Retries: opts.max503Retries ?? 1 }
      );
    } catch (err) {
      lastErr = err;
      const st = Number(err?.status || 0);
      const msg = String(err?.message || '');
      // Abort early only on hard auth failure or region block (trying other models on same blocked edge won't help)
      if (st === 401 || st === 403) break;
      if (st === 400 && /location is not supported|API key not valid/i.test(msg)) break;
    }
  }
  throw lastErr || new Error('Gemini grading failed');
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
    const { keyPool, isClass2, isolated, xkiroKeys, groqKeys, geminiKeys } = pools;
    const xkiroApiBase = String(env.XKIRO_API_BASE || '').trim();
    const xkiroModel = String(env.XKIRO_MODEL || '').trim();
    const xkiroTask1Model = String(env.XKIRO_TASK1_MODEL || '').trim();
    const xkiroModelsForReq = (skill === 'writing' && mode === 'task1')
      ? (xkiroTask1Model ? [xkiroTask1Model] : (xkiroModel ? [xkiroModel] : XKIRO_TASK1_VISION_MODELS))
      : undefined;

    // Run Writing pre-checks (Task 1 image fetch + Free LanguageTool 6,000-rule pre-audit) in parallel
    const ltEnabled = String(env.ENABLE_LANGUAGETOOL ?? '1').trim().toLowerCase() !== '0';
    const [inlineImage, languageToolAudit] = skill === 'writing'
      ? await Promise.all([
          mode === 'task1' ? resolveTask1InlineImage(payload, url) : Promise.resolve(null),
          ltEnabled ? runLanguageToolPreAudit(text) : Promise.resolve(null),
        ])
      : [null, null];

    const inlineAudio = (skill === 'speaking')
      ? resolveSpeakingInlineAudio(payload)
      : null;

    // Auto-run Speaking Pronunciation Lab (Azure Speech F0 / HF Wav2Vec2-Phoneme) whenever
    // the active class's strictly isolated pool has Azure/HF keys configured (0ms overhead when absent!)
    let deepPronunciationResult = null;
    if (skill === 'speaking' && inlineAudio?.data && payload?.disableDeepPronunciation !== true) {
      deepPronunciationResult = await runOptionalSpeakingPronunciationAdapter({
        env,
        isClass2,
        strictClass2Isolated: isolated,
        audioBase64: inlineAudio.data,
        audioMime: inlineAudio.mimeType,
        referenceText: text,
      });
    }

    const systemPrompt = getSystemPromptForRequest(skill, mode);
    const { message: userMessage, sentenceCount } = buildUserMessage(payload, {
      hasImage: Boolean(inlineImage?.data),
      hasNativeAudio: Boolean(inlineAudio?.data),
      deepPronunciationResult,
      languageToolAudit,
    });
    const hasAudio = Boolean(payload?.telemetry?.hasAudio || inlineAudio?.data);
    const revisionContext = payload?.revisionContext && typeof payload.revisionContext === 'object' ? payload.revisionContext : null;
    const v2WordCount = Number(payload?.telemetry?.wordCount) || (text ? text.split(/\s+/).filter(Boolean).length : 0);
    const finalizeGrade = (rawObj, nativeAud) => sanitizeParsedGrade(rawObj, skill, hasAudio, sentenceCount, nativeAud, revisionContext, v2WordCount, mode, text);

    const dualJudgeActive = isDualJudgeEnabled(env, skill, mode) && !revisionContext && geminiKeys.length > 0 && groqKeys.length > 0;
    const thinkingBudget = mode === 'body' ? 0 : 256;
    const geminiApiBase = String(env.GEMINI_API_BASE || '').trim();
    const geminiRelayToken = String(env.GEMINI_RELAY_TOKEN || '').trim();
    let lastErr = null;

    if (dualJudgeActive) {
      const [gemSettled, groqSettled] = await Promise.allSettled([
        runWithRotatedKeys(geminiKeys, (k) =>
          callGeminiExaminer(systemPrompt, userMessage, k, { inlineImage, thinkingBudget, geminiApiBase, geminiRelayToken })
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
        const g1 = finalizeGrade(gemOk.raw, false);
        const g2 = finalizeGrade(groqOk.raw, false);
        const merged = mergeDualJudgeWriting(g1, g2);
        let finalGrade = merged.grade;
        let adjudicated = false;
        const engines = [gemOk.engine, groqOk.engine];

        if (merged.needsAdjudication && geminiKeys.length > 0) {
          try {
            const adjMsg = `${userMessage}\n\nADJUDICATION REQUIRED: Judge A (${gemOk.engine}) scored TR=${g1.criteria.tr.band}, CC=${g1.criteria.cc.band}, LR=${g1.criteria.lr.band}, GRA=${g1.criteria.gra.band} (Overall ${merged.pOverall}). Judge B (${groqOk.engine}) scored TR=${g2.criteria.tr.band}, CC=${g2.criteria.cc.band}, LR=${g2.criteria.lr.band}, GRA=${g2.criteria.gra.band} (Overall ${merged.sOverall}). Resolve this >=1.0 band discrepancy strictly using the Official Cambridge Calibration Anchors and sentenceAudit error count.`;
            const adjRes = await runWithRotatedKeys(geminiKeys, (k) =>
              callGeminiExaminer(systemPrompt, adjMsg, k, { inlineImage, thinkingBudget: 1536, geminiApiBase, geminiRelayToken })
            );
            finalGrade = finalizeGrade(adjRes.raw, false);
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
            languageTool: languageToolAudit ? { totalIssues: languageToolAudit.totalIssues, grammarCount: languageToolAudit.grammarCount, spellingCount: languageToolAudit.spellingCount } : null,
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
        const grade = finalizeGrade(survivor.raw, false);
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
    } else if (isSplitExaminerCoachEnabled(env, skill, mode, Boolean(revisionContext))) {
      // V5.3b DECOUPLED 2-CALL PARALLEL ARCHITECTURE (Full Writing Task 1 & Task 2):
      // - Call 1 (Pure Cambridge Examiner): 100% calibrated V5.3b Task 1/2 rules + REAL Cambridge Candidate Anchors (6.0/7.0/7.5), ZERO Coach UI bloat!
      //   Runs on Tier 1 XKiro qwen/qwen3.8-omni-flash:free (when XKIRO_API_KEY configured; native Vision + Thinking + 1M ctx)
      //   -> Tier 2 gemini-3-flash-preview -> Tier 3 Gemini Lite -> Tier 4 Groq -> Tier 5 CF AI.
      // - Call 2 (Pure Coach UI): runs IN PARALLEL strictly on Lite/Groq inside the SAME class pool (0% Flash quota burn,
      //   0% cross-class leak) solely for Stage 1 errors[], Stage 2 upgrades[], and strengths[] — NEVER touches Band scores!
      const hasXkiro = xkiroKeys.length > 0;
      const deadlineMs = t0 + (hasXkiro ? 84000 : 54000);
      const coachDeadlineMs = t0 + (hasXkiro ? 68000 : 48000);
      const examinerSysPrompt = getExaminerPromptForWriting(mode);
      const examinerUserMsg = buildUserMessage(payload, {
        hasImage: Boolean(inlineImage?.data),
        languageToolAudit,
        splitRole: 'examiner',
      }).message;
      const coachSysPrompt = getCoachPromptForWriting(mode);
      const coachUserMsg = buildUserMessage(payload, {
        hasImage: Boolean(inlineImage?.data),
        languageToolAudit,
        splitRole: 'coach',
      }).message;

      const runExaminerCall = async () => {
        let primaryFailReason = null;
        let exErr = null;
        if (hasXkiro) {
          try {
            const xCap = inlineImage?.data ? 70000 : 68000;
            const res = await runWithRotatedKeys(
              xkiroKeys,
              (k) => callXkiroExaminer(examinerSysPrompt, examinerUserMsg, k, {
                inlineImage,
                models: xkiroModelsForReq,
                maxOutputTokens: 2400,
                xkiroApiBase,
                xkiroModel,
                deadlineMs: t0 + xCap,
              }),
              { poolTag: `${keyPool}:xkiro`, deadlineMs: t0 + xCap, max503Retries: 1 }
            );
            return { res, fallbackReason: null };
          } catch (xErr) {
            exErr = xErr;
            primaryFailReason = sanitizeDiagErr(xErr);
          }
        }
        if (geminiKeys.length > 0 && (deadlineMs - Date.now()) >= 5000) {
          try {
            const t1Cap = inlineImage?.data ? 36000 : 34000;
            const res = await runGeminiModelKeyCascade(geminiKeys, examinerSysPrompt, examinerUserMsg, {
              models: GEMINI_FULL_MODELS,
              inlineImage,
              thinkingBudget,
              maxOutputTokens: 2400,
              geminiApiBase,
              geminiRelayToken,
              deadlineMs: Math.min(deadlineMs, Date.now() + t1Cap),
              poolTag: `${keyPool}:gemini`,
              max503Retries: 1,
            });
            return { res, fallbackReason: primaryFailReason };
          } catch (gErr) {
            exErr = gErr;
            primaryFailReason = primaryFailReason || sanitizeDiagErr(gErr);
          }
        }
        if (geminiKeys.length > 0 && (deadlineMs - Date.now()) >= 4500) {
          try {
            const res = await runGeminiModelKeyCascade(geminiKeys, examinerSysPrompt, examinerUserMsg, {
              models: GEMINI_LITE_MODELS,
              inlineImage,
              thinkingBudget: 256,
              maxOutputTokens: 2400,
              geminiApiBase,
              geminiRelayToken,
              deadlineMs,
              poolTag: `${keyPool}:gemini_lite`,
              max503Retries: 1,
            });
            return { res, fallbackReason: primaryFailReason };
          } catch (lErr) {
            exErr = lErr;
          }
        }
        if (groqKeys.length > 0 && (deadlineMs - Date.now()) >= 4500) {
          try {
            const res = await runWithRotatedKeys(
              groqKeys,
              (k) => callGroqExaminer(examinerSysPrompt, examinerUserMsg, k, { deadlineMs, maxOutputTokens: 2000 }),
              { poolTag: `${keyPool}:groq`, deadlineMs, max503Retries: 1 }
            );
            return { res, fallbackReason: primaryFailReason };
          } catch (qErr) {
            exErr = qErr;
          }
        }
        if (env.AI && (Date.now() - t0) < 48000) {
          try {
            const res = await callCloudflareExaminer(examinerSysPrompt, examinerUserMsg, env, {
              inlineImage,
              maxOutputTokens: 2400,
            });
            return { res, fallbackReason: primaryFailReason };
          } catch (cfErr) {
            exErr = cfErr;
          }
        }
        throw exErr || new Error('AI examiner provider unavailable');
      };

      const runCoachCall = async () => {
        // V5.4b Flagship Coach Cascade:
        // When Tầng 1 runs on XKiro (`hasXkiro`), Gemini 3 Flash is 100% idle -> promote Tầng 2 Coach to FLAGSHIP:
        //   Tier 1: gemini-3-flash-preview (thinkingLevel: 'low', ~10-15s, native Task 1 Vision)
        //   Tier 2: xkiro:qwen/qwen3.8-omni-flash:free (Full Thinking + native Vision, rotated key)
        //   Tier 3: gemini-3.5-flash-lite (thinkingBudget: 512) -> Tier 4: Groq -> Tier 5: Cloudflare Workers AI
        // When `hasXkiro` is false (Tầng 1 already uses Gemini 3 Flash), keep Coach on Lite (tb=512) to avoid 2x Flash RPD burn.
        if (hasXkiro && geminiKeys.length > 0 && (coachDeadlineMs - Date.now()) >= 8000) {
          try {
            return await runGeminiModelKeyCascade(geminiKeys, coachSysPrompt, coachUserMsg, {
              models: GEMINI_COACH_MODELS,
              inlineImage,
              thinkingBudget: 256,
              thinkingLevel: 'low',
              temperature: 0.1,
              maxOutputTokens: 8192,
              requireCriteria: false,
              geminiApiBase,
              geminiRelayToken,
              deadlineMs: Math.min(coachDeadlineMs, Date.now() + 42000),
              poolTag: `${keyPool}:coach_flash`,
              max503Retries: 1,
            });
          } catch (_) {
            // Fall through to Flagship XKiro Coach (Tier 2)
          }
        }
        if (hasXkiro && (coachDeadlineMs - Date.now()) >= 14000) {
          try {
            // Reserve at least 14s for fast Gemini Lite / Groq / CF Workers AI fallback so Coach NEVER drops empty (0/1)!
            const xkiroCoachCap = Math.min(coachDeadlineMs - 14000, Date.now() + 34000);
            return await runWithRotatedKeys(
              xkiroKeys,
              (k) => callXkiroExaminer(coachSysPrompt, coachUserMsg, k, {
                inlineImage,
                models: xkiroModelsForReq,
                temperature: 0.12,
                maxOutputTokens: 3600,
                requireCriteria: false,
                xkiroApiBase,
                xkiroModel,
                deadlineMs: xkiroCoachCap,
              }),
              { poolTag: `${keyPool}:coach_xkiro`, deadlineMs: xkiroCoachCap, max503Retries: 0 }
            );
          } catch (_) {
            // Fall through to Gemini Lite (tb=512) Coach
          }
        }
        if (geminiKeys.length > 0 && (coachDeadlineMs - Date.now()) >= 5000) {
          try {
            return await runGeminiModelKeyCascade(geminiKeys, coachSysPrompt, coachUserMsg, {
              models: GEMINI_LITE_MODELS,
              inlineImage,
              thinkingBudget: 512,
              temperature: 0.12,
              maxOutputTokens: 4096,
              requireCriteria: false,
              geminiApiBase,
              geminiRelayToken,
              deadlineMs: coachDeadlineMs,
              poolTag: `${keyPool}:coach_lite`,
              max503Retries: 1,
            });
          } catch (_) {
            // Fall through to class-isolated Groq coach backup
          }
        }
        if (groqKeys.length > 0 && (coachDeadlineMs - Date.now()) >= 5000) {
          try {
            return await runWithRotatedKeys(
              groqKeys,
              (k) => callGroqExaminer(coachSysPrompt, coachUserMsg, k, {
                deadlineMs: coachDeadlineMs,
                temperature: 0.1,
                maxOutputTokens: 3200,
                requireCriteria: false,
              }),
              { poolTag: `${keyPool}:coach_groq`, deadlineMs: coachDeadlineMs, max503Retries: 0 }
            );
          } catch (_) {
            // Fall through to Cloudflare Workers AI edge coach backup
          }
        }
        if (env.AI && (coachDeadlineMs - Date.now()) >= 5000) {
          try {
            return await callCloudflareExaminer(coachSysPrompt, coachUserMsg, env, {
              inlineImage,
              temperature: 0.1,
              maxOutputTokens: 3200,
              requireCriteria: false,
            });
          } catch (_) {
            return null;
          }
        }
        return null;
      };

      const [exSettled, coachSettled] = await Promise.allSettled([runExaminerCall(), runCoachCall()]);
      if (exSettled.status === 'fulfilled' && exSettled.value?.res) {
        const { res: exRes, fallbackReason } = exSettled.value;
        const coachRes = coachSettled.status === 'fulfilled' ? coachSettled.value : null;
        // IMMUTABLE SCORE MERGE: all 4 criteria bands, calibrationCheck, checklist, and sentenceAudit
        // come 100% EXCLUSIVELY from Call 1 (Pure Examiner); Call 2 supplies Stage 1/2 Coach UI only!
        const mergedRaw = {
          ...exRes.raw,
          errors: Array.isArray(coachRes?.raw?.errors) && coachRes.raw.errors.length
            ? coachRes.raw.errors
            : (Array.isArray(exRes.raw?.errors) ? exRes.raw.errors : []),
          upgrades: Array.isArray(coachRes?.raw?.upgrades) && coachRes.raw.upgrades.length
            ? coachRes.raw.upgrades
            : (Array.isArray(exRes.raw?.upgrades) ? exRes.raw.upgrades : []),
          strengths: Array.isArray(coachRes?.raw?.strengths) && coachRes.raw.strengths.length
            ? coachRes.raw.strengths
            : (Array.isArray(exRes.raw?.strengths) ? exRes.raw.strengths : []),
        };
        const grade = finalizeGrade(mergedRaw, false);
        const respBody = {
          ok: true,
          architecture: 'v4-split-examiner-coach',
          engine: exRes.engine,
          engines: [exRes.engine],
          coachEngine: coachRes?.engine || null,
          dualJudge: false,
          adjudicated: false,
          nativeAudio: false,
          vision: Boolean(inlineImage?.data && (String(exRes.engine || '').startsWith('gemini:') || String(exRes.engine || '').startsWith('xkiro:') || String(exRes.engine || '').endsWith(':vision'))),
          languageTool: languageToolAudit ? { totalIssues: languageToolAudit.totalIssues, grammarCount: languageToolAudit.grammarCount, spellingCount: languageToolAudit.spellingCount } : null,
          deepPronunciation: null,
          keyPool,
          latencyMs: Date.now() - t0,
          grade,
        };
        if (fallbackReason) respBody.fallbackReason = fallbackReason;
        return jsonResponse(respBody, 200, origin, url, allowed);
      }
      lastErr = exSettled.status === 'rejected' ? exSettled.reason : lastErr;
    } else {
      let primaryFailReason = null;
      const canUseXkiroPrimary = xkiroKeys.length > 0 && !inlineAudio?.data;
      const deadlineMs = t0 + (canUseXkiroPrimary ? 82000 : 48000);
      // Tier 1 (Writing body/revision & text-only when XKIRO_API_KEY configured): XKiro Qwen3.8 Omni Flash
      if (canUseXkiroPrimary) {
        try {
          const xCap = inlineImage?.data ? 70000 : 68000;
          const res = await runWithRotatedKeys(
            xkiroKeys,
            (k) => callXkiroExaminer(systemPrompt, userMessage, k, { inlineImage, models: xkiroModelsForReq, maxOutputTokens: 2800, xkiroApiBase, xkiroModel, deadlineMs: t0 + xCap }),
            { poolTag: `${keyPool}:xkiro`, deadlineMs: t0 + xCap, max503Retries: 1 }
          );
          const grade = finalizeGrade(res.raw, false);
          return jsonResponse(
            {
              ok: true,
              engine: res.engine,
              engines: [res.engine],
              dualJudge: false,
              adjudicated: false,
              nativeAudio: false,
              vision: Boolean(inlineImage?.data),
              languageTool: languageToolAudit ? { totalIssues: languageToolAudit.totalIssues, grammarCount: languageToolAudit.grammarCount, spellingCount: languageToolAudit.spellingCount } : null,
              deepPronunciation: deepPronunciationResult || grade.pronunciationLab || null,
              keyPool,
              latencyMs: Date.now() - t0,
              grade,
            },
            200,
            origin,
            url,
            allowed
          );
        } catch (xErr) {
          lastErr = xErr;
          primaryFailReason = sanitizeDiagErr(xErr);
        }
      }

      // Tier 1/2: Gemini Full Thinking + Vision + Native Audio (gemini-3-flash-preview)
      if (geminiKeys.length > 0 && (deadlineMs - Date.now()) >= 5000) {
        try {
          const t1Cap = (inlineImage?.data || inlineAudio?.data) ? 36000 : 32000;
          const res = await runGeminiModelKeyCascade(geminiKeys, systemPrompt, userMessage, { models: GEMINI_FULL_MODELS, inlineImage, inlineAudio, thinkingBudget, geminiApiBase, geminiRelayToken, deadlineMs: Math.min(deadlineMs, Date.now() + t1Cap), poolTag: `${keyPool}:gemini`, max503Retries: 1 });
          const grade = finalizeGrade(res.raw, Boolean(inlineAudio?.data));
          return jsonResponse(
            {
              ok: true,
              engine: res.engine,
              engines: [res.engine],
              dualJudge: false,
              adjudicated: false,
              nativeAudio: Boolean(inlineAudio?.data),
              vision: Boolean(inlineImage?.data),
              ...(primaryFailReason ? { fallbackReason: primaryFailReason } : {}),
              languageTool: languageToolAudit ? { totalIssues: languageToolAudit.totalIssues, grammarCount: languageToolAudit.grammarCount, spellingCount: languageToolAudit.spellingCount } : null,
              deepPronunciation: deepPronunciationResult || grade.pronunciationLab || null,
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
          primaryFailReason = primaryFailReason || sanitizeDiagErr(gErr);
        }
      }

      // Tier 2/3: Gemini 3.5 / 3.1 Flash Lite (preserves Vision + Native Audio + ALL 3 Official Cambridge Calibration Anchors)
      if (geminiKeys.length > 0 && (deadlineMs - Date.now()) >= 4500) {
        try {
          const res = await runGeminiModelKeyCascade(geminiKeys, systemPrompt, userMessage, { models: GEMINI_LITE_MODELS, inlineImage, inlineAudio, thinkingBudget: 0, geminiApiBase, geminiRelayToken, deadlineMs, poolTag: `${keyPool}:gemini_lite`, max503Retries: 1 });
          const grade = finalizeGrade(res.raw, Boolean(inlineAudio?.data));
          return jsonResponse(
            {
              ok: true,
              engine: res.engine,
              engines: [res.engine],
              dualJudge: false,
              adjudicated: false,
              nativeAudio: Boolean(inlineAudio?.data),
              vision: Boolean(inlineImage?.data),
              fallbackReason: primaryFailReason,
              languageTool: languageToolAudit ? { totalIssues: languageToolAudit.totalIssues, grammarCount: languageToolAudit.grammarCount, spellingCount: languageToolAudit.spellingCount } : null,
              deepPronunciation: deepPronunciationResult || grade.pronunciationLab || null,
              keyPool,
              latencyMs: Date.now() - t0,
              grade,
            },
            200,
            origin,
            url,
            allowed
          );
        } catch (lErr) {
          lastErr = lErr;
        }
      }

      // Tier 3/4 (Emergency): Groq
      if (groqKeys.length > 0 && (deadlineMs - Date.now()) >= 4500) {
        try {
          const res = await runWithRotatedKeys(
            groqKeys,
            (k) => callGroqExaminer(systemPrompt, userMessage, k, { deadlineMs }),
            { poolTag: `${keyPool}:groq`, deadlineMs, max503Retries: 1 }
          );
          const grade = finalizeGrade(res.raw, false);
          return jsonResponse(
            {
              ok: true,
              engine: res.engine,
              engines: [res.engine],
              dualJudge: false,
              adjudicated: false,
              nativeAudio: false,
              vision: false,
              fallbackReason: primaryFailReason,
              languageTool: languageToolAudit ? { totalIssues: languageToolAudit.totalIssues, grammarCount: languageToolAudit.grammarCount, spellingCount: languageToolAudit.spellingCount } : null,
              deepPronunciation: deepPronunciationResult || null,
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

    if (env.AI && (Date.now() - t0) < 48000) {
      try {
        const res = await callCloudflareExaminer(systemPrompt, userMessage, env, { inlineImage });
        const grade = finalizeGrade(res.raw, false);
        return jsonResponse(
          {
            ok: true,
            engine: res.engine,
            engines: [res.engine],
            dualJudge: false,
            adjudicated: false,
            vision: Boolean(inlineImage?.data && String(res.engine || '').endsWith(':vision')),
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
