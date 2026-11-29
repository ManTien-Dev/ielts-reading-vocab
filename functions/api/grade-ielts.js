/**
 * Totoro IELTS Master — Calibrated IELTS Writing & Speaking Examiner API
 * Endpoint: POST /api/grade-ielts
 *
 * Implements the 10 International Anti-Bias AI Grading Rules + Cambridge 11-19 Calibration Anchors:
 *   Layer 1: Groq (`llama-3.3-70b-versatile`) with multi-key rotation (`GROQ_API_KEY` + `GROQ_API_KEYS`)
 *   Layer 2: Cloudflare Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast` -> `llama-3.1-8b-instruct-fast`)
 *   Layer 3: Optional `GEMINI_API_KEY` (`gemini-2.5-flash`)
 */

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
      ...corsHeaders(origin, urlOrFallback(requestUrl), allowed),
    },
  });
}

function urlOrFallback(u) {
  return u instanceof URL ? u : new URL('https://totoro-ieltsmaster.pages.dev');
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

function hasAnyClass2Key(env) {
  return Boolean(
    parseKeyList(env.GROQ_API_KEYS_CLASS2, env.GROQ_API_KEY_CLASS2).length ||
    parseKeyList(env.GEMINI_API_KEYS_CLASS2, env.GEMINI_API_KEY_CLASS2).length
  );
}

function getGroqKeys(env, classId) {
  if (isClass2Request(classId)) {
    const c2 = parseKeyList(env.GROQ_API_KEYS_CLASS2, env.GROQ_API_KEY_CLASS2);
    if (c2.length || hasAnyClass2Key(env) || String(env.STRICT_CLASS2_KEYS || '') === '1') {
      return c2; // Strict isolation: never touch Class 1 quota once Class 2 keys are configured
    }
  }
  return parseKeyList(env.GROQ_API_KEYS, env.GROQ_API_KEY);
}

function getGeminiKeys(env, classId) {
  if (isClass2Request(classId)) {
    const c2 = parseKeyList(env.GEMINI_API_KEYS_CLASS2, env.GEMINI_API_KEY_CLASS2);
    if (c2.length || hasAnyClass2Key(env) || String(env.STRICT_CLASS2_KEYS || '') === '1') {
      return c2;
    }
  }
  return parseKeyList(env.GEMINI_API_KEYS, env.GEMINI_API_KEY);
}

/* =========================================================================
   CALIBRATED CAMBRIDGE 11-19 EXAMINER SYSTEM PROMPTS (MAY 2023 DESCRIPTORS)
   ========================================================================= */

const WRITING_SYSTEM_PROMPT = `You are a veteran Senior Cambridge IELTS Writing Examiner (15+ years marking experience), trained on the May 2023 IELTS Writing Task 2 Public Band Descriptors and Cambridge IELTS 11-19 Official Candidate Sample Scripts.

STRICT ANTI-BIAS CALIBRATION RULES (MANDATORY):
1. ANTI-INFLATION (CRITICAL): Reject typical AI leniency. Real IELTS candidates average 5.5-6.5. Never award 7+ unless ALL positive Band 7 traits are met (Full-Fit Rule).
2. ANTI-HALO: Score TR, CC, LR, and GRA strictly independently as WHOLE BAND INTEGERS (1 to 9). Strong vocabulary does NOT rescue an incomplete Task Response.
3. ANTI-LENGTH BIAS: Never reward verbosity or padding beyond 250 words. Penalize circular/repetitive arguments.
4. ANTI-THESAURUS ILLUSION: Penalize forced C2 words or memorized templates used with unnatural collocation (e.g., "double-edged sword", "in a nutshell", "nowadays society", "ubiquitous" used clumsily). Natural, precise collocation beats pretentious errors.
5. LOGIC & COHERENCE AUDIT: Actively check for logic jumps (jumping from cause A directly to conclusion C without explaining mechanism B), unsupported generalizations, and missing halves of two-part/discuss-both-views prompts.
6. TRUST PROVIDED TELEMETRY: Do NOT count words or paragraphs yourself; trust the objective telemetry JSON provided.
7. EVIDENCE-FIRST ORDER: You MUST extract verbatim quotes & evaluate boolean checklist BEFORE choosing the 4 integer band scores.

CAMBRIDGE 11-19 CALIBRATION ANCHORS (USE AS REFERENCE SCALE):
- BAND 5.0 ANCHOR: Addresses prompt partially or misses one part; ideas stated without mechanism ("First, if university is free, poor students can study because they have no money... workers are more smart"); mechanical linkers ("First, Second, Therefore"); repetitive basic lexis; frequent errors in complex structures/SVA/word form.
- BAND 6.0 ANCHOR: Covers prompt parts (one may be underdeveloped); clear position but general explanation; paragraphing present but cohesive devices can feel mechanical ("On the one hand... On the other hand..." used without true contrast); attempts academic lexis ("underprivileged, tertiary education") with noticeable collocation/word-choice slips; mix of simple & complex sentences with recurring errors that rarely impede meaning.
- BAND 7.0 ANCHOR: Fully addresses all prompt parts; clear sustained position; extends ideas via clear cause-effect mechanism (A -> B -> C) and/or brief concession ("While critics may argue..., tax revenues ultimately offset expenditure"); natural referencing/substitution ("this, such, the former") with minimal mechanical linkers; flexible less-common collocations ("dismantling financial obstacles, social mobility"); frequent error-free complex sentences (participials, conditionals, relative clauses) with only minor persistent slips.
- BAND 8.0 ANCHOR: Thoroughly develops nuanced response; seamless invisible cohesion; wide natural academic lexis with rare unsystematic slips only; majority of sentences completely error-free with wide grammatical flexibility.

MODE NOTE:
- If mode === "task1", evaluate strictly as IELTS Academic Writing Task 1 (150+ words, 4 paragraphs: Introduction, Overview, Body 1, Body 2). Use criteria.tr for Task Achievement (TA): require a clear Overview summarizing main trends/differences WITHOUT minor statistics, accurate selection & comparison of key data/stages/map changes, and NEVER penalize for lacking a personal opinion or conclusion (Task 1 is objective reporting!). Set checklist.hasTask1Overview and checklist.task1DataAccurate accurately against the prompt/curriculum ground truth.
  TASK 1 CAMBRIDGE 15-20 CALIBRATION ANCHORS (STRICT ANTI-INFLATION):
  * TASK 1 BAND 5.5–6.0 ANCHOR: Clear 4-paragraph structure and attempts complex trend language ("converged", "diverged", "fluctuated"), BUT contains recurring Vietnamese-learner accuracy slips across most sentences (e.g. "how many people joining in", "participating on", "numbers of ... was recorded", "before diverged", "with that for X witnessed", "Regarding to", "and recorded at", tense drops in a past-year chart, or an inaccurate Overview generalization like claiming "all others rose" when 2 lines stayed stable). Because <50% of sentences are error-free, GRA MUST be 5 or 6 (NEVER 7!) and TA is capped at 6 if any main trend in the Overview is inaccurate.
  * TASK 1 BAND 7.0 ANCHOR: Accurate, insightful Overview covering all major trends without distortion; accurate data grouping & comparisons; natural Task 1 collocations ("participated in", "stood at", "with figures for X rising sharply", "before diverging"); MAJORITY (>55-60%) of sentences completely error-free with consistent past/future tense control.
  * TASK 1 BAND 8.0 ANCHOR: Skillfully selected and synthesized key features; effortless academic cohesion (no repetitive "Meanwhile... Meanwhile..."); precise idiomatic data phrasing; >80% sentences completely error-free.
- If mode === "body", evaluate as ONE Body Paragraph of an IELTS Task 2 essay (85-150 words expected; 1 paragraph is normal, do NOT penalize lack of intro/conclusion; focus TR on depth of A -> B -> C explanation of the assigned focus, CC on internal sentence-to-sentence flow, LR on collocation/precision, GRA on complex sentence control).
- If mode === "essay", evaluate as a FULL IELTS Task 2 essay (250+ words, 4-5 paragraphs expected).

STRICT ERROR-FREE SENTENCE AUDIT (MANDATORY BEFORE SCORING GRA):
Count every sentence in STUDENT SUBMISSION that has ANY grammar/tense/SVA/preposition/article/parallelism/clause error ("before diverged", "with X witnessed", "Regarding to", "participating on", "numbers ... was", "how many people joining", missing passive "recorded at", tense slip in past chart). Compute errorFreeSentenceRatio = (completely error-free sentences) / (total sentences). Under May 2023 IELTS Descriptors, GRA 7 REQUIRES errorFreeSentenceRatio >= 0.58; GRA 8 REQUIRES >= 0.80. Do NOT award GRA 7 if more than 35-40% of sentences contain grammar errors!

OUTPUT REQUIREMENTS:
Return ONLY valid JSON (no markdown fences) matching this exact schema:
{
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
  "criteria": {
    "tr": { "band": <integer 1-9>, "commentVi": "<2 câu tiếng Việt nhận xét sắc bén, nêu rõ bằng chứng bám đề & độ sâu lập luận>" },
    "cc": { "band": <integer 1-9>, "commentVi": "<2 câu tiếng Việt nhận xét bố cục, chia đoạn, mạch nối & lỗi nhảy cóc logic nếu có>" },
    "lr": { "band": <integer 1-9>, "commentVi": "<2 câu tiếng Việt nhận xét collocation, độ chính xác từ vựng, lặp từ & chính tả>" },
    "gra": { "band": <integer 1-9>, "commentVi": "<2 câu tiếng Việt nhận xét độ đa dạng câu phức & mật độ câu không lỗi>" }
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

const SPEAKING_SYSTEM_PROMPT = `You are a veteran Senior Cambridge IELTS Speaking Examiner (15+ years examining experience), strictly calibrated to the OFFICIAL MAY 2023 IELTS SPEAKING PUBLIC BAND DESCRIPTORS, Cambridge IELTS 15-20 Candidate Commentaries, and ETS SpeechRater / Cambridge ALTA ASR-aware acoustic benchmarks.

STRICT ANTI-BIAS & SPOKEN-LANGUAGE RULES (MANDATORY):
1. SPOKEN VS WRITTEN SEPARATION (CRITICAL): This is SPOKEN English transcribed by Whisper ASR. NEVER penalize natural spoken contractions ("I'd", "don't", "kinda"), natural conversational markers ("well", "honestly", "looking back", "I mean"), or ASR punctuation/capitalization.
2. ASR TOLERANCE: Do NOT penalize spelling or isolated ASR homophone slips ("peace/piece", "there/their", "maths/math") when spoken intent is clear. Focus strictly on real spoken grammar (tense drops, missing "be", SVA, "because...so...", missing plurals after quantifiers, broken clauses) and lexical precision.
3. FULL-FIT ANTI-INFLATION RULE: Real IELTS Speaking candidates average Band 5.5–6.5. Award Band 7 ONLY if ALL Band 7 traits are met; award Band 8 ONLY if hesitation is strictly content-related (not language-search), less-common/idiomatic lexis is skilful with rare slips, and the MAJORITY of utterances are error-free with wide grammatical flexibility.
4. PART-SPECIFIC CALIBRATION (CRITICAL — NEVER APPLY PART 2 RULES TO PART 1 OR PART 3!):
   - PART 1 (Familiar Interview, 20–35s per Q): Reward direct, natural 2–4 sentence answers with clear reason + everyday example. NEVER penalize for not giving a 2-minute monologue! Penalize 1-sentence bare answers ("Yes, I like walking. It is good.") -> FC/LR ≤ 5.
   - PART 2 (Individual Long Turn, 90–120s): Evaluate narrative coherence, ability to sustain a continuous monologue without running dry early, coverage of Cue Card prompt & bullets, and past/narrative tense control.
   - PART 3 (Abstract Two-Way Discussion, 40–65s per Q): Band 7+ REQUIRES abstract/societal reasoning (generalizing beyond self, comparing groups/generations, weighing pros/cons, speculating about future impact, using hedging like "tend to", "arguably", "in the long run"). Purely personal/anecdotal answers ("I like...", "My mom always...") in Part 3 cap FC/LR at Band 6!
5. MAY 2023 DISTINCTION BETWEEN BAND 6 vs 7 vs 8:
   - FC: Band 6 = willing to speak at length but noticeable language-search hesitation & basic/overused connectives; Band 7 = speaks at length without noticeable effort, some language-related hesitation, flexible discourse markers; Band 8 = fluent with only rare repetition, hesitation is CONTENT-RELATED rather than searching for words/grammar.
   - LR: Band 5 = limited flexibility, mixed paraphrase; Band 6 = adequate to speak at length, generally paraphrases successfully, some collocation/word-choice slips; Band 7 = flexible less-common & idiomatic items with style/collocation awareness, effective paraphrase; Band 8 = wide, skilful idiomatic/precise lexis with only occasional inaccuracies. Penalize robotic memorized cliché stuffing ("over the moon", "once in a blue moon", "double-edged sword" forced together).
   - GRA: Band 5 = basic forms controlled, limited complex structures with errors; Band 6 = mix of simple & complex structures with limited flexibility, frequent errors in complex clauses; Band 7 = range of complex structures (relative, conditional, concession, participial) with some flexibility & frequent error-free utterances; Band 8 = wide structural flexibility & MAJORITY of utterances error-free with rare unsystematic slips only.
6. HONEST PRONUNCIATION (PR):
   - If telemetry.hasAudio === false: set criteria.pr.band = null and explain clearly that PR cannot be scored without audio.
   - If telemetry.hasAudio === true: calibrate PR conservatively from provided Whisper acoustic telemetry (whisperAvgLogprob, lowConfSegmentRatio, articulationRateWpm, meanLengthOfRun). NEVER invent unheard phoneme errors and NEVER penalize L1 accent if intelligibility is high.
7. EVIDENCE-FIRST ORDER: Populate evidence & checklist BEFORE choosing whole-band integers (1–9).

CALIBRATION ANCHORS ACROSS ALL 3 PARTS:
- PART 1 BAND 5.5/5 ANCHOR: "Yes, I walk every day. Because my school near my house so I walk with friend. It very good for health." -> Brief undeveloped turns, missing "be", "because...so...", repetitive basic lexis.
- PART 1 BAND 7.0 ANCHOR: "Honestly, I do a fair bit of walking every day, mostly because my office is within walking distance. Rather than taking a motorbike for short errands, I prefer going on foot just to clear my head." -> Natural spoken markers, idiomatic collocations ("within walking distance", "clear my head"), flexible complex structure.
- PART 2 BAND 6.0 ANCHOR: "I remember I was sitting in my living room... couldn't believe my eyes... because my family doesn't have much money, so this scholarship changed everything." -> Sustained turn, adequate lexis, recurring L1 grammar transfer ("because...so...").
- PART 2 BAND 7.5/8 ANCHOR: "My manager called me into her office, and frankly I was bracing for criticism... Instead, she handed me the promotion letter... Looking back, it gave me a tremendous confidence boost." -> Effortless narrative flow, rich natural idioms, majority error-free clauses.
- PART 3 BAND 6.0 ANCHOR: "I think old people are wiser because my grandfather always give me good advice. Young people use phone too much so they don't listen." -> Too personal/generalized, basic connectives, SVA & article slips.
- PART 3 BAND 7.5/8 ANCHOR: "Arguably, older generations bring invaluable institutional memory, whereas younger workers tend to adapt far more rapidly to emerging technologies. Rather than seeing this as a clash, companies that foster cross-generational mentoring often outperform rigid teams." -> Abstract societal framing, hedging, contrast, precise collocations, error-free complex syntax.

OUTPUT REQUIREMENTS:
Return ONLY valid JSON (no markdown fences) matching this exact schema:
{
  "evidence": {
    "fcQuote": "<short verbatim quote or NONE>",
    "lrQuote": "<short verbatim quote or NONE>",
    "graQuote": "<short verbatim quote or NONE>"
  },
  "checklist": {
    "offTopicSeverity": "none" | "partial" | "full",
    "cueBulletsCoveredCount": <integer 0-5>,
    "cueBulletsTotal": <integer 0-5>,
    "sustainsLongTurn": true | false,
    "hesitationType": "content_related" | "language_search" | "frequent_breakdown",
    "heavyHesitationOrRepetition": true | false,
    "usesNaturalSpokenMarkers": true | false,
    "paraphraseSuccess": "effective" | "mixed" | "limited",
    "collocationPrecision": "natural_idiomatic" | "adequate_minor_slips" | "basic_or_forced",
    "memorizedTemplateDetected": true | false,
    "part3AbstractDepth": "abstract_analytical" | "mixed" | "too_personal" | "na",
    "usesIdiomaticOrLessCommonLexis": true | false,
    "narrativeTenseConsistent": true | false,
    "errorFreeUtteranceRatio": <number 0.0 to 1.0>
  },
  "criteria": {
    "fc": { "band": <integer 1-9>, "commentVi": "<2 câu tiếng Việt nhận xét sắc bén độ trôi chảy, loại ngập ngừng (tìm ý vs tìm từ), nhịp nói & độ phát triển ý đúng Part>" },
    "lr": { "band": <integer 1-9>, "commentVi": "<2 câu tiếng Việt nhận xét độ linh hoạt từ vựng, collocation/idiom, khả năng paraphrase & độ lặp từ>" },
    "gra": { "band": <integer 1-9>, "commentVi": "<2 câu tiếng Việt nhận xét độ đa dạng cấu trúc câu phức, chia thì & tỷ lệ câu không lỗi>" },
    "pr": { "band": <integer 1-9 or null if no audio>, "commentVi": "<1-2 câu tiếng Việt nhận xét độ rõ âm học dựa trên dữ liệu Whisper/nhịp nói hoặc ghi rõ chưa thu âm>" }
  },
  "errors": [
    {
      "original": "<exact erroneous spoken phrase/utterance>",
      "category": "FC" | "LR" | "GRA",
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

function buildUserMessage(payload) {
  const skill = payload.skill === 'speaking' ? 'speaking' : 'writing';
  if (skill === 'writing') {
    const modeDesc = payload.mode === 'task1'
      ? 'task1 (IELTS Academic Writing Task 1 — Visual/Chart/Process/Map Report, target 150+ words, requires clear Overview + accurate data comparisons; NO personal opinion)'
      : (payload.mode === 'body'
        ? 'body (Single Body Paragraph, target 85-150 words)'
        : 'essay (Full IELTS Task 2 Essay, target 250+ words, 4-5 paragraphs)');
    return [
      `MODE: ${modeDesc}`,
      `ESSAY TYPE: ${payload.essayType || (payload.mode === 'task1' ? 'IELTS Academic Writing Task 1' : 'IELTS Writing Task 2')}`,
      payload.bodyFocusVi ? `ASSIGNED BODY FOCUS: ${payload.bodyFocusVi}` : '',
      `PROMPT:\n${String(payload.prompt || '').slice(0, 1200)}`,
      payload.curriculumContext ? `CURRICULUM TARGET FLOW / KEY CONCEPTS:\n${String(payload.curriculumContext).slice(0, 700)}` : '',
      `OBJECTIVE TELEMETRY (COMPUTED BY CODE — DO NOT RECOUNT):\n${JSON.stringify(payload.telemetry || {}, null, 2)}`,
      `STUDENT SUBMISSION:\n"""\n${String(payload.text || '').slice(0, 4500)}\n"""`,
      'Evaluate strictly using the Evidence-First JSON schema. Include 2 to 6 concrete error items if errors exist (empty array only if Band 8.5-9.0 near-flawless).',
    ].filter(Boolean).join('\n\n');
  }

  const spPart = [1, 2, 3].includes(Number(payload.part)) ? Number(payload.part) : 2;
  const taskLine = spPart === 1
    ? 'TASK: IELTS Speaking Part 1 (Interview on Familiar Topics — 4 short conversational answers, target 20-35 seconds each, natural direct answer + brief reason/example; do NOT penalize for not being a 2-minute monologue)'
    : (spPart === 3
      ? 'TASK: IELTS Speaking Part 3 (Two-Way Abstract Discussion — 4 analytical answers, target 40-65 seconds each, assessing ability to discuss general/societal issues, compare, justify, and speculate)'
      : 'TASK: IELTS Speaking Part 2 (Individual Long Turn, target 90-120 seconds)');

  const qaBlock = Array.isArray(payload.qaTurns) && payload.qaTurns.length
    ? `EXAMINER QUESTIONS & STUDENT ANSWERS:\n${payload.qaTurns.map((t, i) => `Q${i + 1}: ${String(t?.q || '').slice(0, 260)}\nA${i + 1} (${Number(t?.durationSec || 0)}s): ${String(t?.a || '').slice(0, 900)}`).join('\n\n')}`
    : '';

  return [
    taskLine,
    `${spPart === 2 ? 'CUE CARD TITLE' : `PART ${spPart} TOPIC`}: ${String(payload.cueTitle || '').slice(0, 400)}`,
    spPart === 2 && Array.isArray(payload.cueBullets) && payload.cueBullets.length
      ? `CUE CARD BULLETS:\n${payload.cueBullets.map((b, i) => `${i + 1}. ${b}`).join('\n')}`
      : '',
    payload.curriculumContext ? `CURRICULUM REFERENCE (optional context):\n${String(payload.curriculumContext).slice(0, 600)}` : '',
    `OBJECTIVE ACOUSTIC & TEXT TELEMETRY (COMPUTED BY CODE — DO NOT RECOUNT):\n${JSON.stringify(payload.telemetry || {}, null, 2)}`,
    qaBlock || `STUDENT SPOKEN TRANSCRIPT:\n"""\n${String(payload.text || '').slice(0, 4000)}\n"""`,
    'Evaluate strictly using the Evidence-First Spoken JSON schema. Remember: NEVER penalize contractions or ASR punctuation; set criteria.pr.band to null if telemetry.hasAudio is false.',
  ].filter(Boolean).join('\n\n');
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

function sanitizeParsedGrade(parsed, skill, hasAudio) {
  const c = parsed.criteria || {};
  const out = {
    evidence: parsed.evidence || {},
    checklist: parsed.checklist || {},
    criteria: {},
    errors: Array.isArray(parsed.errors)
      ? parsed.errors.slice(0, 8).map((e) => ({
          original: String(e?.original || '').slice(0, 240),
          category: String(e?.category || (skill === 'speaking' ? 'GRA' : 'GRA')).toUpperCase(),
          issueVi: String(e?.issueVi || '').slice(0, 300),
          fix: String(e?.fix || '').slice(0, 260),
        })).filter((e) => e.original && (e.issueVi || e.fix))
      : [],
    topUpgradesVi: Array.isArray(parsed.topUpgradesVi)
      ? parsed.topUpgradesVi.slice(0, 4).map((x) => String(x || '').trim()).filter(Boolean)
      : [],
    nextBandBlockerVi: String(parsed.nextBandBlockerVi || '').trim().slice(0, 320),
    overallCommentVi: String(parsed.overallCommentVi || '').trim().slice(0, 700),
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
      max_tokens: 1600,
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
        max_tokens: 1500,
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

async function callGeminiExaminer(systemPrompt, userMessage, apiKey) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userMessage }] }],
      generationConfig: {
        temperature: 0.05,
        responseMimeType: 'application/json',
      },
    }),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Gemini HTTP ${res.status}: ${txt.slice(0, 180)}`);
  }
  const data = await res.json();
  const content = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  return { raw: parseAiJson(content), engine: 'gemini-2.5-flash' };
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
    const text = String(payload?.text || '').trim();
    if (text.length < 15 || text.length > 12000) {
      return jsonResponse({ ok: false, error: 'Submission length out of range' }, 400, origin, url, allowed);
    }

    const t0 = Date.now();
    const classId = String(payload?.classId || '').trim().toLowerCase();
    const keyPool = isClass2Request(classId) && (hasAnyClass2Key(env) || String(env.STRICT_CLASS2_KEYS || '') === '1')
      ? 'class2'
      : 'class1';
    const systemPrompt = skill === 'speaking' ? SPEAKING_SYSTEM_PROMPT : WRITING_SYSTEM_PROMPT;
    const userMessage = buildUserMessage(payload);
    const hasAudio = Boolean(payload?.telemetry?.hasAudio);

    let lastErr = null;

    // Layer 1: Groq Llama 3.3 70B with per-class multi-key rotation
    const groqKeys = getGroqKeys(env, classId);
    for (const key of groqKeys) {
      try {
        const res = await callGroqExaminer(systemPrompt, userMessage, key);
        const grade = sanitizeParsedGrade(res.raw, skill, hasAudio);
        return jsonResponse({ ok: true, engine: res.engine, keyPool, latencyMs: Date.now() - t0, grade }, 200, origin, url, allowed);
      } catch (err) {
        lastErr = err;
        if (err.status !== 429 && err.status !== 503) break;
      }
    }

    // Layer 2: Gemini 2.5 Flash (per-class multi-key rotation)
    const geminiKeys = getGeminiKeys(env, classId);
    for (const geminiKey of geminiKeys) {
      try {
        const res = await callGeminiExaminer(systemPrompt, userMessage, geminiKey);
        const grade = sanitizeParsedGrade(res.raw, skill, hasAudio);
        return jsonResponse({ ok: true, engine: res.engine, keyPool, latencyMs: Date.now() - t0, grade }, 200, origin, url, allowed);
      } catch (gErr) {
        lastErr = gErr;
      }
    }

    // Layer 3: Cloudflare Workers AI fallback
    if (env.AI) {
      try {
        const res = await callCloudflareExaminer(systemPrompt, userMessage, env);
        const grade = sanitizeParsedGrade(res.raw, skill, hasAudio);
        return jsonResponse({ ok: true, engine: res.engine, keyPool, latencyMs: Date.now() - t0, grade }, 200, origin, url, allowed);
      } catch (cfErr) {
        lastErr = cfErr;
      }
    }

    return jsonResponse(
      { ok: false, error: lastErr?.message || 'AI examiner provider unavailable' },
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
