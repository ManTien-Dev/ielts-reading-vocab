/* ==========================================================================
   TOTORO IELTS MASTER — WRITING STUDIO ENGINE
   - Unified Single-Deck Flashcard (Flow -> Vocab -> Paraphrase -> Grammar)
   - Ultra-Strict Recall Check (Exact Typing 30s/40s + 35s Flow Order + Cooldowns)
   - Task Lock Gate (100% Mastery + 4s Old-Review Speed Quiz + 10m Idle Lockout)
   - 3-Test Sequential Exam (Test 1 Domino 60s -> Test 2 Grammar Builder 35s/q -> Test 3 Retry Gate + AI/Key)
   - Real Exam Practice Hub (57 Prompts, Practice & Light-Only Inspera Exam 40m + 2/2 Anti-Cheat)
   - Full Teacher Bypass (giaovien/admin never blocked or locked)
   ========================================================================== */
(function () {
  'use strict';

  const MASTERY_KEY_BASE = 'totoro_writing_mastery_v1_';
  const COOLDOWN_KEY_BASE = 'totoro_writing_cooldown_v1_';
  const TASK_PROG_KEY_BASE = 'totoro_writing_task_prog_v1_';
  const TASK_LOCK_KEY_BASE = 'totoro_writing_task_lock_v1_';
  const SPEED_UNLOCK_KEY_BASE = 'totoro_writing_sq_unlock_v1_';
  const PRAC_HIST_KEY_BASE = 'totoro_writing_prac_hist_v1_';
  const PRAC_LOCK_KEY_BASE = 'totoro_writing_prac_lock_v1_';

  const IDLE_LIMIT_MS = 10 * 60 * 1000;
  const LOCK_PENALTY_MS = 30 * 60 * 1000;
  const T1_TIME_LIMIT_SEC = 120;
  const T2_PER_SENT_SEC = 60;
  const SQ_PER_Q_MS = 4000;

  const WS_UI_SVG = {
    panelLeft: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/></svg>',
    zoomIn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/><path d="M11 8v6"/><path d="M8 11h6"/></svg>',
    externalLink: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
    retry: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
  };

  function getSplitBounds(isTask1) {
    return isTask1
      ? { key: 'totoro_ws_split_t1', def: 46, min: 24, max: 62 }
      : { key: 'totoro_ws_split_t2', def: 32, min: 20, max: 58 };
  }
  function getSavedSplitRatio(isTask1) {
    const b = getSplitBounds(isTask1);
    try {
      const v = Number(localStorage.getItem(b.key));
      if (Number.isFinite(v) && v >= b.min && v <= b.max) return v;
    } catch (_) {}
    return b.def;
  }
  function saveSplitRatio(isTask1, pct) {
    const b = getSplitBounds(isTask1);
    const clamped = Math.max(b.min, Math.min(b.max, Number(pct) || b.def));
    try { localStorage.setItem(b.key, clamped.toFixed(1)); } catch (_) {}
    return clamped;
  }

  function B() { return window.__VOCAB_BRIDGE__ || null; }
  function DATA() {
    return window.WRITING_STUDIO_DATA || { SUBTOPICS: [], MODULES: [], PARAPHRASES: [], PRACTICE_PROMPTS: [] };
  }
  function DATA_T1() {
    return window.WRITING_TASK1_DATA || { TASK1_PROMPTS: [], FULL_TESTS: [] };
  }
  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function toast(msg) {
    if (typeof window.showToast === 'function') window.showToast(msg);
    else B()?.showToast?.(msg);
  }
  function getUid() {
    const u = B()?.getScopedUid?.() || B()?.getCurrentUser?.()?.id || 'guest';
    return String(u || 'guest').trim().toLowerCase();
  }
  function isTeacherBypass() {
    try {
      const b = B();
      if (b?.isTeacherMode?.() || b?.isTeacherPreviewing?.()) return true;
      const u = b?.getCurrentUser?.();
      const role = String(u?.role || '').trim().toLowerCase();
      if (role === 'teacher' || role === 'admin') return true;
      const uid = getUid();
      if (uid === 'giaovien' || uid === 'teacher' || uid === 'admin') return true;
    } catch (_) {}
    return false;
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  function normStr(s) {
    return String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  }
  function getParaphraseAccepted(p) {
    const fromAcc = Array.isArray(p?.accepted) ? p.accepted : [];
    const fromItems = Array.isArray(p?.items) ? p.items.map((it) => it?.en).filter(Boolean) : [];
    const seen = new Set();
    const out = [];
    [...fromAcc, ...fromItems].forEach((x) => {
      const k = normStr(x);
      if (k && !seen.has(k)) {
        seen.add(k);
        out.push(String(x).trim());
      }
    });
    if (!out.length && p?.en) out.push(String(p.en).trim());
    return out;
  }
  function fmtMmSs(totalSec) {
    const s = Math.max(0, Math.floor(totalSec));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  /* ================= STORAGE HELPERS ================= */
  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return fallback;
  }
  function writeJson(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (_) {}
  }

  function getMasteryMap() { return readJson(MASTERY_KEY_BASE + getUid(), {}); }
  function saveMasteryMap(m) { writeJson(MASTERY_KEY_BASE + getUid(), m); }
  function getCooldownMap() { return readJson(COOLDOWN_KEY_BASE + getUid(), {}); }
  function saveCooldownMap(m) { writeJson(COOLDOWN_KEY_BASE + getUid(), m); }
  function getTaskProgMap() { return readJson(TASK_PROG_KEY_BASE + getUid(), {}); }
  function saveTaskProgMap(m) {
    writeJson(TASK_PROG_KEY_BASE + getUid(), m);
    window.__VOCAB_BRIDGE__?.syncPushCurrentUser?.(false);
  }
  function getSpeedUnlockMap() { return readJson(SPEED_UNLOCK_KEY_BASE + getUid(), {}); }
  function saveSpeedUnlockMap(m) { writeJson(SPEED_UNLOCK_KEY_BASE + getUid(), m); }
  function getPracticeHist() { return readJson(PRAC_HIST_KEY_BASE + getUid(), []); }
  function savePracticeHist(arr) {
    const trimmed = (arr || []).slice(0, 60).map((item, idx) => {
      if (idx < 30) return item;
      const copy = { ...item };
      delete copy.report;
      delete copy.report1;
      delete copy.report2;
      return copy;
    });
    writeJson(PRAC_HIST_KEY_BASE + getUid(), trimmed);
    window.__VOCAB_BRIDGE__?.syncPushCurrentUser?.(false, { force: true });
  }

  function getLockout(keyBase) {
    if (isTeacherBypass()) {
      try { localStorage.removeItem(keyBase + getUid()); } catch (_) {}
      return null;
    }
    const uid = getUid();
    const info = readJson(keyBase + uid, null);
    if (!info || !info.until) return null;
    const until = Number(info.until || 0);
    const origin = until - LOCK_PENALTY_MS;
    // Respect Teacher Unlock All & Per-Task Unlock!
    try {
      const unlockAll = Number(localStorage.getItem(`ielts_teacher_unlocked_at_${uid}`) || 0);
      const perMap = readJson(`ielts_teacher_task_unlocks_v1_${uid}`, {});
      const lockKey = keyBase === PRAC_LOCK_KEY_BASE ? 'w_prac_lock' : (info.modId || 'w_task_lock');
      const perUnlock = Math.max(Number(perMap[lockKey] || 0), Number(perMap.w_task_lock || 0));
      if ((unlockAll > 0 && origin <= unlockAll) || (perUnlock > 0 && origin <= perUnlock)) {
        localStorage.removeItem(keyBase + uid);
        return null;
      }
    } catch (_) {}
    const rem = until - Date.now();
    if (rem > 0) return { ...info, remainingMs: rem };
    try { localStorage.removeItem(keyBase + uid); } catch (_) {}
    return null;
  }
  function setLockout(keyBase, reason, modId = '') {
    if (isTeacherBypass()) return null;
    const resolvedModId = modId || examState?.mod?.id || state?.activeTaskModId || state?.selectedModId || '';
    const payload = { until: Date.now() + LOCK_PENALTY_MS, reason: reason || 'Vi phạm quy chế', modId: resolvedModId };
    writeJson(keyBase + getUid(), payload);
    window.__VOCAB_BRIDGE__?.syncPushCurrentUser?.(false, { force: true });
    return payload;
  }

  function getCardCooldownSec(cardId) {
    if (isTeacherBypass()) return 0;
    const map = getCooldownMap();
    const until = Number(map[cardId] || 0);
    const rem = Math.ceil((until - Date.now()) / 1000);
    return rem > 0 ? rem : 0;
  }
  function setCardCooldown(cardId, sec) {
    if (isTeacherBypass()) return;
    const map = getCooldownMap();
    map[cardId] = Date.now() + sec * 1000;
    saveCooldownMap(map);
  }

  /* ================= SHORT CLEAN FLOW TITLES (NO LESSON 1.1 / NHÁNH 1 CLUTTER) ================= */
  const SHORT_FLOW_TITLES = {
    w_st01_m01: 'Causes',
    w_st01_m02: 'Effects',
    w_st01_m03: 'Solutions',
    w_st01_m04: 'Benefits',
    w_st01_m05: 'Nutrition',
    w_st01_m06: 'Physical Health',
    w_st01_m07: 'Family Communication',
    w_st01_m08: 'Family Conflict',
    w_st01_m09: "Children's Mental Health",
    w_st01_m10: 'Education & Parental Support',
    w_st01_m11: 'Crime & Juvenile Delinquency',
    w_st01_m12: 'Technology Use',
    w_st01_m13: 'Childcare',
    w_st01_m14: 'Marriage',
    w_st01_m15: 'Fertility',
    w_st02_m01: 'Salary & Financial Security',
    w_st02_m02: 'Meaningful Work & Motivation',
    w_st02_m03: 'Career Mobility & Skills',
    w_st02_m04: 'Company Loyalty & Trust',
    w_st02_m05: 'Supportive Workplace Culture',
    w_st02_m06: 'Lương cao & Cái giá Overwork',
    w_st02_m07: 'Chống làm việc quá sức',
    w_st02_m08: 'Khoảng cách lương lãnh đạo',
    w_st02_m09: 'Thu hẹp khoảng cách lương',
    w_st02_m10: 'Lệch ngành & Khoa học cơ bản',
    w_st02_m11: 'Khuyến khích khoa học cơ bản',
    w_st02_m12: 'Chảy máu chất xám',
    w_st02_m13: 'Ngăn chặn chảy máu chất xám',
    w_st02_m14: 'Đi làm sớm sau lớp 12',
    w_st02_m15: 'Phá trần sự nghiệp đi làm sớm',
    w_st03_m01: 'Remote Work & Online Benefits',
    w_st03_m02: 'Reduced Face-to-Face & Isolation',
    w_st03_m03: 'Automation & AI Benefits',
    w_st03_m04: 'Automation & AI Over-Reliance',
    w_st03_m05: 'AI Limits & Lifelong Learning',
    w_st03_m06: 'Self-Employment & Contract Risks',
    w_st03_m07: 'CT1A • Học trực tuyến (Lợi ích)',
    w_st03_m08: 'CT1B • Học màn hình vs Trường lớp',
    w_st03_m09: 'CT2A • Dữ liệu số & Hỗ trợ an ninh',
    w_st03_m10: 'CT2B • Lộ dữ liệu & Tội phạm mạng',
    w_st04_m01: 'Less Family Time (Causes)',
    w_st04_m02: 'Screen Reliance (Effects)',
    w_st04_m03: 'Rebuilding Family Time',
    w_st04_m04: 'Parental Supervision',
    w_st04_m05: 'Child Freedom & Autonomy',
    w_st04_m06: 'Starting School Early',
    w_st04_m07: 'Early Pressure vs. Play',
    w_st04_m08: 'Small Families (Pros)',
    w_st04_m09: 'Small Families & Birth Rates',
    w_st04_m10: 'Friendships & Peer Pressure',
    w_st04_m11: 'Youth Crime & Intervention',
    w_st04_m12: 'Supporting Young Families',
    w_st04_m13: 'Elderly Care & Generations'
  };

  function flowLabel(mod) {
    if (!mod) return '';
    return SHORT_FLOW_TITLES[mod.id] || mod.title || '';
  }

  /* ================= UNIFIED DECK BUILDER (OVERVIEW -> BRANCH FLOW + BRANCH VOCAB -> PARAPHRASE · NO GRAMMAR) ================= */
  function buildModuleCards(mod) {
    if (!mod) return [];
    const cards = [];
    const label = flowLabel(mod);
    const sf = mod.smartFlow || {};
    const isMultiBranch = sf.mode === 'branches' && Array.isArray(sf.rows) && sf.rows.length > 0;

    // 1. Overview Idea Flow card first (Orientation Map ONLY — NOT tested with Đã thuộc!)
    cards.push({
      id: `${mod.id}_flow`,
      modId: mod.id,
      kind: 'flow',
      untested: true,
      pos: 'IDEA FLOW',
      lesson: label,
      en: label,
      vi: (mod.viFlowSteps || []).join(' ➔ '),
      steps: mod.viFlowSteps || []
    });

    const posMapVi = { phr: 'CỤM TỪ', phrase: 'CỤM TỪ', n: 'DANH TỪ', noun: 'DANH TỪ', v: 'ĐỘNG TỪ', verb: 'ĐỘNG TỪ', adj: 'TÍNH TỪ', adv: 'TRẠNG TỪ' };
    const makeVocabCard = (v, i) => {
      const rawPos = String(v.pos || 'phr').trim().toLowerCase();
      return {
        id: `${mod.id}_v${i + 1}`,
        modId: mod.id,
        kind: 'vocab',
        pos: posMapVi[rawPos] || 'CỤM TỪ',
        lesson: label,
        en: v.en,
        vi: v.vi,
        example: v.example || '',
        viPrompt: v.viPrompt || '',
        enRef: v.enRef || '',
        trapOpts: v.trapOpts || []
      };
    };

    // 2. Multi-branch modules: Overview Vocab (-1) -> Branch Flow card -> Vocab of that exact branch!
    if (isMultiBranch) {
      const vocabs = mod.vocab || [];
      vocabs.forEach((v, i) => {
        if (v.branchIdx === -1) {
          cards.push(makeVocabCard(v, i));
        }
      });
      sf.rows.forEach((row, rIdx) => {
        cards.push({
          id: `${mod.id}_bf_${rIdx}`,
          modId: mod.id,
          kind: 'branch_flow',
          branchIdx: rIdx,
          branchTotal: sf.rows.length,
          branchRow: row,
          untested: true,
          pos: `NHÁNH ${rIdx + 1} / ${sf.rows.length}`,
          lesson: label,
          en: row.label,
          vi: ((row.detailNodes || row.nodes) || []).join(' → ')
        });
        vocabs.forEach((v, i) => {
          if ((v.branchIdx ?? 0) === rIdx) {
            cards.push(makeVocabCard(v, i));
          }
        });
      });
    } else {
      // Single-chain modules: Overview 4-station card -> all Vocab cards
      (mod.vocab || []).forEach((v, i) => {
        cards.push(makeVocabCard(v, i));
      });
    }

    // 3. Paraphrase cards at the end (if any)
    (mod.paraphrases || []).forEach((p, i) => {
      cards.push({
        id: `${mod.id}_p${i + 1}`,
        modId: mod.id,
        kind: 'paraphrase',
        pos: 'PARAPHRASE',
        lesson: label,
        en: p.en,
        vi: p.vi,
        items: p.items || [],
        accepted: getParaphraseAccepted(p),
        example: p.example || '',
        viPrompt: p.viPrompt || '',
        enRef: p.enRef || '',
        trapOpts: p.trapOpts || []
      });
    });
    return cards;
  }

  function getModById(id) {
    return (DATA().MODULES || []).find((m) => m.id === id) || null;
  }

  function getLearnableCards(mod) {
    return buildModuleCards(mod).filter((c) => !c.untested);
  }

  function getModMasteryStats(mod) {
    const cards = getLearnableCards(mod);
    const mmap = getMasteryMap();
    const done = cards.filter((c) => mmap[c.id]?.level === 3).length;
    return { done, total: cards.length, pct: Math.round((done / Math.max(1, cards.length)) * 100) };
  }

  /* Fuzzy Spelling & Levenshtein Detector for Writing Accuracy (Zero False Positives on Real Words) */
  let cachedValidLexicon = null;
  function getValidEnglishLexicon() {
    if (cachedValidLexicon) return cachedValidLexicon;
    const lex = new Set();
    const addTokens = (str) => {
      const m = String(str || '').match(/[A-Za-z'-]{3,}/g);
      if (!m) return;
      for (let i = 0; i < m.length; i++) lex.add(m[i].toLowerCase());
    };
    const d = DATA();
    (d.MODULES || []).forEach((mod) => {
      addTokens(mod.title);
      (mod.sentences || []).forEach((s) => { addTokens(s.enKey); addTokens(s.grammar); });
      (mod.vocab || []).forEach((v) => { addTokens(v.en); addTokens(v.example); });
      (mod.paraphrases || []).forEach((p) => {
        addTokens(p.rootEn);
        (p.items || []).forEach((it) => addTokens(it.en));
      });
    });
    (d.PRACTICE_PROMPTS || []).forEach((p) => {
      addTokens(p.prompt);
      (p.paraphrases || []).forEach(addTokens);
    });
    if (window.IPA_DICT && typeof window.IPA_DICT === 'object') {
      Object.keys(window.IPA_DICT).forEach((k) => lex.add(k.toLowerCase()));
    }
    if (Array.isArray(window.RAW_VOCAB_DATA)) {
      window.RAW_VOCAB_DATA.forEach((it) => { addTokens(it.word); addTokens(it.example); });
    }
    const extraIeltsValid = (
      'fierce stagnant skyrocketing soaring mounting escalating pressing intense severe acute ' +
      'relentless cutthroat unspoken implicit constant perpetual prolong prolonging prolonged ' +
      'extend extending extended overtime workday burnout exhaustion fatigue decline declining ' +
      'declined refuse refusing refused dedication commitment loyalty prospects advancement ' +
      'reachable available assign assigning assigned delegate delegating delegated supplementary ' +
      'secondary essentials necessities expenses affordable unaffordable metropolitan urban ' +
      'corporate workplace employees employers workers salaries wages income living costs ' +
      'financial pressure strain burden stress anxiety depression productivity efficiency ' +
      'automation technological digital connectivity smartphones messaging platforms devices ' +
      'routine manual labor labour displaced displacement unemployment retraining reskilling ' +
      'legislation regulation enforcement subsidies incentives initiatives awareness campaigns'
    );
    addTokens(extraIeltsValid);
    cachedValidLexicon = lex;
    return lex;
  }

  function addInflections(word, set) {
    set.add(word);
    set.add(`${word}s`);
    set.add(`${word}es`);
    set.add(`${word}d`);
    set.add(`${word}ed`);
    set.add(`${word}ing`);
    set.add(`${word}ly`);
    if (word.endsWith('y') && word.length > 3) {
      set.add(`${word.slice(0, -1)}ies`);
      set.add(`${word.slice(0, -1)}ied`);
    }
    if (word.endsWith('e') && word.length > 3) {
      set.add(`${word.slice(0, -1)}ing`);
    }
  }

  function editDistance(a, b) {
    const m = a.length, n = b.length;
    if (Math.abs(m - n) > 2) return 9;
    const dp = Array.from({ length: m + 1 }, (_, i) => i);
    for (let j = 1; j <= n; j++) {
      let prev = dp[0];
      dp[0] = j;
      for (let i = 1; i <= m; i++) {
        const tmp = dp[i];
        dp[i] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[i], dp[i - 1]);
        prev = tmp;
      }
    }
    return dp[m];
  }

  function detectSpellingTypos(userText, targetPhrases) {
    const userWords = (String(userText || '').match(/[A-Za-z'-]{5,}/g) || []);
    const validLex = getValidEnglishLexicon();
    const targetWords = new Set();
    const validForms = new Set();
    (targetPhrases || []).forEach((ph) => {
      (String(ph || '').match(/[A-Za-z'-]{5,}/g) || []).forEach((w) => {
        const lowW = w.toLowerCase();
        targetWords.add(lowW);
        addInflections(lowW, validForms);
      });
    });
    const typos = [];
    const seen = new Set();
    for (const uw of userWords) {
      const low = uw.toLowerCase();
      if (targetWords.has(low) || validForms.has(low) || validLex.has(low) || seen.has(low)) continue;
      for (const tw of targetWords) {
        if (Math.abs(low.length - tw.length) <= 2 && low[0] === tw[0]) {
          const dist = editDistance(low, tw);
          const maxDist = tw.length >= 8 ? 2 : 1;
          if (dist > 0 && dist <= maxDist) {
            typos.push(uw);
            seen.add(low);
            break;
          }
        }
      }
    }
    return typos;
  }

  /* ================= STATE ================= */
  const state = {
    selectedModId: null,
    chunksOnly: false,
    unmasteredOnly: false,
    cardIdx: 0,
    flipped: false,
    flowMaskOn: false,
    flowRevealed: {},
    activeTaskModId: null, // When studying inside an assigned/opened Task
    taskHubSubtopic: (() => {
      try {
        const s = JSON.parse(sessionStorage.getItem('totoro_ws_nav_v1') || '{}');
        return ['st01', 'st02', 'st03', 'st04'].includes(s.taskHubSubtopic) ? s.taskHubSubtopic : 'st01';
      } catch (_) { return 'st01'; }
    })(),
    pracView: (() => {
      try {
        const s = JSON.parse(sessionStorage.getItem('totoro_ws_nav_v1') || '{}');
        return ['portal', 'task1', 'task2', 'full'].includes(s.pracView) ? s.pracView : 'portal';
      } catch (_) { return 'portal'; }
    })(),    // 'portal' | 'task1' | 'task2' | 'full'
    pracT1Type: (() => {
      try { return JSON.parse(sessionStorage.getItem('totoro_ws_nav_v1') || '{}').pracT1Type || 'all'; } catch (_) { return 'all'; }
    })(),
    pracOutlineOpen: {},
    pracSubtopic: (() => {
      try { return JSON.parse(sessionStorage.getItem('totoro_ws_nav_v1') || '{}').pracSubtopic || 'all'; } catch (_) { return 'all'; }
    })(),
    pracType: (() => {
      try { return JSON.parse(sessionStorage.getItem('totoro_ws_nav_v1') || '{}').pracType || 'all'; } catch (_) { return 'all'; }
    })(),
    pracQuery: '',
    cooldownTicker: null,
    idleTicker: null,
    lastActivityAt: Date.now()
  };

  let recallState = null;
  let sqState = null;
  let examState = null;
  let pracState = null;
  let overlaysMounted = false;

  /* ================= AUDIO (YOUDAO US FRONT / UK BACK) ================= */
  function speakText(text, accent) {
    if (!text) return;
    if (window.AppCore?.audio?.speak) {
      window.AppCore.audio.speak(text, { accent: accent || 'en-US', engine: 'youdao', rate: 0.94 });
      return;
    }
    if (B()?.speakText) {
      B().speakText(text, accent || 'en-US', { engine: 'youdao' });
      return;
    }
    const type = accent === 'en-GB' ? 1 : 2;
    try {
      const a = new Audio(`https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(text)}&type=${type}`);
      a.play().catch(() => {});
    } catch (_) {}
  }

  function highlightInExample(sentence, target) {
    if (!sentence) return '';
    const safe = esc(sentence);
    if (!target || target.length < 3) return safe;
    const escTarget = esc(target).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return safe.replace(new RegExp(`(${escTarget})`, 'i'), '<mark class="fc-target-mark">$1</mark>');
  }

  /* ================= MOUNT MODALS ONCE ================= */
  function ensureOverlays() {
    if (overlaysMounted) return;
    overlaysMounted = true;
    const wrap = document.createElement('div');
    wrap.id = 'ws-overlays-root';
    wrap.innerHTML = `
      <div class="ws-modal-overlay" id="ws-recall-modal">
        <div class="ws-modal-card" id="ws-recall-card" onclick="event.stopPropagation()"></div>
      </div>
      <div class="ws-modal-overlay" id="ws-sq-modal">
        <div class="ws-modal-card" id="ws-sq-card" onclick="event.stopPropagation()"></div>
      </div>
      <div class="ws-modal-overlay" id="ws-task-exam-modal">
        <div class="ws-modal-card is-wide" id="ws-task-exam-card" onclick="event.stopPropagation()"></div>
      </div>
      <div class="ws-modal-overlay" id="ws-ac-modal">
        <div class="ws-modal-card" id="ws-ac-card" onclick="event.stopPropagation()"></div>
      </div>
      <div class="ws-exam-room" id="ws-practice-room"></div>
      <div class="ws-modal-overlay" id="ws-chart-zoom-modal" style="z-index:12000;" onclick="WritingStudio.closeTask1ChartZoom()">
        <div class="ws-modal-card is-wide ws-chart-zoom-card" id="ws-chart-zoom-body" onclick="event.stopPropagation()"></div>
      </div>
    `;
    document.body.appendChild(wrap);

    // Track activity for 10-min task idle monitor
    ['pointerdown', 'keydown', 'input'].forEach((ev) => {
      window.addEventListener(ev, () => { state.lastActivityAt = Date.now(); }, { passive: true });
    });

    // Global anti-cheat listener for Writing Recall, Task 3-Test & Practice/Exam Room
    let lastAcLeaveAt = 0;
    const triggerAcLeave = (reason) => {
      const now = Date.now();
      if (now - lastAcLeaveAt < 1500) return;
      lastAcLeaveAt = now;
      handleGlobalAntiCheatLeave(reason);
    };
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) triggerAcLeave('Chuyển tab trình duyệt');
    });
    window.addEventListener('blur', () => {
      if (pracState && !pracState.submitted) {
        setTimeout(() => {
          if (!document.hasFocus() && pracState && !pracState.submitted) {
            triggerAcLeave('Rời cửa sổ làm bài');
          }
        }, 180);
      }
    });

    // Keyboard shortcuts on Writing Flashcard
    document.addEventListener('keydown', (e) => {
      if (document.documentElement.getAttribute('data-skill') !== 'writing') return;
      if (recallState || sqState || examState || pracState) return;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      const root = document.getElementById('writing-flashcard-root');
      if (!root || root.offsetParent === null) return;
      if (e.code === 'Space') { e.preventDefault(); flipCard(); }
      else if (e.key === 'ArrowRight') stepCard(1);
      else if (e.key === 'ArrowLeft') stepCard(-1);
      else if (e.key === 'r' || e.key === 'R') speakCurrent(state.flipped ? 'en-GB' : 'en-US');
      else if (e.key === 'Escape') closeModDropdown();
      else if (state.flipped && e.key === '1') assessCard(1);
      else if (state.flipped && e.key === '2') assessCard(2);
      else if (state.flipped && e.key === '3') assessCard(3);
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('#ws-scope-wrap')) closeModDropdown();
    });
  }

  /* ================= FLASHCARD WORKSPACE (UNIFIED SINGLE DECK) ================= */
  function getActiveMod() {
    const mods = DATA().MODULES || [];
    if (!mods.length) return null;
    if (state.activeTaskModId) {
      const tm = getModById(state.activeTaskModId);
      if (tm) return tm;
    }
    if (!state.selectedModId || !getModById(state.selectedModId)) {
      state.selectedModId = mods[0].id;
    }
    return getModById(state.selectedModId);
  }

  function getVisibleCards(mod) {
    const base = buildModuleCards(mod);
    let list = state.shuffledOrder && state.shuffledModId === mod.id
      ? state.shuffledOrder.map((id) => base.find((c) => c.id === id)).filter(Boolean)
      : base;
    if (list.length !== base.length) list = base;
    if (state.chunksOnly) {
      const onlyChunks = list.filter((c) => !c.untested);
      if (onlyChunks.length) list = onlyChunks;
    }
    if (!state.unmasteredOnly) return list;
    const mmap = getMasteryMap();
    const unm = list.filter((c) => !c.untested && mmap[c.id]?.level !== 3);
    return unm.length ? unm : list;
  }

  function toggleFlowMask(e) {
    if (e) e.stopPropagation();
    state.flowMaskOn = !state.flowMaskOn;
    state.flowRevealed = {};
    renderFlashcardWorkspace();
  }
  function revealFlowNode(nodeKey, e) {
    if (e) e.stopPropagation();
    state.flowRevealed[nodeKey] = true;
    renderFlashcardWorkspace();
  }

  function buildFlowGapSetup(mod, includeDistractors) {
    const sf = mod?.smartFlow;
    if (!sf) return { targets: [], slots: [], bank: [], activeSlot: 0 };
    const targets = [];
    if (sf.mode === 'branches') {
      (sf.blanks || []).forEach((b, idx) => {
        const txt = sf.rows?.[b.r]?.nodes?.[b.c] || '';
        if (txt) targets.push({ slotIdx: idx, key: `${b.r}_${b.c}`, ans: txt });
      });
    } else {
      (sf.blanks || []).forEach((stIdx, idx) => {
        const txt = sf.stages?.[stIdx]?.text || '';
        if (txt) targets.push({ slotIdx: idx, key: `s_${stIdx}`, ans: txt });
      });
    }
    const extra = includeDistractors ? (sf.distractors || []) : [];
    const bank = shuffle([
      ...targets.map((t, i) => ({ id: `fg_ok_${i}`, text: t.ans })),
      ...extra.map((d, i) => ({ id: `fg_tr_${i}`, text: d }))
    ]);
    return {
      targets,
      slots: new Array(targets.length).fill(null),
      bank,
      activeSlot: 0
    };
  }

  function splitFlowCueClauses(cueText) {
    const raw = String(cueText || '').trim();
    if (!raw) return [''];
    const sepRe = /(\s*\/\s*|\s*,\s*|\s+—\s+|\s+→\s+)/;
    const m = raw.match(sepRe);
    if (m && m.index !== undefined) {
      const left = raw.slice(0, m.index + m[0].length).trim();
      const right = raw.slice(m.index + m[0].length).trim();
      const lw = left.replace(/[^\p{L}\p{N}\s]/gu, '').trim().split(/\s+/).filter(Boolean).length;
      const rw = right.replace(/[^\p{L}\p{N}\s]/gu, '').trim().split(/\s+/).filter(Boolean).length;
      if (lw >= 2 && rw >= 2) return [left, right];
    }
    return [raw];
  }

  function renderSmartFlowDiagram(mod, opts = {}) {
    const sf = mod?.smartFlow;
    if (!sf) {
      return `<div class="ws-flow-list">${(mod?.viFlowSteps || []).map((s, idx) => `<div class="ws-flow-step"><span class="ws-flow-num">${idx + 1}</span><span>${esc(s)}</span></div>`).join('')}</div>`;
    }
    const isEditable = Boolean(opts.editable);
    const isQuiz = Boolean(opts.quiz);
    const maskOn = Boolean(opts.maskOn);
    const revealed = opts.revealed || {};
    const targetMap = {};
    if (isQuiz && opts.targets) {
      opts.targets.forEach((t) => { targetMap[t.key] = t; });
    }

    const T1_STEP_ROLES = ['Nguyên nhân', 'Cơ chế', 'Hệ quả', 'Kết quả'];
    const T1_ARROW_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15"/><path d="m13 6 6 6-6 6"/></svg>';
    const T1_CHECK_SVG = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';

    const renderEditableNode = (key, cueText, isOutcome, stepNum, roleLabel) => {
      const val = opts.drafts?.[key] || '';
      const locked = Boolean(opts.locked?.[key]);
      const aud = opts.audit?.[key] || null;
      const hasVal = val.trim().length > 0;
      const isDone = locked || (hasVal && !(aud && !aud.pass));
      const boxCls = locked ? 'is-ok is-done' : (aud && !aud.pass ? 'is-bad' : (isDone ? 'is-done' : ''));
      const pasteGuard = !isTeacherBypass()
        ? "event.preventDefault(); WritingStudio.toastMsg('Không được dán bài — hãy tự gõ tiếng Anh để nhớ chính tả!');"
        : '';
      return `
        <div class="ws-t1-cell ${isOutcome ? 'is-outcome' : ''} ${boxCls}" data-t1-key="${key}">
          <div class="ws-t1-cell-head">
            <span class="ws-t1-step-badge"><span class="ws-t1-step-num">${stepNum}</span><span class="ws-t1-step-role">${esc(roleLabel)}</span></span>
            <span class="ws-t1-check" aria-hidden="true">${T1_CHECK_SVG}</span>
          </div>
          <div class="ws-t1-cue">${esc(cueText)}</div>
          <div class="ws-t1-input-wrap">
            <textarea class="ws-t1-input" id="ws-t1-node-${key}" data-t1-key="${key}" rows="2" ${locked ? 'readonly' : ''}
              placeholder="Gõ tiếng Anh cho mắt xích này..."
              spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off"
              onpaste="${pasteGuard}">${esc(val)}</textarea>
          </div>
          <div class="ws-t1-typo-bar" data-t1-typo-for="${key}"></div>
          ${!locked && aud && !aud.pass ? `<div class="ws-sf-node-err">${esc(aud.msg)}</div>` : ''}
        </div>
      `;
    };

    const renderSlotBtn = (t) => {
      const si = t.slotIdx;
      const filled = opts.slots?.[si];
      let cls = 'ws-sf-slot';
      if (si === opts.activeSlot && !opts.checked) cls += ' active-slot';
      if (filled) cls += ' filled';
      if (opts.checked && filled) cls += (filled.text === t.ans ? ' is-ok' : ' is-bad');
      const dropAttr = opts.dropHandler ? `ondragover="event.preventDefault()" ondrop="${opts.dropHandler}(event, ${si})"` : '';
      return `<button type="button" class="${cls}" ${dropAttr} onclick="${opts.clickHandler}(${si})">${filled ? esc(filled.text) : `Ô ${si + 1}`}</button>`;
    };

    if (sf.mode === 'branches') {
      if (isEditable) {
        return `
          <div class="ws-t1-board" onclick="event.stopPropagation()">
            ${(sf.rows || []).map((row, rIdx) => `
              <div class="ws-t1-row tone-${esc(row.tone || 'sage')}">
                <div class="ws-t1-tag tone-${esc(row.tone || 'sage')}">
                  <span class="ws-t1-tag-idx">0${rIdx + 1}</span>
                  <span class="ws-t1-tag-name">${esc(row.label)}</span>
                </div>
                ${(row.nodes || []).map((nd, cIdx) => {
                  const key = `${rIdx}_${cIdx}`;
                  const prevKey = cIdx > 0 ? `${rIdx}_${cIdx - 1}` : '';
                  const arrow = cIdx > 0 ? `<div class="ws-t1-arrow" data-t1-arrow-after="${prevKey}" aria-hidden="true">${T1_ARROW_SVG}</div>` : '';
                  const isOutcome = cIdx === row.nodes.length - 1;
                  const roleLbl = T1_STEP_ROLES[cIdx] || `Bước ${cIdx + 1}`;
                  return `${arrow}${renderEditableNode(key, nd, isOutcome, cIdx + 1, roleLbl)}`;
                }).join('')}
              </div>
            `).join('')}
          </div>
        `;
      }
      return `
        <div class="ws-sf-wrap" onclick="event.stopPropagation()">
          <div class="ws-sf-branches">
            ${(sf.rows || []).map((row, rIdx) => `
              <div class="ws-sf-branch-row">
                <span class="ws-sf-branch-lbl tone-${esc(row.tone || 'sage')}">${esc(row.label)}</span>
                <div class="ws-sf-nodes-track">
                  ${(row.nodes || []).map((nd, cIdx) => {
                    const key = `${rIdx}_${cIdx}`;
                    const arrow = cIdx > 0 ? '<span class="ws-sf-arrow" aria-hidden="true">→</span>' : '';
                    const isOutcome = cIdx === row.nodes.length - 1;
                    if (isQuiz && targetMap[key]) {
                      return `${arrow}${renderSlotBtn(targetMap[key])}`;
                    }
                    if (!isQuiz && maskOn && cIdx >= 1 && !revealed[key]) {
                      return `${arrow}<button type="button" class="ws-sf-masked-btn" onclick="WritingStudio.revealFlowNode('${key}', event)">Chạm mở mắt xích</button>`;
                    }
                    return `${arrow}<div class="ws-sf-node ${isOutcome ? 'is-outcome' : ''}">${esc(nd)}</div>`;
                  }).join('')}
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      `;
    }

    // Mode B: 2x2 Connected 4-Station Chain
    const stages = sf.stages || [];
    if (isEditable) {
      const renderEditableStation = (st, idx) => {
        const key = `s_${idx}`;
        const isOutcome = idx === stages.length - 1;
        return renderEditableNode(key, st.text, isOutcome, idx + 1, st.role || `Bước ${idx + 1}`);
      };
      if (stages.length === 4) {
        return `
          <div class="ws-t1-chain-grid" onclick="event.stopPropagation()">
            ${renderEditableStation(stages[0], 0)}
            <div class="ws-t1-arrow" data-t1-arrow-after="s_0" aria-hidden="true">${T1_ARROW_SVG}</div>
            ${renderEditableStation(stages[1], 1)}
            ${renderEditableStation(stages[2], 2)}
            <div class="ws-t1-arrow" data-t1-arrow-after="s_2" aria-hidden="true">${T1_ARROW_SVG}</div>
            ${renderEditableStation(stages[3], 3)}
          </div>
        `;
      }
      return `
        <div class="ws-t1-chain-grid" onclick="event.stopPropagation()">
          ${stages.map((st, idx) => renderEditableStation(st, idx)).join('')}
        </div>
      `;
    }

    const renderStation = (st, idx) => {
      const key = `s_${idx}`;
      const isOutcome = idx === stages.length - 1;
      const roleHeader = `
        <div class="ws-sf-role-row">
          <span class="ws-sf-num">${idx + 1}</span>
          <span class="ws-sf-role">${esc(st.role)}</span>
        </div>
      `;
      let innerHtml = '';
      if (isQuiz && targetMap[key]) {
        innerHtml = renderSlotBtn(targetMap[key]);
      } else if (!isQuiz && maskOn && idx >= 1 && !revealed[key]) {
        innerHtml = `<button type="button" class="ws-sf-masked-btn" onclick="WritingStudio.revealFlowNode('${key}', event)">Chạm mở mắt xích</button>`;
      } else {
        innerHtml = `<div class="ws-sf-text">${esc(st.text)}</div>`;
      }
      return `
        <div class="ws-sf-station ${isOutcome ? 'is-outcome' : ''}">
          ${roleHeader}
          ${innerHtml}
        </div>
      `;
    };

    if (stages.length === 4) {
      return `
        <div class="ws-sf-wrap" onclick="event.stopPropagation()">
          <div class="ws-sf-chain-grid">
            ${renderStation(stages[0], 0)}
            <span class="ws-sf-arrow" aria-hidden="true">→</span>
            ${renderStation(stages[1], 1)}
            ${renderStation(stages[2], 2)}
            <span class="ws-sf-arrow" aria-hidden="true">→</span>
            ${renderStation(stages[3], 3)}
          </div>
        </div>
      `;
    }
    return `
      <div class="ws-sf-wrap" onclick="event.stopPropagation()">
        <div class="ws-sf-chain-grid">
          ${stages.map((st, idx) => renderStation(st, idx)).join('')}
        </div>
      </div>
    `;
  }
  function closeModDropdown() {
    const w = document.getElementById('ws-scope-wrap');
    if (w) w.classList.remove('is-open');
  }
  function toggleModDropdown(e) {
    if (e) e.stopPropagation();
    const w = document.getElementById('ws-scope-wrap');
    if (w) w.classList.toggle('is-open');
  }
  function renderSingleBranchCard(card, opts = {}) {
    const row = card.branchRow || {};
    const nodes = (row.detailNodes && row.detailNodes.length) ? row.detailNodes : (row.nodes || []);
    const maskOn = Boolean(opts.maskOn);
    const revealed = opts.revealed || {};
    const rIdx = card.branchIdx || 0;
    const isFour = nodes.length === 4;
    return `
      <div class="ws-branch-focus-box" onclick="event.stopPropagation()">
        <div class="ws-sf-detail-track ${isFour ? 'is-4' : 'is-3'}">
          ${nodes.map((nd, cIdx) => {
            const key = `b_${rIdx}_${cIdx}`;
            const arrow = cIdx > 0 ? '<span class="ws-sf-arrow" aria-hidden="true">→</span>' : '';
            const isOutcome = cIdx === nodes.length - 1;
            if (maskOn && cIdx >= 1 && !revealed[key]) {
              return `${arrow}<button type="button" class="ws-sf-masked-btn" onclick="WritingStudio.revealFlowNode('${key}', event)">Mắt xích ${cIdx + 1}</button>`;
            }
            return `
              ${arrow}
              <div class="ws-sf-detail-node ${isOutcome ? 'is-outcome' : ''}">
                <span class="ws-sf-num">${cIdx + 1}</span>
                <span class="ws-sf-detail-txt">${esc(nd)}</span>
              </div>
            `;
          }).join('')}
        </div>
        ${row.detailVi ? `<div class="ws-branch-detail-vi">${esc(row.detailVi)}</div>` : ''}
      </div>
    `;
  }

  function shuffleDeck() {
    const mod = getActiveMod();
    if (!mod) return;
    const base = buildModuleCards(mod);
    const flow = base.filter((c) => c.kind === 'flow');
    const rest = shuffle(base.filter((c) => !c.untested));
    state.shuffledModId = mod.id;
    state.shuffledOrder = [...flow, ...rest].map((c) => c.id);
    state.cardIdx = 0;
    state.flipped = false;
    renderFlashcardWorkspace();
    toast('Đã trộn ngẫu nhiên thứ tự thẻ từ vựng trong bài!');
  }

  function openCardListModal() {
    ensureOverlays();
    const mod = getActiveMod();
    if (!mod) return;
    const cards = buildModuleCards(mod);
    const mmap = getMasteryMap();
    const cardEl = document.getElementById('ws-ac-card');
    if (!cardEl) return;
    cardEl.innerHTML = `
      <div class="ws-modal-head">
        <div class="ws-modal-title">${esc(flowLabel(mod))}</div>
        <button type="button" class="btn" style="padding:6px 12px;" onclick="WritingStudio.closeAcModal()">Đóng</button>
      </div>
      <div style="display:flex;flex-direction:column;gap:6px;max-height:58vh;overflow-y:auto;padding-right:4px;">
        ${cards.map((c, idx) => {
          const lv = mmap[c.id]?.level || 0;
          const isAnyFlow = c.kind === 'flow' || c.kind === 'branch_flow';
          const badge = c.kind === 'flow' ? 'FLOW' : (c.kind === 'branch_flow' ? `NHÁNH ${(c.branchIdx || 0) + 1}` : (c.kind === 'paraphrase' ? 'PARA' : 'VOCAB'));
          const status = c.untested
            ? '<span class="ws-pill">Bản đồ</span>'
            : (lv === 3 ? '<span class="ws-pill ok">Đã thuộc</span>' : (lv === 2 ? '<span class="ws-pill">Nhớ chậm</span>' : '<span style="font-size:11.5px;color:var(--ink-3);">Chưa thuộc</span>'));
          return `
            <button type="button" class="ws-mini-row" style="padding:9px 11px;font-size:12.5px;" onclick="WritingStudio.closeAcModal(); WritingStudio.jumpCard(${idx});">
              <span class="ws-kind-badge ${isAnyFlow ? 'is-flow' : (c.kind === 'paraphrase' ? 'is-para' : '')}">${badge}</span>
              <span style="flex:1;min-width:0;text-align:left;">
                <strong style="display:block;color:var(--ink);">${esc(c.en)}</strong>
                <span style="font-size:11.5px;color:var(--ink-2);">${esc(c.vi)}</span>
              </span>
              ${status}
            </button>
          `;
        }).join('')}
      </div>
    `;
    document.getElementById('ws-ac-modal').classList.add('open');
  }

  function syncLiveWidgets() {
    if (document.documentElement.getAttribute('data-skill') !== 'writing') return;
    const copyTxt = (srcId, dstId) => {
      const s = document.getElementById(srcId);
      const d = document.getElementById(dstId);
      if (s && d && d.textContent !== s.textContent) d.textContent = s.textContent;
    };
    copyTxt('timer-digits', 'ws-timer-digits');
    copyTxt('timer-status-text', 'ws-timer-status-text');
    copyTxt('timer-play-text', 'ws-timer-play-text');
    copyTxt('timer-today-total', 'ws-timer-today-total');
    copyTxt('study-idle-clock-val', 'ws-idle-clock-val');

    const srcArc = document.getElementById('chrono-arc');
    const dstArc = document.getElementById('ws-chrono-arc');
    if (srcArc && dstArc) {
      const off = srcArc.style.strokeDashoffset || srcArc.getAttribute('stroke-dashoffset') || '351.86';
      dstArc.style.strokeDashoffset = off;
    }
    const srcIdleBar = document.getElementById('study-idle-clock-bar');
    const dstIdleBar = document.getElementById('ws-idle-clock-bar');
    if (srcIdleBar && dstIdleBar) dstIdleBar.style.width = srcIdleBar.style.width || '0%';

    const upSrc = document.getElementById('timer-mode-up');
    const dnSrc = document.getElementById('timer-mode-down');
    document.getElementById('ws-timer-mode-up')?.classList.toggle('active', Boolean(upSrc?.classList.contains('active')));
    document.getElementById('ws-timer-mode-down')?.classList.toggle('active', Boolean(dnSrc?.classList.contains('active')));
  }

  function renderFlashcardWorkspace() {
    ensureOverlays();
    const root = document.getElementById('writing-flashcard-root');
    if (!root) return;
    if (window.AccessPolicy && !window.AccessPolicy.can('writing.flow_mindmap')) {
      root.innerHTML = `
        <div class="tot-section-shell" style="text-align:center;padding:34px 22px;display:flex;flex-direction:column;align-items:center;gap:12px;">
          <h3 style="margin:0;font-size:17px;color:var(--ink);">IELTS Writing Practice · Đề Thi Thật</h3>
          <p style="margin:0;font-size:13.5px;color:var(--ink-2);max-width:520px;line-height:1.55;">
            Lớp của bạn sử dụng giáo án độc lập. Hãy luyện trực tiếp với kho <strong>28 đề Task 1 Cambridge 14–20</strong>, <strong>57 đề Task 2</strong> &amp; <strong>16 Full Test 60 phút</strong> kèm chấm AI IELTS 4 tiêu chí!
          </p>
          <button type="button" class="btn btn-primary" style="padding:9px 18px;" onclick="window.TotoroUI?.enterSkillMode?.('Writing', 'practice')">Mở Luyện Đề Writing →</button>
        </div>
      `;
      return;
    }
    const mod = getActiveMod();
    if (!mod) {
      root.innerHTML = '<div style="padding:24px;text-align:center;color:var(--ink-2);">Chưa có dữ liệu Writing.</div>';
      return;
    }

    const allModCards = getLearnableCards(mod);
    const cards = getVisibleCards(mod);
    if (state.cardIdx >= cards.length) state.cardIdx = 0;
    if (state.cardIdx < 0) state.cardIdx = cards.length - 1;
    const card = cards[state.cardIdx];
    const mmap = getMasteryMap();
    const mStats = getModMasteryStats(mod);
    const slowCnt = allModCards.filter((c) => mmap[c.id]?.level === 2).length;
    const unlearnedCnt = Math.max(0, mStats.total - mStats.done - slowCnt);
    const dueCnt = allModCards.filter((c) => mmap[c.id]?.level === 3 && mmap[c.id]?.nextDue && Date.now() >= mmap[c.id].nextDue).length;
    const okPct = Math.round((mStats.done / Math.max(1, mStats.total)) * 100);
    const slowPct = Math.round((slowCnt / Math.max(1, mStats.total)) * 100);
    const unlPct = Math.max(0, 100 - okPct - slowPct);
    const donutCirc = 194.8;
    const okDashOff = (donutCirc * (1 - okPct / 100)).toFixed(2);
    const warmDashOff = (donutCirc * (1 - Math.min(100, okPct + slowPct) / 100)).toFixed(2);

    const cdSec = getCardCooldownSec(card.id);
    const stLevel = mmap[card.id]?.level || 0;
    const isTaskMode = Boolean(state.activeTaskModId);
    const taskDlInfo = isTaskMode ? (window.TeacherStudio?.getTaskDeadlineInfo?.(mod.id) || { hasDeadline: false }) : { hasDeadline: false };
    const canStartTest = isTeacherBypass() || mStats.done >= mStats.total;
    const idleElapsedSec = Math.floor((Date.now() - state.lastActivityAt) / 1000);
    // Keep Task Study controls merged cleanly into the single .study-top-bar (zero extra row pushing Flashcard controls off-screen!)
    const taskBannerHtml = '';

    // Custom Totoro Scope Dropdown (matches Reading 1-to-1, clean short flow titles)
    const modMenuHtml = (DATA().SUBTOPICS || []).map((st) => {
      const stMods = (DATA().MODULES || []).filter((m) => m.subtopic === st.key);
      return `
        <div class="tot-scope-group-lbl">${esc(st.title)}</div>
        ${stMods.map((m) => {
          const active = m.id === mod.id;
          return `
            <button type="button" class="tot-scope-item ${active ? 'is-active' : ''}" role="option" aria-selected="${active ? 'true' : 'false'}" onclick="WritingStudio.selectModule('${esc(m.id)}')">
              <span class="tot-scope-item-txt">${esc(flowLabel(m))}</span>
              ${active ? '<svg class="tot-scope-check" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
            </button>
          `;
        }).join('')}
      `;
    }).join('');

    // Adaptive word sizing inside Reading's .fc-word (matches Reading bold hero scale)
    const wc = String(card.en || '').split(/\s+/).length;
    let wordSizeCls = 'ws-word-sm';
    if (card.kind === 'grammar') wordSizeCls = 'ws-word-formula';
    else if (wc >= 5) wordSizeCls = 'ws-word-lg';
    else if (wc >= 3) wordSizeCls = 'ws-word-md';

    const statusCls = stLevel === 3 ? 'fc-status-mastered' : (stLevel === 2 ? 'fc-status-slow' : (stLevel === 1 ? 'fc-status-unremembered' : ''));
    const statusTxt = stLevel === 3 ? 'Đã thuộc' : (stLevel === 2 ? 'Nhớ chậm' : (stLevel === 1 ? 'Chưa nhớ' : ''));
    const showAudio = card.kind === 'vocab' || card.kind === 'paraphrase';
    const isAnyFlow = card.kind === 'flow' || card.kind === 'branch_flow';
    const flowSubMeta = mod.smartFlow?.mode === 'branches'
      ? `${(mod.smartFlow.rows || []).length} nhánh nhân quả · Bản đồ tổng quan`
      : 'Chuỗi 4 trạm nhân quả · Bản đồ định hướng';
    const metaTag = card.kind === 'flow'
      ? flowSubMeta
      : (card.kind === 'branch_flow' ? `Mạch lập luận chi tiết · Nhánh ${(card.branchIdx || 0) + 1}` : '');

    // Back body — exact Reading clean hierarchy (NO Vietnamese example translation!)
    let backBodyHtml = '';
    if (card.kind === 'flow') {
      backBodyHtml = renderSmartFlowDiagram(mod, { maskOn: state.flowMaskOn, revealed: state.flowRevealed });
    } else if (card.kind === 'branch_flow') {
      backBodyHtml = renderSingleBranchCard(card, { maskOn: state.flowMaskOn, revealed: state.flowRevealed });
    } else if (card.kind === 'paraphrase') {
      const primaryTarget = card.items?.[0]?.en || '';
      backBodyHtml = `
        <div class="fc-back-meaning">${esc(card.vi)}</div>
        <div class="ws-para-section">
          <div class="ws-para-lbl">PARAPHRASE C1–C2</div>
          <div class="ws-para-chips">
            ${(card.items || []).map((it) => `
              <div class="ws-para-chip">
                <span class="ws-para-chip-en">${esc(it.en)}</span>
                <span class="ws-para-chip-vi">${esc(it.vi)}</span>
              </div>
            `).join('')}
          </div>
        </div>
        ${card.example ? `<div class="fc-sentence-box">${highlightInExample(card.example, primaryTarget)}</div>` : ''}
      `;
    } else {
      backBodyHtml = `
        <div class="fc-back-meaning">${esc(card.vi)}</div>
        ${card.example ? `<div class="fc-sentence-box">${highlightInExample(card.example, card.en)}</div>` : ''}
      `;
    }

    const kindBadge = (c) => c.kind === 'flow'
      ? '<span class="ws-kind-badge is-flow">Flow</span>'
      : c.kind === 'branch_flow'
        ? `<span class="ws-kind-badge is-flow">N${(c.branchIdx || 0) + 1}</span>`
        : c.kind === 'paraphrase'
          ? '<span class="ws-kind-badge is-para">Para</span>'
          : '<span class="ws-kind-badge">Vocab</span>';

    const miniListHtml = cards.map((c, idx) => {
      const lv = mmap[c.id]?.level || 0;
      return `
        <button type="button" class="ws-mini-row ${idx === state.cardIdx ? 'active' : ''}" onclick="WritingStudio.jumpCard(${idx})">
          ${kindBadge(c)}
          <span class="ws-mini-txt">${esc(c.en)}</span>
          <span class="ws-mini-dot ${lv === 3 ? 'ok' : (lv === 2 ? 'warn' : '')}"></span>
        </button>
      `;
    }).join('');

    const pctCard = Math.round(((state.cardIdx + 1) / Math.max(1, cards.length)) * 100);
    const curTimerDigits = document.getElementById('timer-digits')?.textContent || '00:00';
    const curTimerStatus = document.getElementById('timer-status-text')?.textContent || 'Đang học';
    const curTimerPlay = document.getElementById('timer-play-text')?.textContent || 'Tạm dừng';
    const curTimerToday = document.getElementById('timer-today-total')?.textContent || '0 phút';
    const curIdleVal = document.getElementById('study-idle-clock-val')?.textContent || '00:00';
    const isFocusActive = document.body.classList.contains('focus-mode');

    root.innerHTML = `
      ${taskBannerHtml}

      <!-- 1. TOP BAR — 100% Reading Totoro Editorial Parity (Single Row Even in Task Mode!) -->
      <div class="study-top-bar ${isTaskMode ? 'is-ws-task-bar' : ''}">
        <div class="study-bar-left">
          ${isTaskMode ? `
            <div class="ws-inline-task-badge">
              <span class="ws-pill">TASK</span>
              <strong class="ws-inline-task-name">${esc(flowLabel(mod))}</strong>
              <span class="ws-pill ${canStartTest ? 'ok' : ''}" title="Số thẻ từ vựng/paraphrase đã thuộc (không tính thẻ bản đồ Flow)">Thuộc ${mStats.done}/${mStats.total}</span>
              ${taskDlInfo.hasDeadline ? `<span class="ws-pill ${taskDlInfo.expired ? 'danger' : ''}" title="${taskDlInfo.expired ? `Đã đóng lúc ${esc(taskDlInfo.formattedAt)}` : `Đóng lúc ${esc(taskDlInfo.formattedAt)}`}">⏱ ${taskDlInfo.expired ? 'Hết hạn' : `Còn ${esc(taskDlInfo.remainingText)}`}</span>` : ''}
            </div>
          ` : `
            <div class="scope-select-wrap has-custom-scope" id="ws-scope-wrap">
              <button type="button" class="tot-scope-trigger" id="ws-scope-trigger" aria-haspopup="listbox" onclick="WritingStudio.toggleModDropdown(event)">
                <span class="tot-scope-trigger-label">${esc(flowLabel(mod))}</span>
                <svg class="tot-scope-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
              </button>
              <div class="tot-scope-menu ws-mod-dropdown-menu" role="listbox" aria-label="Chọn bài học Writing">${modMenuHtml}</div>
            </div>
          `}

          <div class="tot-idle-clock-pill" id="ws-idle-clock-pill" role="status" aria-live="off" title="Thời gian không thao tác">
            <span class="tot-idle-left">
              <span class="tot-idle-dot" aria-hidden="true"></span>
              <svg class="tot-ico-sm tot-idle-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>
              <span class="tot-idle-lbl">Không thao tác</span>
            </span>
            <span class="tot-idle-readout tabular">
              <strong id="${isTaskMode ? 'ws-idle-clock' : 'ws-idle-clock-val'}">${esc(isTaskMode ? fmtMmSs(idleElapsedSec) : curIdleVal)}</strong>
              <span class="tot-idle-limit">/ 10:00</span>
            </span>
            <span class="tot-idle-progress-track" aria-hidden="true"><span class="tot-idle-progress-fill" id="ws-idle-clock-bar"></span></span>
          </div>
        </div>

        <div class="study-top-actions">
          <button type="button" class="btn-deck-tool tot-tool-quiet" onclick="window.TotoroMindmapModal?.openFromWriting?.('${esc(mod.id)}')" title="Mở Sơ Đồ Tư Duy Mindmap">
            <svg class="tot-ico-sm" style="width:14px;height:14px;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="5" cy="12" r="2.5"/><circle cx="19" cy="6" r="2.5"/><circle cx="19" cy="18" r="2.5"/><path d="M7.4 11.1 16.6 7"/><path d="M7.4 12.9 16.6 17"/></svg>
            <span>Mindmap</span>
          </button>
          <button type="button" class="btn-deck-tool tot-tool-quiet" onclick="WritingStudio.openCardListModal()" title="Xem toàn bộ danh sách thẻ trong bài">
            <svg class="tot-ico-sm" style="width:14px;height:14px;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 6h16M4 12h16M4 18h10" stroke-linecap="round"/></svg>
            <span>Từ vựng</span>
          </button>
          <button type="button" class="btn-deck-tool tot-tool-quiet ${state.chunksOnly ? 'active' : ''}" onclick="WritingStudio.toggleChunksOnly()" title="Bỏ thẻ sơ đồ Flow, chỉ ôn nhanh các thẻ từ vựng &amp; cụm từ">
            <svg class="tot-ico-sm" style="width:14px;height:14px;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 7h16M4 12h12M4 17h8" stroke-linecap="round"/></svg>
            <span>Chỉ Chunks</span>
          </button>
          <button type="button" class="btn-deck-tool tot-tool-quiet ${state.unmasteredOnly ? 'active' : ''}" onclick="WritingStudio.toggleUnmastered()" title="Chỉ xem các thẻ chưa thuộc">
            <svg class="tot-ico-sm" style="width:14px;height:14px;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
            <span>Chưa thuộc</span>
          </button>
          ${isTaskMode ? `
            <button type="button" class="btn btn-primary ws-topbar-test-btn" ${canStartTest ? '' : 'disabled'} onclick="WritingStudio.startTaskExam('${esc(mod.id)}')" title="${canStartTest ? 'Bắt đầu bài Test 3 bước' : `Cần thuộc đủ ${mStats.total}/${mStats.total} thẻ`}">
              ${canStartTest ? 'Vào Test →' : `Còn ${Math.max(0, mStats.total - mStats.done)} thẻ`}
            </button>
            <button type="button" class="btn ws-topbar-exit-btn" onclick="WritingStudio.exitTaskStudyMode()">Thoát</button>
          ` : `
            <button type="button" class="btn-deck-tool tot-tool-quiet btn-focus-toggle ${isFocusActive ? 'active' : ''}" onclick="typeof toggleFocusMode === 'function' && toggleFocusMode()" title="Thu gọn 2 cột bên để tập trung học Flashcard">
              <svg class="tot-ico-sm" style="width:14px;height:14px;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/></svg>
              <span>Tập trung</span>
            </button>
          `}
          <div class="study-progress-wrap" title="Vị trí thẻ hiện tại (gồm thẻ bản đồ Flow + thẻ từ vựng)">
            <span class="study-progress tabular">${state.cardIdx + 1} / ${cards.length}</span>
          </div>
        </div>
      </div>

      <!-- 2. 3-COLUMN READING STUDIO STAGE -->
      <div class="study-stage-row">
        <!-- LEFT DECK: Seiko x Ghibli Focus Chronograph + Task 3-Step CTA -->
        <aside class="study-deck study-deck-left" aria-label="Đồng hồ tập trung và Task bài học">
          <div class="deck-widget widget-theme-mint ink-brackets" id="ws-widget-timer">
            <svg class="totoro-peeker" viewBox="0 0 88 50" fill="none" aria-hidden="true">
              <path class="ear-l" d="M24 22L16 5C15.4 3.6 17.2 2.6 18.2 3.8L30 16Z" fill="#595753"/>
              <path class="ear-r" d="M64 22L72 5C72.6 3.6 70.8 2.6 69.8 3.8L58 16Z" fill="#595753"/>
              <path d="M12 46C12 27 24 14 44 14C64 14 76 27 76 46Z" fill="#595753"/>
              <path d="M36 14.5C39 8.5 47 8 52 12.5C47.5 15.5 41 16 36 14.5Z" fill="#4E7A51"/>
              <path d="M44 14V10.5" stroke="#4E7A51" stroke-width="1.6" stroke-linecap="round"/>
              <circle cx="31" cy="28" r="4.6" fill="#FFFFFF"/><circle cx="31.5" cy="28" r="2.2" fill="#181A1F"/><circle cx="30.6" cy="27" r="0.8" fill="#FFFFFF"/>
              <circle cx="57" cy="28" r="4.6" fill="#FFFFFF"/><circle cx="56.5" cy="28" r="2.2" fill="#181A1F"/><circle cx="55.6" cy="27" r="0.8" fill="#FFFFFF"/>
              <ellipse cx="44" cy="29.5" rx="3" ry="1.6" fill="#181A1F"/>
              <path d="M18 32L7 30M18 36L6 37M70 32L81 30M70 36L82 37" stroke="#595753" stroke-width="1.8" stroke-linecap="round"/>
              <ellipse cx="26" cy="45" rx="7" ry="4.2" fill="#595753"/><ellipse cx="62" cy="45" rx="7" ry="4.2" fill="#595753"/>
            </svg>
            <div class="widget-header">
              <span class="tot-icon-tile" aria-hidden="true">
                <svg viewBox="2.5 1 19 21.5" fill="none">
                  <circle cx="12" cy="13.8" r="7.8" fill="#FFFFFF" stroke="var(--accent)" stroke-width="2"/>
                  <circle cx="12" cy="13.8" r="5.6" fill="var(--accent-soft)"/>
                  <path d="M12 9.8V13.8L14.8 15.4" stroke="var(--accent)" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>
                  <circle cx="12" cy="13.8" r="1.2" fill="var(--streak)"/>
                  <path d="M12 6C13.8 2.8 16.8 2.2 18.8 3.9C16.8 5.8 14.2 6.5 12 6Z" fill="#4E9460" stroke="#2F663D" stroke-width="1.1" stroke-linejoin="round"/>
                </svg>
              </span>
              <div class="widget-title-group">
                <div class="widget-title">Đồng hồ tập trung</div>
                <div class="widget-subtitle">Phiên mục tiêu 25 phút</div>
              </div>
              <button type="button" class="btn-sound-toggle tot-timer-sound-ico" onclick="typeof toggleTimerSound === 'function' && toggleTimerSound()" title="Bật/Tắt chuông">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
              </button>
            </div>
            <div class="timer-mode-pills">
              <button type="button" class="timer-mode-btn active" id="ws-timer-mode-up" onclick="typeof setTimerMode === 'function' && setTimerMode('countup')">Đếm xuôi</button>
              <button type="button" class="timer-mode-btn" id="ws-timer-mode-down" onclick="typeof setTimerMode === 'function' && setTimerMode('countdown')">Pomodoro</button>
            </div>
            <div class="timer-display-box chrono-wrap totoro-chrono-pro">
              <svg class="chrono-svg totoro-chrono-svg" viewBox="0 0 160 160" aria-hidden="true">
                <defs>
                  <linearGradient id="wsBezelMetal" x1="15%" y1="0%" x2="85%" y2="100%">
                    <stop offset="0%" stop-color="#536857"/><stop offset="48%" stop-color="#2D3D31"/><stop offset="100%" stop-color="#1E2A21"/>
                  </linearGradient>
                  <linearGradient id="wsGoldTrim" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stop-color="#E3C48A"/><stop offset="50%" stop-color="#B98D46"/><stop offset="100%" stop-color="#8C672A"/>
                  </linearGradient>
                  <linearGradient id="wsGlassGlint" x1="20%" y1="0%" x2="70%" y2="85%">
                    <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.32"/><stop offset="45%" stop-color="#FFFFFF" stop-opacity="0.04"/><stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
                  </linearGradient>
                  <radialGradient id="wsDialFaceLight" cx="50%" cy="38%" r="62%">
                    <stop offset="0%" stop-color="#FFFDF8"/><stop offset="76%" stop-color="#F6F1E5"/><stop offset="100%" stop-color="#EAE2D0"/>
                  </radialGradient>
                  <radialGradient id="wsDialFaceDark" cx="50%" cy="35%" r="65%">
                    <stop offset="0%" stop-color="#243128"/><stop offset="75%" stop-color="#18221B"/><stop offset="100%" stop-color="#101812"/>
                  </radialGradient>
                  <linearGradient id="wsChronoGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" style="stop-color:var(--streak)"/><stop offset="48%" style="stop-color:var(--accent)"/><stop offset="100%" style="stop-color:var(--accent-hover)"/>
                  </linearGradient>
                </defs>
                <rect x="74" y="1.5" width="12" height="5" rx="2" fill="url(#wsGoldTrim)" opacity="0.92"/>
                <rect x="77" y="6" width="6" height="3.5" fill="#785826" opacity="0.7"/>
                <circle cx="80" cy="82" r="73.5" fill="url(#wsBezelMetal)"/>
                <circle cx="80" cy="82" r="72.4" fill="none" stroke="url(#wsGoldTrim)" stroke-width="1.2" opacity="0.75"/>
                <circle cx="80" cy="82" r="66.5" fill="none" stroke="url(#wsGoldTrim)" stroke-width="0.9" opacity="0.55"/>
                <circle cx="80" cy="82" r="69.6" fill="none" stroke="#DCE5DA" stroke-width="2.1" stroke-dasharray="0.95 6.338" opacity="0.48"/>
                <circle cx="80" cy="82" r="69.6" fill="none" stroke="url(#wsGoldTrim)" stroke-width="3.2" stroke-dasharray="1.5 34.94" opacity="0.92"/>
                <circle class="tot-pro-dial" cx="80" cy="82" r="65.2"/>
                <g class="tot-pro-guilloche">
                  <circle cx="80" cy="82" r="44.5" fill="none" stroke="currentColor" stroke-width="0.7" stroke-dasharray="1.2 4.4" opacity="0.34"/>
                  <path d="M67 115L71 111.5L75 115M76.5 113.5L80 110.2L83.5 113.5M85 115L89 111.5L93 115" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" opacity="0.34"/>
                </g>
                <g class="tot-pro-crest" transform="translate(80, 39.5)">
                  <path d="M-5.2 -2.2L-7.2 -8.2L-2.4 -4.5C-0.9 -5 0.9 -5 2.4 -4.5L7.2 -8.2L5.2 -2.2C7.4 -0.4 8.3 2.1 8 4.8C7.6 7.5 4.8 9 0 9C-4.8 9 -7.6 7.5 -8 4.8C-8.3 2.1 -7.4 -0.4 -5.2 -2.2Z" fill="url(#wsGoldTrim)"/>
                  <circle cx="-2.6" cy="0.6" r="1.15" class="tot-pro-crest-eye"/><circle cx="2.6" cy="0.6" r="1.15" class="tot-pro-crest-eye"/>
                  <path d="M-2.8 4.8L-1.4 3.5L0 4.8L1.4 3.5L2.8 4.8" fill="none" class="tot-pro-crest-mark" stroke-width="1" stroke-linecap="round"/>
                </g>
                <rect x="122.5" y="80.8" width="7.5" height="2.4" rx="1.2" fill="url(#wsGoldTrim)" opacity="0.88"/>
                <rect x="30" y="80.8" width="7.5" height="2.4" rx="1.2" fill="url(#wsGoldTrim)" opacity="0.88"/>
                <rect x="78.8" y="124.5" width="2.4" height="7.2" rx="1.2" fill="url(#wsGoldTrim)" opacity="0.88"/>
                <g transform="rotate(-90 80 82)">
                  <circle class="chrono-track" cx="80" cy="82" r="56"/>
                  <circle class="chrono-progress" id="ws-chrono-arc" cx="80" cy="82" r="56"/>
                </g>
                <path d="M26 66A56 56 0 0 1 134 66C116 56 44 56 26 66Z" fill="url(#wsGlassGlint)"/>
              </svg>
              <div class="chrono-center">
                <div class="timer-digits chrono-digits tabular" id="ws-timer-digits">${esc(curTimerDigits)}</div>
                <div class="chrono-state">
                  <span class="live-dot"></span>
                  <span class="timer-status-text" id="ws-timer-status-text">${esc(curTimerStatus)}</span>
                </div>
              </div>
            </div>
            <div class="timer-actions">
              <button type="button" class="btn-timer-ctrl primary" onclick="typeof toggleTimer === 'function' && toggleTimer()"><span id="ws-timer-play-text">${esc(curTimerPlay)}</span></button>
              <button type="button" class="btn-timer-ctrl" onclick="typeof resetTimer === 'function' && resetTimer()">Đặt lại</button>
            </div>
            <div class="timer-footer-stat">
              <span>Hôm nay đã học</span>
              <strong class="tabular" id="ws-timer-today-total">${esc(curTimerToday)}</strong>
            </div>
          </div>

          <div class="deck-widget widget-theme-gold ink-brackets has-stamp" id="ws-widget-task">
            <div class="widget-header">
              <span class="tot-icon-tile warm" aria-hidden="true">
                <svg viewBox="2.8 3.5 23.6 22" fill="none">
                  <circle cx="12.5" cy="15.2" r="7" fill="#2A2C32"/>
                  <path d="M12.5 6.2V8.8M12.5 21.6V24.2M3.8 15.2H6.4M18.6 15.2H21.2M6.4 9.1L8.2 10.9M16.8 19.5L18.6 21.3M18.6 9.1L16.8 10.9M8.2 19.5L6.4 21.3" stroke="#2A2C32" stroke-width="1.9" stroke-linecap="round"/>
                  <circle cx="10.2" cy="14.6" r="2.2" fill="#FFFFFF"/><circle cx="10.5" cy="14.6" r="1.05" fill="#111111"/>
                  <circle cx="14.8" cy="14.6" r="2.2" fill="#FFFFFF"/><circle cx="14.5" cy="14.6" r="1.05" fill="#111111"/>
                  <path d="M21.8 4.8L22.9 7.4L25.6 7.8L23.6 9.6L24.1 12.2L21.8 10.9L19.5 12.2L20 9.6L18 7.8L20.7 7.4L21.8 4.8Z" fill="#F59E0B" stroke="#B45309" stroke-width="0.8" stroke-linejoin="round"/>
                </svg>
              </span>
              <div class="widget-title-group">
                <div class="widget-title">Task · 3 Bước</div>
                <div class="widget-subtitle">Flow VI → Grammar → Body</div>
              </div>
            </div>
            <div class="tot-speedquiz-meta">
              <div class="tot-sq-badge">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 1.5M9.5 2h5" stroke-linecap="round"/></svg>
                <span>Soi chính tả</span>
              </div>
              <div class="tot-sq-badge">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                <span>Đề thi thật</span>
              </div>
            </div>
            ${isTaskMode
              ? `<button type="button" class="btn-widget-speedquiz" ${canStartTest ? '' : 'disabled'} onclick="WritingStudio.startTaskExam('${esc(mod.id)}')"><span>${canStartTest ? 'Vào Test bài này →' : `Thuộc ${mStats.done}/${mStats.total} thẻ`}</span></button>`
              : `<button type="button" class="btn-widget-speedquiz" onclick="WritingStudio.openTask('${esc(mod.id)}')"><span>Vào Task bài này →</span></button>`}
          </div>
        </aside>

        <div class="study-col-resizer" data-resizer="left" role="separator" aria-orientation="vertical" aria-label="Kéo để chỉnh độ rộng cột trái và Flashcard" tabindex="0" title="Kéo qua lại để chỉnh độ rộng · Nhấn đúp để đặt lại"><span class="study-col-resizer-grip" aria-hidden="true"></span></div>

        <!-- CENTER COLUMN: EXACT READING 3D FLASHCARD + STACKED GHOST CARDS + CONTROLS -->
        <div class="study-center-col">
          <div class="fc-scene" id="ws-fc-scene" onclick="WritingStudio.flipCard()">
            <div class="deck-ghost-2" aria-hidden="true"></div>
            <div class="deck-ghost-1" aria-hidden="true"></div>
            <div class="fc-motion-wrap" id="ws-fc-motion-wrap">
              <div class="card-progress-bar">
                <div class="card-progress-fill" style="width:${pctCard}%;"></div>
              </div>
              <div class="fc-card ${state.flipped ? 'flipped' : ''}" id="ws-fc-card">
                <!-- FRONT FACE -->
                <div class="fc-face fc-face-front">
                  <div class="fc-meta-top">
                    <span class="fc-pos">${esc(card.pos)}</span>
                    <span class="fc-status-tag ${statusCls}">${esc(statusTxt)}</span>
                  </div>

                  <div class="fc-center-front">
                    <div class="fc-word ${wordSizeCls}">${esc(card.en)}</div>
                    <svg class="calm-hand-underline" viewBox="0 0 160 14" fill="none" aria-hidden="true">
                      <path d="M6 9.5C38 4.2 108 3.2 154 8.2" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
                      <path d="M24 12.2C58 9.2 106 8.8 138 10.6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" opacity="0.55"/>
                    </svg>
                    <div class="fc-pronounce-row" onclick="event.stopPropagation()">
                      ${metaTag ? `<span class="fc-ipa-badge">${esc(metaTag)}</span>` : ''}
                      ${showAudio ? `
                        <button type="button" class="btn-voice-speak" onclick="WritingStudio.speakCurrent('en-GB', event)" title="Nghe Anh - Anh (UK)"><span>UK</span></button>
                        <button type="button" class="btn-voice-speak" onclick="WritingStudio.speakCurrent('en-US', event)" title="Nghe Anh - Mỹ (US)"><span>US</span></button>
                      ` : ''}
                    </div>
                  </div>

                  <!-- Exact 3 Full-Color Reading Ghibli Stickers -->
                  <svg class="totoro-fc-charm totoro-fc-soot" viewBox="0 0 44 44" fill="none" aria-hidden="true">
                    <circle cx="19" cy="24" r="9" fill="#2A2C32"/>
                    <path d="M19 12V15.5M19 32.5V36M7 24H10.5M27.5 24H31M10.5 15.5L13 18M25 30L27.5 32.5M27.5 15.5L25 18M13 30L10.5 32.5" stroke="#2A2C32" stroke-width="2" stroke-linecap="round"/>
                    <circle cx="15.8" cy="23.2" r="2.7" fill="#FFFFFF"/><circle cx="16.2" cy="23.2" r="1.25" fill="#111111"/>
                    <circle cx="22.2" cy="23.2" r="2.7" fill="#FFFFFF"/><circle cx="21.8" cy="23.2" r="1.25" fill="#111111"/>
                    <path d="M33.5 9.5L35 12.6L38.3 13.1L35.9 15.4L36.5 18.7L33.5 17.1L30.5 18.7L31.1 15.4L28.7 13.1L32 12.6L33.5 9.5Z" fill="#F5B041" stroke="#B4690E" stroke-width="0.9" stroke-linejoin="round"/>
                  </svg>
                  <svg class="totoro-fc-charm totoro-fc-corner-left" viewBox="0 0 72 60" fill="none" aria-hidden="true">
                    <path d="M7 51C10 39 18 32 30 28C27 39 19 47 7 51Z" fill="#63A870" stroke="#366E44" stroke-width="1.5" stroke-linejoin="round"/>
                    <path d="M7 51L22 36" stroke="#366E44" stroke-width="1.3" stroke-linecap="round"/>
                    <path d="M31 28L27.5 16.5C27.2 15.2 28.7 14.5 29.6 15.5L36.5 23.5C39.2 22.8 42.3 22.8 45 23.5L51.9 15.5C52.8 14.5 54.3 15.2 54 16.5L50.5 28C55 31.5 57.5 37.2 57 44C56.4 51.5 49.8 55 40.8 55C31.8 55 25.2 51.5 24.6 44C24.1 37.2 26.6 31.5 31 28Z" fill="#FFFFFF" stroke="#5B5852" stroke-width="1.65" stroke-linejoin="round"/>
                    <circle cx="35.2" cy="34.5" r="2.1" fill="#1E2126"/><circle cx="34.6" cy="33.9" r="0.65" fill="#FFFFFF"/>
                    <circle cx="46.4" cy="34.5" r="2.1" fill="#1E2126"/><circle cx="45.8" cy="33.9" r="0.65" fill="#FFFFFF"/>
                    <ellipse cx="31.5" cy="37.6" rx="2.3" ry="1.15" fill="#F29B9B" opacity="0.6"/>
                    <ellipse cx="50.1" cy="37.6" rx="2.3" ry="1.15" fill="#F29B9B" opacity="0.6"/>
                    <ellipse cx="40.8" cy="36.6" rx="1.6" ry="0.95" fill="#5B5852"/>
                    <g transform="translate(51, 35) rotate(14)">
                      <path d="M6 2.5V0.5" stroke="#5B3B1E" stroke-width="1.4" stroke-linecap="round"/>
                      <path d="M1.5 6.8C1.5 4.2 3.5 2.7 6 2.7C8.5 2.7 10.5 4.2 10.5 6.8C8 7.4 4 7.4 1.5 6.8Z" fill="#8D653E" stroke="#57391C" stroke-width="1.1"/>
                      <path d="M2.6 7C2.5 10.5 4 13.2 6 14.5C8 13.2 9.5 10.5 9.4 7Z" fill="#C97C3A" stroke="#633210" stroke-width="1.1"/>
                    </g>
                  </svg>
                  <svg class="totoro-ink-stamp totoro-fc-sticker" viewBox="0 0 72 72" fill="none" aria-hidden="true">
                    <path d="M36 9V14" stroke="#366E44" stroke-width="2" stroke-linecap="round"/>
                    <path d="M11 26C16 14 25 11 36 11C47 11 56 14 61 26C54.5 23.4 48.5 23.4 43.2 25.4C38.5 23.2 33.5 23.2 28.8 25.4C23.5 23.4 17.5 23.4 11 26Z" fill="#5CA06B" stroke="#2F663D" stroke-width="1.7" stroke-linejoin="round"/>
                    <path d="M36 24V44" stroke="#5B4430" stroke-width="1.9" stroke-linecap="round"/>
                    <path d="M24 33L20.5 22.5C20.2 21.3 21.7 20.6 22.6 21.5L29.8 28.2C33.6 27.1 38.4 27.1 42.2 28.2L49.4 21.5C50.3 20.6 51.8 21.3 51.5 22.5L48 33C54.2 37.5 57.5 45.2 56.8 54.5C56 62.2 48.5 66 36 66C23.5 66 16 62.2 15.2 54.5C14.5 45.2 17.8 37.5 24 33Z" fill="#6F6B64" stroke="#484540" stroke-width="1.7" stroke-linejoin="round"/>
                    <ellipse cx="36" cy="54.5" rx="15" ry="10.2" fill="#FBF6E8"/>
                    <path d="M26 51.5L28.8 48.8L31.6 51.5M33.2 50.2L36 47.5L38.8 50.2M40.4 51.5L43.2 48.8L46 51.5" stroke="#6F6B64" stroke-width="1.7" stroke-linecap="round"/>
                    <circle cx="28" cy="36.8" r="3.4" fill="#FFFFFF"/><circle cx="28.4" cy="36.8" r="1.6" fill="#181A1F"/><circle cx="27.7" cy="36" r="0.6" fill="#FFFFFF"/>
                    <circle cx="44" cy="36.8" r="3.4" fill="#FFFFFF"/><circle cx="43.6" cy="36.8" r="1.6" fill="#181A1F"/><circle cx="42.9" cy="36" r="0.6" fill="#FFFFFF"/>
                    <ellipse cx="36" cy="38.2" rx="2.5" ry="1.3" fill="#23221F"/>
                    <path d="M18 39.5L10.5 38M17.5 43L10 43.5M54 39.5L61.5 38M54.5 43L62 43.5" stroke="#484540" stroke-width="1.4" stroke-linecap="round"/>
                  </svg>

                  <div class="fc-flip-prompt">
                    <svg class="totoro-inline-emoji" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path d="M7 9.5L5.2 3.5L10 7.5C11.3 7 12.7 7 14 7.5L18.8 3.5L17 9.5C19.5 11.4 20.6 14 20.4 17C20.2 20.3 17 22 12 22C7 22 3.8 20.3 3.6 17C3.4 14 4.5 11.4 7 9.5Z" fill="#6F6B64" stroke="#484540" stroke-width="1.2"/>
                      <ellipse cx="12" cy="17.5" rx="5.5" ry="3.6" fill="#FBF6E8"/>
                      <circle cx="9.2" cy="12" r="1.7" fill="#FFFFFF"/><circle cx="9.4" cy="12" r="0.85" fill="#181A1F"/>
                      <circle cx="14.8" cy="12" r="1.7" fill="#FFFFFF"/><circle cx="14.6" cy="12" r="0.85" fill="#181A1F"/>
                      <ellipse cx="12" cy="13.2" rx="1.2" ry="0.65" fill="#23221F"/>
                    </svg>
                    <span>Chạm thẻ để lật · Vuốt ⇄ đổi thẻ</span>
                  </div>
                </div>

                <!-- BACK FACE -->
                <div class="fc-face fc-face-back">
                  <div class="fc-back-scrollable" style="display:flex;flex-direction:column;">
                    <div class="fc-back-header-bar">
                      <div class="fc-back-top-row">
                        <span class="fc-pos">${esc(card.pos)}</span>
                        <div class="fc-back-header-right">
                          ${isAnyFlow ? `<button type="button" class="btn-reading-tip ${state.flowMaskOn ? 'is-active' : ''}" onclick="WritingStudio.toggleFlowMask(event)">${state.flowMaskOn ? 'Hiện toàn bộ' : 'Ẩn mắt xích để nhẩm'}</button>` : ''}
                          ${!card.untested ? `<span class="fc-status-tag ${statusCls}">${esc(statusTxt)}</span>` : `<span class="fc-status-tag">${card.kind === 'branch_flow' ? 'Mạch nhánh' : 'Bản đồ tổng quan'}</span>`}
                        </div>
                      </div>
                      <div class="fc-back-meta-row">
                        <div class="fc-word">${esc(card.en)}</div>
                        ${showAudio ? `
                          <div class="fc-pronounce-row" onclick="event.stopPropagation()">
                            <button type="button" class="btn-voice-speak" onclick="WritingStudio.speakCurrent('en-GB', event)" title="Nghe Anh - Anh (UK)"><span>UK</span></button>
                            <button type="button" class="btn-voice-speak" onclick="WritingStudio.speakCurrent('en-US', event)" title="Nghe Anh - Mỹ (US)"><span>US</span></button>
                          </div>
                        ` : ''}
                      </div>
                    </div>

                    <div class="fc-back-body-stack">${backBodyHtml}</div>
                  </div>

                  <svg class="ghibli-stamp totoro-fc-back-sticker" viewBox="0 0 64 64" fill="none" aria-hidden="true">
                    <path d="M21 24L17 10.5C16.7 9.4 18.2 8.7 19.1 9.6L27 17.5C30.2 16.5 33.8 16.5 37 17.5L44.9 9.6C45.8 8.7 47.3 9.4 47 10.5L43 24C48.5 28 51.5 34.8 51 43C50.4 51.8 43.2 56.5 32 56.5C20.8 56.5 13.6 51.8 13 43C12.5 34.8 15.5 28 21 24Z" fill="#6B92B8" stroke="#3F5C78" stroke-width="1.6" stroke-linejoin="round"/>
                    <ellipse cx="32" cy="44.5" rx="13" ry="9" fill="#FBF6E8"/>
                    <path d="M25 43L27.5 40.5L30 43M34 43L36.5 40.5L39 43" stroke="#5D82A6" stroke-width="1.6" stroke-linecap="round"/>
                    <circle cx="25" cy="29.2" r="3.1" fill="#FFFFFF"/><circle cx="25.4" cy="29.2" r="1.45" fill="#181A1F"/>
                    <circle cx="39" cy="29.2" r="3.1" fill="#FFFFFF"/><circle cx="38.6" cy="29.2" r="1.45" fill="#181A1F"/>
                    <ellipse cx="32" cy="31" rx="2" ry="1.1" fill="#2A323D"/>
                  </svg>
                  <div class="hanko-seal ${stLevel === 3 ? 'stamped' : ''}" aria-hidden="true">
                    <svg width="24" height="24" viewBox="0 0 64 64" fill="none">
                      <path d="M18 22L14 9L24 17C29 15.5 35 15.5 40 17L50 9L46 22C51 26 54 33 54 41C54 51 45 57 32 57C19 57 10 51 10 41C10 33 13 26 18 22Z" stroke="currentColor" stroke-width="3.6" stroke-linejoin="round"/>
                      <circle cx="24" cy="29" r="3" fill="currentColor"/><circle cx="40" cy="29" r="3" fill="currentColor"/>
                      <path d="M23 42L27 38.5L31 42M33 42L37 38.5L41 42" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
                    </svg>
                    <span class="hanko-seal-txt">Đã thuộc</span>
                  </div>

                  ${isAnyFlow ? `
                    <div class="ws-flow-guide-cta" onclick="event.stopPropagation()">
                      <button type="button" class="btn btn-primary ws-flow-guide-btn" onclick="WritingStudio.stepCard(1)">
                        <span>${card.kind === 'branch_flow' ? 'Đã nắm nhánh này · Học từ vựng của nhánh →' : ((mod.vocab || []).some((v) => v.branchIdx === -1) ? 'Đã nắm tổng quan · Học cụm mở đoạn →' : (mod.smartFlow?.mode === 'branches' ? 'Đã nắm tổng quan · Vào Nhánh 1 →' : 'Đã nắm mạch Flow · Học từ vựng của bài →'))}</span>
                      </button>
                    </div>
                  ` : `
                    <div class="assessment-row" onclick="event.stopPropagation()">
                      <button type="button" class="btn-assess btn-assess-unremembered" onclick="WritingStudio.assessCard(1)" aria-label="Đánh giá 1: Chưa nhớ">
                        <svg class="assess-totoro-ico" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                          <circle cx="12" cy="12" r="6.8" fill="#2A2C32"/>
                          <path d="M12 3.2V5.5M12 18.5V20.8M3.2 12H5.5M18.5 12H20.8M5.8 5.8L7.4 7.4M16.6 16.6L18.2 18.2M18.2 5.8L16.6 7.4M7.4 16.6L5.8 18.2" stroke="#2A2C32" stroke-width="1.6" stroke-linecap="round"/>
                          <circle cx="9.6" cy="11.5" r="2.1" fill="#FFFFFF"/><circle cx="9.8" cy="11.5" r="0.95" fill="#111111"/>
                          <circle cx="14.4" cy="11.5" r="2.1" fill="#FFFFFF"/><circle cx="14.2" cy="11.5" r="0.95" fill="#111111"/>
                        </svg>
                        <span>Chưa nhớ <small class="anki-ivl-tag">Ôn ngay</small></span>
                        <span class="kbd-badge">1</span>
                      </button>
                      <button type="button" class="btn-assess btn-assess-slow" onclick="WritingStudio.assessCard(2)" aria-label="Đánh giá 2: Nhớ chậm">
                        <svg class="assess-totoro-ico" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                          <path d="M7.5 10L6 4.8L10 8.2C11.3 7.7 12.7 7.7 14 8.2L18 4.8L16.5 10C18.8 11.7 19.8 14.3 19.6 17.2C19.3 20.2 16.5 21.8 12 21.8C7.5 21.8 4.7 20.2 4.4 17.2C4.2 14.3 5.2 11.7 7.5 10Z" fill="#FFFFFF" stroke="#5B5852" stroke-width="1.4" stroke-linejoin="round"/>
                          <circle cx="9.6" cy="13.2" r="1.25" fill="#1E2126"/><circle cx="14.4" cy="13.2" r="1.25" fill="#1E2126"/>
                          <ellipse cx="7.8" cy="15.2" rx="1.3" ry="0.7" fill="#F29B9B" opacity="0.7"/>
                          <ellipse cx="16.2" cy="15.2" rx="1.3" ry="0.7" fill="#F29B9B" opacity="0.7"/>
                        </svg>
                        <span>Nhớ chậm <small class="anki-ivl-tag">1 ngày</small></span>
                        <span class="kbd-badge">2</span>
                      </button>
                      <button type="button" class="btn-assess btn-assess-mastered" id="ws-btn-master" ${cdSec > 0 ? 'disabled' : ''} onclick="WritingStudio.assessCard(3)" aria-label="Đánh giá 3: Đã thuộc">
                        <svg class="assess-totoro-ico" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                          <path d="M7.2 10L5.6 4.2L10.1 8C11.3 7.6 12.7 7.6 13.9 8L18.4 4.2L16.8 10C19.2 11.7 20.2 14.2 20 17.2C19.7 20.3 16.8 22 12 22C7.2 22 4.3 20.3 4 17.2C3.8 14.2 4.8 11.7 7.2 10Z" fill="#6D6962" stroke="#484540" stroke-width="1.15" stroke-linejoin="round"/>
                          <path d="M12 7.5C13.4 4.5 16 4.1 17.6 5.6C15.9 7.2 13.7 7.8 12 7.5Z" fill="#52A063" stroke="#2D6A3B" stroke-width="0.9"/>
                          <ellipse cx="12" cy="17.8" rx="5.2" ry="3.2" fill="#FBF6E8"/>
                          <circle cx="9.3" cy="12.6" r="1.5" fill="#FFFFFF"/><circle cx="9.4" cy="12.6" r="0.75" fill="#181A1F"/>
                          <circle cx="14.7" cy="12.6" r="1.5" fill="#FFFFFF"/><circle cx="14.6" cy="12.6" r="0.75" fill="#181A1F"/>
                        </svg>
                        <span id="ws-btn-master-lbl">${cdSec > 0 ? `Chờ ${cdSec}s` : 'Đã thuộc <small class="anki-ivl-tag">4 ngày</small>'}</span>
                        <span class="kbd-badge">3</span>
                      </button>
                    </div>
                  `}
                </div>
              </div>
            </div>
          </div>

          <div class="study-controls">
            <div class="nav-buttons-group">
              <button type="button" class="btn" ${state.cardIdx === 0 ? 'disabled' : ''} onclick="WritingStudio.stepCard(-1)">← Trước</button>
              <button type="button" class="btn btn-primary btn-flip-action" id="ws-btn-flip" onclick="WritingStudio.flipCard()">${state.flipped ? 'Mặt trước' : (isAnyFlow ? 'Xem mạch Flow' : 'Xem nghĩa')}</button>
              <button type="button" class="btn" ${state.cardIdx >= cards.length - 1 ? 'disabled' : ''} onclick="WritingStudio.stepCard(1)">Tiếp →</button>
            </div>
          </div>

          <div class="keyboard-hint">Phím tắt: <strong>Space</strong> Lật thẻ · <strong>← / →</strong> Chuyển thẻ · <strong>1 / 2 / 3</strong> Chấm điểm · <strong>R</strong> Nghe lại</div>
        </div>

        <div class="study-col-resizer" data-resizer="right" role="separator" aria-orientation="vertical" aria-label="Kéo để chỉnh độ rộng Flashcard và cột phải" tabindex="0" title="Kéo qua lại để chỉnh độ rộng · Nhấn đúp để đặt lại"><span class="study-col-resizer-grip" aria-hidden="true"></span></div>

        <!-- RIGHT DECK: Donut Progress Widget + Unified Card Playlist -->
        <aside class="study-deck study-deck-right" aria-label="Tiến độ và danh sách thẻ">
          <div class="deck-widget widget-theme-teal ink-brackets has-stamp" id="ws-widget-progress">
            <svg class="totoro-widget-charm" style="top:10px;right:12px;width:34px;height:34px;" viewBox="0 0 44 44" fill="none" aria-hidden="true">
              <path d="M13 18L10.5 9.5C10.3 8.5 11.5 8 12.2 8.7L17.5 14.2C19.8 13.5 22.2 13.5 24.5 14.2L29.8 8.7C30.5 8 31.7 8.5 31.5 9.5L29 18C32.5 20.8 34.4 25.2 34 30.8C33.5 36.8 28.5 39.8 21 39.8C13.5 39.8 8.5 36.8 8 30.8C7.6 25.2 9.5 20.8 13 18Z" fill="#FFFFFF" stroke="#5B5852" stroke-width="1.5" stroke-linejoin="round"/>
              <path d="M21 13.5C23 9.2 27.2 8.6 29.6 11.2C27.2 13.4 23.8 14.2 21 13.5Z" fill="#52A063" stroke="#2D6A3B" stroke-width="1"/>
              <circle cx="16.8" cy="23.5" r="1.8" fill="#1E2126"/><circle cx="25.2" cy="23.5" r="1.8" fill="#1E2126"/>
              <ellipse cx="14" cy="26.2" rx="1.8" ry="0.9" fill="#F29B9B" opacity="0.65"/>
              <ellipse cx="28" cy="26.2" rx="1.8" ry="0.9" fill="#F29B9B" opacity="0.65"/>
            </svg>
            <div class="widget-header">
              <span class="tot-icon-tile" aria-hidden="true">
                <svg viewBox="3 5.5 26 23.5" fill="none">
                  <path d="M10.2 14L8.8 7.2L13.2 10.8C15 10.2 17 10.2 18.8 10.8L23.2 7.2L21.8 14C23.4 15.4 24 17.4 24 19H8C8 17.4 8.6 15.4 10.2 14Z" fill="#595651"/>
                  <path d="M14.2 10.2C15.8 7.5 19.2 7.4 20.6 9.5C18.5 11 15.8 11.2 14.2 10.2Z" fill="#4E9460"/>
                  <circle cx="13" cy="14.3" r="1.9" fill="#FFFFFF"/><circle cx="13.2" cy="14.3" r="0.95" fill="#181A1F"/>
                  <circle cx="19" cy="14.3" r="1.9" fill="#FFFFFF"/><circle cx="18.8" cy="14.3" r="0.95" fill="#181A1F"/>
                  <path d="M4.2 18.8C4.2 17.7 5.2 17 6.3 17.2L16 18.8L25.7 17.2C26.8 17 27.8 17.7 27.8 18.8V26.4C27.8 27.2 27 27.8 26.2 27.6L16 26L5.8 27.6C5 27.8 4.2 27.2 4.2 26.4V18.8Z" fill="#FBF8F0" stroke="#3F6E4A" stroke-width="1.6" stroke-linejoin="round"/>
                  <path d="M16 18.8V26" stroke="#3F6E4A" stroke-width="1.5"/>
                </svg>
              </span>
              <div class="widget-title-group">
                <div class="widget-title">Tiến Độ Thuộc Thẻ</div>
                <div class="widget-subtitle">${esc(flowLabel(mod))}</div>
              </div>
            </div>

            <div class="tot-vocab-donut-row">
              <div class="tot-donut-wrap">
                <svg class="tot-donut-svg" viewBox="0 0 80 80" aria-hidden="true">
                  <defs>
                    <linearGradient id="wsDonutOkGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" style="stop-color:var(--accent-2)"/><stop offset="100%" style="stop-color:var(--accent)"/>
                    </linearGradient>
                  </defs>
                  <circle cx="40" cy="40" r="37.5" fill="none" stroke="var(--border-strong)" stroke-width="1.2" stroke-dasharray="1.5 4.2" opacity=".75"/>
                  <circle cx="40" cy="40" r="31" fill="none" stroke="var(--bg-subtle)" stroke-width="9.5"/>
                  <circle cx="40" cy="40" r="31" fill="none" stroke="var(--streak)" stroke-width="9.5" stroke-dasharray="${donutCirc}" stroke-dashoffset="${warmDashOff}"/>
                  <circle cx="40" cy="40" r="31" fill="none" stroke="url(#wsDonutOkGrad)" stroke-width="9.5" stroke-linecap="round" stroke-dasharray="${donutCirc}" stroke-dashoffset="${okDashOff}"/>
                </svg>
                <div class="tot-donut-center">
                  <span class="tot-donut-pct tabular">${okPct}%</span>
                  <span class="tot-donut-lbl">Thuộc</span>
                </div>
              </div>

              <div class="vocab-stats-list">
                <div class="vocab-stat-row is-ok">
                  <div class="vocab-stat-label">
                    <span class="tot-stat-ico ok"><svg viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="8" fill="var(--ok-soft)" stroke="var(--ok)" stroke-width="1.6"/><path d="M6.5 10.3l2.3 2.3 4.8-4.9" stroke="var(--ok)" stroke-width="1.9" stroke-linecap="round"/></svg></span>
                    <span>Đã thuộc</span>
                  </div>
                  <div class="vocab-stat-value tabular"><strong>${mStats.done}</strong></div>
                </div>
                <div class="vocab-stat-row is-warm">
                  <div class="vocab-stat-label">
                    <span class="tot-stat-ico warm"><svg viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="8" fill="var(--streak-soft)" stroke="var(--streak)" stroke-width="1.6"/><path d="M10 6v4.3l2.7 1.6" stroke="var(--streak)" stroke-width="1.8" stroke-linecap="round"/></svg></span>
                    <span>Nhớ chậm</span>
                  </div>
                  <div class="vocab-stat-value tabular"><strong>${slowCnt}</strong></div>
                </div>
                <button type="button" class="vocab-stat-row is-muted is-filter-row ${state.unmasteredOnly ? 'active' : ''}" onclick="WritingStudio.toggleUnmastered()">
                  <div class="vocab-stat-label">
                    <span class="tot-stat-ico muted"><svg viewBox="0 0 20 20" fill="none"><rect x="3.5" y="3.5" width="13" height="13" rx="4" fill="var(--surface-muted)" stroke="var(--ink-3)" stroke-width="1.5"/><path d="M7.5 10h5" stroke="var(--ink-3)" stroke-width="1.7" stroke-linecap="round"/></svg></span>
                    <span>Chưa thuộc</span>
                  </div>
                  <div class="vocab-stat-value tabular"><strong>${unlearnedCnt}</strong></div>
                </button>
              </div>
            </div>

            <div class="vocab-stat-row due-review-row">
              <div class="vocab-stat-label">
                <span class="tot-stat-ico due"><svg viewBox="0 0 20 20" fill="none"><path d="M10 3.2a4.8 4.8 0 0 1 4.8 4.8v2.7l1.3 2a.7.7 0 0 1-.6 1.1H4.5a.7.7 0 0 1-.6-1.1l1.3-2V8A4.8 4.8 0 0 1 10 3.2z" fill="var(--streak-soft)" stroke="var(--streak)" stroke-width="1.5"/><path d="M8.2 15.2a2 2 0 0 0 3.6 0" stroke="var(--streak)" stroke-width="1.5" stroke-linecap="round"/></svg></span>
                <span>Thẻ cần ôn</span>
              </div>
              <div class="vocab-stat-value tabular"><strong>${dueCnt}</strong></div>
            </div>

            <div class="bamboo-progress-bar">
              <div class="bamboo-seg-mastered" style="width:${okPct}%;"></div>
              <div class="bamboo-seg-slow" style="width:${slowPct}%;"></div>
              <div class="bamboo-seg-unlearned" style="width:${unlPct}%;"></div>
            </div>
          </div>

          <div class="deck-widget widget-theme-coral ink-brackets has-stamp" id="ws-widget-playlist">
            <svg class="totoro-widget-charm" style="top:10px;right:12px;width:30px;height:30px;" viewBox="0 0 36 36" fill="none" aria-hidden="true">
              <path d="M18 8V4.5" stroke="#5B3B1E" stroke-width="2" stroke-linecap="round"/>
              <path d="M18 8.5C21 4.2 26 3.5 29 6.5C26 9.2 21.8 10 18 8.5Z" fill="#52A063" stroke="#2D6A3B" stroke-width="1.2"/>
              <path d="M9.5 16.5C9.5 11.4 13.2 8.5 18 8.5C22.8 8.5 26.5 11.4 26.5 16.5C21.5 17.6 14.5 17.6 9.5 16.5Z" fill="#8D653E" stroke="#57391C" stroke-width="1.4"/>
              <path d="M11.6 16.8C11.4 23.4 14 28.4 18 31C22 28.4 24.6 23.4 24.4 16.8C20.2 17.7 15.8 17.7 11.6 16.8Z" fill="#C97C3A" stroke="#633210" stroke-width="1.4"/>
            </svg>
            <div class="widget-header">
              <span class="tot-icon-tile warm" aria-hidden="true">
                <svg viewBox="2 2 24 24" fill="none">
                  <path d="M8.5 11.2L7 5.6L11.2 9C12.5 8.5 14 8.5 15.3 9L19.5 5.6L18 11.2C20.2 12.8 21.2 15.2 21 18.2C20.7 21.5 17.8 23.2 13.2 23.2C8.6 23.2 5.7 21.5 5.4 18.2C5.2 15.2 6.2 12.8 8.5 11.2Z" fill="#6F6B64" stroke="#484540" stroke-width="1.1"/>
                  <ellipse cx="13.2" cy="18.8" rx="5.2" ry="3.4" fill="#FBF6E8"/>
                  <circle cx="10.6" cy="13.5" r="1.5" fill="#FFFFFF"/><circle cx="10.8" cy="13.5" r="0.75" fill="#181A1F"/>
                  <circle cx="15.8" cy="13.5" r="1.5" fill="#FFFFFF"/><circle cx="15.6" cy="13.5" r="0.75" fill="#181A1F"/>
                </svg>
              </span>
              <div class="widget-title-group">
                <div class="widget-title">Danh Sách Thẻ</div>
                <div class="widget-subtitle">Flow → Vocab → Paraphrase</div>
              </div>
            </div>
            <div class="ws-deck-scroll">${miniListHtml}</div>
          </div>
        </aside>
      </div>
    `;

    syncLiveWidgets();
    ensureCooldownTicker();
    if (isTaskMode) ensureTaskIdleTicker();
    window.TotoroStudySplitters?.wireStage(root.querySelector('.study-stage-row'));
    window.TotoroStudySwipe?.wireScene(document.getElementById('ws-fc-scene'), {
      motionWrap: document.getElementById('ws-fc-motion-wrap'),
      onPrev: () => stepCard(-1),
      onNext: () => stepCard(1)
    });
  }

  function ensureCooldownTicker() {
    if (state.cooldownTicker) return;
    state.cooldownTicker = setInterval(() => {
      if (document.documentElement.getAttribute('data-skill') !== 'writing') return;
      syncLiveWidgets();
      const btn = document.getElementById('ws-btn-master');
      const lbl = document.getElementById('ws-btn-master-lbl');
      if (!btn || !lbl) return;
      const mod = getActiveMod();
      const cards = getVisibleCards(mod);
      const card = cards[state.cardIdx];
      if (!card) return;
      const sec = getCardCooldownSec(card.id);
      if (sec > 0) {
        btn.disabled = true;
        lbl.textContent = `Chờ ${sec}s`;
      } else if (btn.disabled) {
        btn.disabled = false;
        lbl.innerHTML = 'Đã thuộc <small class="anki-ivl-tag">4 ngày</small>';
      }
    }, 500);
  }

  function ensureTaskIdleTicker() {
    if (state.idleTicker) return;
    state.idleTicker = setInterval(() => {
      if (!state.activeTaskModId || isTeacherBypass()) return;
      const elapsed = Date.now() - state.lastActivityAt;
      const el = document.getElementById('ws-idle-clock');
      if (el) el.textContent = fmtMmSs(elapsed / 1000);
      if (elapsed >= IDLE_LIMIT_MS) {
        if (examState && !examState.t3Finalized) saveWsTaskExamDraft();
        setLockout(TASK_LOCK_KEY_BASE, 'Không thao tác quá 10 phút trong Task');
        exitTaskStudyMode();
        closeTaskExamModal(true);
        showAntiCheatModal('KHÓA 30 PHÚT · TREO MÁY', 'Hệ thống phát hiện không thao tác quá 10 phút trong Task. Task tạm khóa 30 phút — toàn bộ tiến trình và nội dung bài làm của bạn vẫn được giữ nguyên để vào làm tiếp sau khi hết khóa hoặc được giáo viên mở khóa.', true);
      }
    }, 1000);
  }

  function autoSpeakFrontCard(card) {
    if (!card || state.flipped) return;
    if (card.kind === 'vocab' || card.kind === 'paraphrase') {
      speakText(card.en, 'en-US');
    }
  }

  function selectModule(modId) {
    state.selectedModId = modId;
    state.cardIdx = 0;
    state.flipped = false;
    renderFlashcardWorkspace();
    const mod = getActiveMod();
    autoSpeakFrontCard(getVisibleCards(mod)[state.cardIdx]);
  }
  function toggleChunksOnly() {
    state.chunksOnly = !state.chunksOnly;
    state.cardIdx = 0;
    state.flipped = false;
    renderFlashcardWorkspace();
    const mod = getActiveMod();
    autoSpeakFrontCard(getVisibleCards(mod)[state.cardIdx]);
  }
  function toggleUnmastered() {
    state.unmasteredOnly = !state.unmasteredOnly;
    state.cardIdx = 0;
    state.flipped = false;
    renderFlashcardWorkspace();
    const mod = getActiveMod();
    autoSpeakFrontCard(getVisibleCards(mod)[state.cardIdx]);
  }
  let wsFlipSettleTimer = null;
  let wsStepOutTimer = null;
  let wsStepInTimer = null;

  function flipCard() {
    if (window.TotoroStudySwipe?.isClickSuppressed?.()) return;
    const mod = getActiveMod();
    const card = getVisibleCards(mod)[state.cardIdx];
    const isAnyFlow = card?.kind === 'flow' || card?.kind === 'branch_flow';
    state.flipped = !state.flipped;
    if (state.flipped) {
      const backScrollEl = document.querySelector('#ws-fc-card .fc-back-scrollable');
      if (backScrollEl) backScrollEl.scrollTop = 0;
    }
    const sceneEl = document.getElementById('ws-fc-scene');
    const cardEl = document.getElementById('ws-fc-card');
    if (sceneEl && cardEl) {
      if (wsFlipSettleTimer) clearTimeout(wsFlipSettleTimer);
      sceneEl.classList.add('is-3d-flipping');
      void cardEl.offsetWidth;
      cardEl.classList.toggle('flipped', state.flipped);
      wsFlipSettleTimer = setTimeout(() => {
        sceneEl.classList.remove('is-3d-flipping');
        wsFlipSettleTimer = null;
      }, 620);
    } else if (cardEl) {
      cardEl.classList.toggle('flipped', state.flipped);
    }
    const btn = document.getElementById('ws-btn-flip');
    if (btn) btn.textContent = state.flipped ? 'Mặt trước' : (isAnyFlow ? 'Xem mạch Flow' : 'Xem nghĩa');
    if (card && (card.kind === 'vocab' || card.kind === 'paraphrase')) {
      if (state.flipped) {
        const txt = card.kind === 'paraphrase' ? (card.items?.[0]?.en || card.en) : card.en;
        speakText(txt, 'en-GB');
      } else {
        speakText(card.en, 'en-US');
      }
    }
  }
  function stepCard(delta) {
    const mod = getActiveMod();
    const cards = getVisibleCards(mod);
    const nxt = state.cardIdx + delta;
    if (nxt < 0 || nxt >= cards.length) return;

    if (wsFlipSettleTimer) { clearTimeout(wsFlipSettleTimer); wsFlipSettleTimer = null; }
    if (wsStepOutTimer) { clearTimeout(wsStepOutTimer); wsStepOutTimer = null; }
    if (wsStepInTimer) { clearTimeout(wsStepInTimer); wsStepInTimer = null; }

    const mode = document.documentElement.dataset.motion || 'pro';
    const scene = document.getElementById('ws-fc-scene');
    const motionWrap = document.getElementById('ws-fc-motion-wrap');

    if (mode === 'original' || !window.IELTSMotion?.enabled || !scene || !motionWrap) {
      state.cardIdx = nxt;
      state.flipped = false;
      renderFlashcardWorkspace();
      autoSpeakFrontCard(cards[nxt]);
      const newScene = document.getElementById('ws-fc-scene');
      if (mode === 'original' && window.IELTSMotion?.enabled && newScene && typeof newScene.animate === 'function') {
        newScene.animate([
          { opacity: 0, transform: `translate3d(${delta * 38}px, 0, 0) scale(.975)` },
          { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' }
        ], { duration: 420, easing: 'cubic-bezier(.18, 1.3, .32, 1)' });
      }
      return;
    }

    const outCls = delta > 0 ? 'out-next' : 'out-prev';
    const inCls = delta > 0 ? 'in-next' : 'in-prev';
    const isCalmPro = (document.documentElement.dataset.mode || 'calm') === 'calm' && mode === 'pro';
    const outMs = isCalmPro ? 285 : (mode === 'morph' ? 125 : 150);
    const inMs = isCalmPro ? 270 : (mode === 'morph' ? 185 : 210);

    motionWrap.classList.remove('out-next', 'in-next', 'out-prev', 'in-prev');
    void motionWrap.offsetWidth;
    scene.classList.add('shifting');
    motionWrap.classList.add(outCls);
    autoSpeakFrontCard(cards[nxt]);

    wsStepOutTimer = setTimeout(() => {
      wsStepOutTimer = null;
      state.cardIdx = nxt;
      state.flipped = false;
      renderFlashcardWorkspace();
      const newScene = document.getElementById('ws-fc-scene');
      const newWrap = document.getElementById('ws-fc-motion-wrap');
      if (newWrap) {
        newScene?.classList.add('shifting');
        newWrap.classList.add(inCls);
        wsStepInTimer = setTimeout(() => {
          wsStepInTimer = null;
          newWrap.classList.remove(inCls);
          newScene?.classList.remove('shifting');
        }, inMs + 20);
      }
    }, outMs);
  }
  function jumpCard(idx) {
    const mod = getActiveMod();
    const cards = getVisibleCards(mod);
    state.cardIdx = idx;
    state.flipped = false;
    renderFlashcardWorkspace();
    autoSpeakFrontCard(cards[idx]);
  }
  function speakCurrent(accent, e) {
    if (e) e.stopPropagation();
    const mod = getActiveMod();
    const card = getVisibleCards(mod)[state.cardIdx];
    if (!card) return;
    const txt = (card.kind === 'paraphrase' && state.flipped) ? (card.items?.[0]?.en || card.en) : card.en;
    speakText(txt, accent || (state.flipped ? 'en-GB' : 'en-US'));
  }

  function commitCardMastery(card, level) {
    const mmap = getMasteryMap();
    const prev = mmap[card.id] || { reviews: 0 };
    mmap[card.id] = {
      level,
      reviews: level === 3 ? (prev.reviews || 0) + 1 : (prev.reviews || 0),
      updatedAt: Date.now()
    };
    saveMasteryMap(mmap);
    if (level === 3) {
      try { B()?.recordDailyWordActivity?.(); } catch (_) {}
    }
    try { B()?.scheduleCloudPush?.(); } catch (_) {}
    renderFlashcardWorkspace();
  }

  function assessCard(level) {
    const mod = getActiveMod();
    const card = getVisibleCards(mod)[state.cardIdx];
    if (!card || card.untested) {
      if (card?.untested) stepCard(1);
      return;
    }
    if (level !== 3) {
      commitCardMastery(card, level);
      toast(level === 2 ? 'Đã xếp vào Nhớ chậm.' : 'Đã xếp vào Chưa nhớ.');
      return;
    }
    const cd = getCardCooldownSec(card.id);
    if (cd > 0) {
      toast(`Đang khóa nút Đã thuộc — vui lòng ôn lại thẻ trong ${cd}s.`);
      return;
    }
    if (isTeacherBypass()) {
      commitCardMastery(card, 3);
      toast('Đã đánh dấu Đã thuộc (Chế độ Giáo viên).');
      return;
    }
    openRecallModal(card);
  }

  /* ================= 2-STAGE ĐÃ THUỘC RECALL (TEST 1 IELTS TRAP -> TEST 2 VI->EN SENTENCE + GRAMMAR & SPELLING) ================= */
  const COMMON_IELTS_TYPOS = new Set([
    'neccessary', 'neccessity', 'goverment', 'enviroment', 'enviromental', 'bussiness', 'becuase', 'beacuse',
    'peopel', 'studnets', 'childern', 'chidlren', 'sociaty', 'econmic', 'healt', 'helth', 'wrok', 'overwrok', 'alwyas',
    'definately', 'seperate', 'occured', 'recieve', 'beleive', 'acheive', 'managment', 'developement', 'improvment',
    'knowlege', 'exprience', 'oportunity', 'benifit', 'tecnology', 'communcation', 'profesional', 'responsiblity',
    'stressfull', 'sucessful', 'finacial', 'presssure', 'compettition', 'collegue', 'balence', 'salery', 'expences',
    'famly', 'eductaion', 'mentel', 'physicl', 'nutriton', 'deliquency', 'marraige', 'fertillity', 'displacment',
    'isolaton', 'boundries', 'flexiblity', 'independant', 'conveniance', 'creativty', 'adaptaton', 'alot', 'teh',
    'thier', 'wich', 'wher', 'pepole', 'importent', 'diffrent', 'probelm', 'soluton', 'efffect', 'causess'
  ]);

  const ENGLISH_PREDICATE_MARKERS = new Set([
    'is', 'are', 'was', 'were', 'be', 'been', 'being', 'am',
    'have', 'has', 'had', 'do', 'does', 'did',
    'can', 'could', 'will', 'would', 'shall', 'should', 'may', 'might', 'must',
    'make', 'makes', 'made', 'take', 'takes', 'took', 'give', 'gives', 'gave',
    'create', 'creates', 'created', 'cause', 'causes', 'caused', 'lead', 'leads', 'led',
    'drive', 'drives', 'drove', 'force', 'forces', 'forced', 'help', 'helps', 'helped',
    'need', 'needs', 'needed', 'want', 'wants', 'wanted', 'feel', 'feels', 'felt',
    'face', 'faces', 'faced', 'suffer', 'suffers', 'suffered', 'work', 'works', 'worked',
    'spend', 'spends', 'spent', 'use', 'uses', 'used', 'allow', 'allows', 'allowed',
    'provide', 'provides', 'provided', 'improve', 'improves', 'improved', 'reduce', 'reduces', 'reduced',
    'increase', 'increases', 'increased', 'prevent', 'prevents', 'prevented', 'protect', 'protects', 'protected',
    'affect', 'affects', 'affected', 'harm', 'harms', 'harmed', 'become', 'becomes', 'became', 'remain', 'remains', 'remained',
    'find', 'finds', 'found', 'get', 'gets', 'got', 'keep', 'keeps', 'kept', 'bring', 'brings', 'brought',
    'show', 'shows', 'showed', 'play', 'plays', 'played', 'offer', 'offers', 'offered', 'require', 'requires', 'required',
    'encourage', 'encourages', 'encouraged', 'promote', 'promotes', 'promoted', 'support', 'supports', 'supported',
    'result', 'results', 'resulted', 'contribute', 'contributes', 'contributed', 'depend', 'depends', 'depended',
    'tend', 'tends', 'tended', 'struggle', 'struggles', 'struggled', 'fail', 'fails', 'failed', 'fear', 'fears', 'feared',
    'try', 'tries', 'tried', 'choose', 'chooses', 'chose', 'care', 'cares', 'cared', 'live', 'lives', 'lived'
  ]);

  function escapeRegExp(s) {
    return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function detectIeltsGrammarErrors(rawText) {
    const text = String(rawText || '').trim();
    const errs = [];
    const addErr = (msg) => { if (!errs.includes(msg)) errs.push(msg); };

    if (/^[a-z]/.test(text)) {
      addErr('Chưa viết hoa chữ cái đầu câu.');
    }
    const dup = text.match(/\b(the|a|an|is|are|to|of|in|for|and|that|many|more)\s+\1\b/i);
    if (dup) addErr(`Lặp từ liền nhau: "${dup[0]}".`);

    const modalTo = text.match(/\b(can|could|will|would|should|may|might|must)\s+to\s+[a-z]+\b/i);
    if (modalTo) addErr(`Lỗi động từ khuyết thiếu "${modalTo[0]}" → sau ${modalTo[1]} dùng động từ nguyên mẫu không "to".`);

    const modalIng = text.match(/\b(can|could|will|would|should|may|might|must)\s+[a-z]{3,}ing\b/i);
    if (modalIng) addErr(`Lỗi ngữ pháp "${modalIng[0]}" → sau ${modalIng[1]} dùng V nguyên mẫu (hoặc "be + V-ing").`);

    const beBase = text.match(/\b(is|are|was|were)\s+(affect|cause|create|make|harm|reduce|increase|improve|suffer|face|force|drive|help|need|want|work|spend|live|lead|allow|prevent|protect|depend|lack|fail|remain|try|choose)\b/i);
    if (beBase) addErr(`Lỗi chia động từ "${beBase[0]}" → sau "${beBase[1]}" dùng V-ing hoặc bị động V3/ed.`);

    const auxBad = text.match(/\b(does|did)\s+(?:not\s+)?([a-z]{3,}(?:s|es|ed))\b/i);
    if (auxBad && !/^(is|as|us|its|this|always|often|never|sometimes|needs|less|stress|business)$/i.test(auxBad[2])) {
      addErr(`Lỗi trợ động từ "${auxBad[0]}" → sau "${auxBad[1]}" dùng động từ nguyên mẫu.`);
    }

    const aVowel = text.match(/\ba\s+(economic|economy|urban|implicit|emotional|intense|important|overtime|office|online|issue|impact|effect|effort|income|adult|employee|employer|environment|education|opportunity|essential|abundant|unfair)\b/i);
    if (aVowel) addErr(`Lỗi mạo từ "${aVowel[0]}" → trước nguyên âm dùng "an".`);

    const anCons = text.match(/\ban\s+(culture|workplace|company|worker|family|child|parent|job|career|salary|problem|solution|benefit|health|system|market|society|person|pressure|driver|cost|stress|burden|limit)\b/i);
    if (anCons) addErr(`Lỗi mạo từ "${anCons[0]}" → trước phụ âm dùng "a".`);

    if (/\b(although|though|even though)\b[^.!?]+\bbut\b/i.test(text)) {
      addErr('Không dùng đồng thời "Although/Though" và "but" trong cùng một câu.');
    }
    if (/\bbecause\b[^.!?]+\bso\b/i.test(text)) {
      addErr('Không dùng đồng thời "Because" và "so" trong cùng một câu.');
    }
    if (/\bdespite\s+of\b/i.test(text)) {
      addErr('Lỗi giới từ "despite of" → chỉ dùng "despite" hoặc "in spite of".');
    }
    if (/\bdiscuss\s+about\b/i.test(text)) {
      addErr('Lỗi giới từ "discuss about" → dùng trực tiếp "discuss + O".');
    }
    if (/\b(make|makes|made|let|lets)\s+(people|workers|employees|students|children|families|us|them)\s+to\s+[a-z]+\b/i.test(text)) {
      addErr('Cấu trúc "make/let + O + V nguyên mẫu" không dùng "to".');
    }
    if (/\bthere\s+is\s+(many|several|various|numerous|two|three|four|five)\b/i.test(text)) {
      addErr('Lỗi hòa hợp Chủ–Vị: dùng "There are" trước danh từ số nhiều.');
    }
    if (/\bthere\s+are\s+(a|an)\s+/i.test(text)) {
      addErr('Lỗi hòa hợp Chủ–Vị: dùng "There is" trước danh từ số ít "a/an".');
    }
    return errs;
  }

  const IRREGULAR_WORD_FORMS = {
    spend: ['spent', 'spending'], lead: ['led', 'leading'], drive: ['drove', 'driven', 'driving'],
    make: ['made', 'making'], take: ['took', 'taken', 'taking'], keep: ['kept', 'keeping'],
    build: ['built', 'building'], feel: ['felt', 'feeling'], lose: ['lost', 'losing'],
    rise: ['rose', 'risen', 'rising'], fall: ['fell', 'fallen', 'falling'], grow: ['grew', 'grown', 'growing'],
    choose: ['chose', 'chosen', 'choosing'], become: ['became', 'becoming'], bring: ['brought', 'bringing'],
    find: ['found', 'finding'], give: ['gave', 'given', 'giving'], hold: ['held', 'holding'],
    leave: ['left', 'leaving'], pay: ['paid', 'paying'], put: ['putting'], set: ['setting'],
    cut: ['cutting'], run: ['ran', 'running'], get: ['got', 'gotten', 'getting'],
    begin: ['began', 'begun', 'beginning'], break: ['broke', 'broken', 'breaking'],
    draw: ['drew', 'drawn', 'drawing'], eat: ['ate', 'eaten', 'eating'], go: ['went', 'gone', 'going'],
    have: ['has', 'had', 'having'], know: ['knew', 'known', 'knowing'], meet: ['met', 'meeting'],
    see: ['saw', 'seen', 'seeing'], seek: ['sought', 'seeking'], send: ['sent', 'sending'],
    show: ['shown', 'showed', 'showing'], speak: ['spoke', 'spoken', 'speaking'],
    teach: ['taught', 'teaching'], think: ['thought', 'thinking'], wear: ['wore', 'worn', 'wearing'],
    write: ['wrote', 'written', 'writing'], cost: ['costs', 'costing'],
    be: ['is', 'are', 'was', 'were', 'been', 'being'],
    stop: ['stopped', 'stopping'], drop: ['dropped', 'dropping'], plan: ['planned', 'planning'],
    trap: ['trapped', 'trapping'], ban: ['banned', 'banning'], sit: ['sat', 'sitting']
  };
  const IRREGULAR_REVERSE_MAP = (() => {
    const rev = {};
    Object.keys(IRREGULAR_WORD_FORMS).forEach((base) => {
      IRREGULAR_WORD_FORMS[base].forEach((f) => { rev[f] = base; });
    });
    return rev;
  })();
  const TRIVIAL_STOPWORDS = new Set([
    'a', 'an', 'the', 'to', 'of', 'in', 'on', 'at', 'by', 'for', 'with', 'from', 'as', 'is', 'are',
    'was', 'were', 'be', 'been', 'being', 'and', 'or', 'but', 'so', 'it', 'its', 'this', 'that',
    'these', 'those', 'they', 'them', 'their', 'we', 'our', 'you', 'your', 'he', 'she', 'his', 'her',
    'can', 'may', 'will', 'would', 'could', 'should', 'must', 'have', 'has', 'had', 'do', 'does', 'did'
  ]);

  function normFlexText(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[\u2018\u2019'`]/g, "'")
      .replace(/[-–—/]+/g, ' ')
      .replace(/[^a-z0-9'\s]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function expandWordForms(word) {
    const w = String(word || '').toLowerCase().replace(/^'+|'+$/g, '');
    const out = new Set();
    if (!w) return out;
    const bases = new Set([w]);
    if (IRREGULAR_REVERSE_MAP[w]) bases.add(IRREGULAR_REVERSE_MAP[w]);
    if (w.endsWith('ies') && w.length > 4) bases.add(`${w.slice(0, -3)}y`);
    if (w.endsWith('ied') && w.length > 4) bases.add(`${w.slice(0, -3)}y`);
    if (w.endsWith('ing') && w.length > 5) {
      const stem = w.slice(0, -3);
      bases.add(stem);
      bases.add(`${stem}e`);
      if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
        bases.add(stem.slice(0, -1));
      }
    }
    if (w.endsWith('ed') && w.length > 4) {
      const stem = w.slice(0, -2);
      bases.add(stem);
      bases.add(`${stem}e`);
      if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
        bases.add(stem.slice(0, -1));
      }
    }
    if (w.endsWith('es') && w.length > 4) bases.add(w.slice(0, -2));
    if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) bases.add(w.slice(0, -1));

    bases.forEach((b) => {
      out.add(b);
      out.add(`${b}s`);
      out.add(`${b}es`);
      out.add(`${b}d`);
      out.add(`${b}ed`);
      out.add(`${b}ing`);
      if (b.endsWith('y') && b.length > 3) {
        out.add(`${b.slice(0, -1)}ies`);
        out.add(`${b.slice(0, -1)}ied`);
      }
      if (b.endsWith('e') && b.length > 3) {
        out.add(`${b.slice(0, -1)}ing`);
      }
      if (IRREGULAR_WORD_FORMS[b]) {
        IRREGULAR_WORD_FORMS[b].forEach((f) => out.add(f));
      }
    });
    return out;
  }

  function tokenMatchesInText(normText, token) {
    const clean = normFlexText(token);
    if (!clean) return false;
    if (clean.includes(' ')) {
      const parts = clean.split(' ').filter(Boolean);
      const pattern = parts.map((p) => {
        const forms = [...expandWordForms(p)].map(escapeRegExp);
        return `(?:${forms.join('|')})`;
      }).join('\\s+');
      return new RegExp(`\\b${pattern}\\b`, 'i').test(normText);
    }
    const forms = [...expandWordForms(clean)].map(escapeRegExp);
    return new RegExp(`\\b(?:${forms.join('|')})\\b`, 'i').test(normText);
  }

  function phraseMatchesSentence(sentenceLow, targetPhrase) {
    const flexSent = normFlexText(sentenceLow);
    const cleanTarget = normFlexText(targetPhrase).replace(/^to\s+/, '');
    if (!cleanTarget) return true;
    if (new RegExp(`\\b${escapeRegExp(cleanTarget)}\\b`, 'i').test(flexSent)) return true;
    if (tokenMatchesInText(flexSent, cleanTarget)) return true;
    // Allow 1 optional modifier between words of a 2–4 word collocation (e.g. "cut daily travel costs" vs "cutting their daily travel costs")
    const parts = cleanTarget.split(' ').filter(Boolean);
    if (parts.length >= 2 && parts.length <= 5) {
      const flexPattern = parts.map((p) => {
        const forms = [...expandWordForms(p)].map(escapeRegExp);
        return `(?:${forms.join('|')})`;
      }).join('(?:\\s+[a-z\']+){0,1}\\s+');
      if (new RegExp(`\\b${flexPattern}\\b`, 'i').test(flexSent)) return true;
    }
    return false;
  }

  function vocabHitsInText(rawText, targetPhrase) {
    const flexSent = normFlexText(rawText);
    if (!flexSent) return false;
    if (phraseMatchesSentence(flexSent, targetPhrase)) return true;
    // For longer phrases (3+ words), match if all core content words appear in inflected form
    const cleanTarget = normFlexText(targetPhrase).replace(/^(to|a|an|the)\s+/, '');
    const contentWords = cleanTarget.split(' ').filter((w) => w.length >= 3 && !TRIVIAL_STOPWORDS.has(w));
    if (contentWords.length >= 3) {
      const hits = contentWords.filter((cw) => tokenMatchesInText(flexSent, cw)).length;
      return hits >= contentWords.length - 1;
    }
    return false;
  }

  const GRAMMAR_FORMULA_PATTERNS = [
    { match: /\bwithout\s*\+\s*v-?ing\b/i, re: /\bwithout\s+[a-z]{3,}ing\b/i, label: 'without + V-ing' },
    { match: /\bby\s*\+\s*v-?ing\b/i, re: /\bby\s+[a-z]{3,}ing\b/i, label: 'By + V-ing' },
    { match: /\bwhile\s*\+\s*v-?ing\b/i, re: /\b(while|whilst)\s+[a-z]{3,}ing\b|\bwhereas\b/i, label: 'while + V-ing' },
    { match: /\bthereby\s*\+\s*v-?ing\b/i, re: /\b(thereby|thus)\s+[a-z]{3,}ing\b/i, label: 'thereby + V-ing' },
    { match: /\bultimately\s*\+\s*v-?ing\b/i, re: /\b(ultimately|eventually|gradually)\s+[a-z]{3,}ing\b/i, label: 'ultimately + V-ing' },
    { match: /\bnot\s+only\b/i, re: /\bnot\s+only\b.+\bbut\b/i, label: 'not only ... but also' },
    { match: /\bin\s+addition\b/i, re: /\b(in addition|furthermore|moreover|additionally|besides)\b/i, label: 'In addition / Furthermore' },
    { match: /\bas\s+a\s+result\b/i, re: /\b(as a result|consequently|therefore|as a consequence|hence)\b/i, label: 'As a result / Consequently' },
    { match: /\bhowever\b/i, re: /\b(however|nevertheless|nonetheless|by contrast|on the other hand)\b/i, label: 'However' },
    { match: /\b(although|even though|though)\b/i, re: /\b(although|even though|though|whereas)\b/i, label: 'Although / Even though' },
    { match: /\bdespite\b/i, re: /\b(despite|in spite of)\b/i, label: 'Despite / In spite of' },
    { match: /\bthanks\s+to\b/i, re: /\b(thanks to|due to|owing to|because of)\b/i, label: 'Thanks to / Due to' },
    { match: /\bdue\s+to\b|\bbecause\s+of\b/i, re: /\b(due to|owing to|because of|as a result of)\b/i, label: 'Due to / Because of' },
    { match: /\b(allow|enable)\b[^,]*\bto-?v\b/i, re: /\b(allow|allows|allowed|allowing|enable|enables|enabled|enabling)\b[^.!?]{1,55}\bto\s+[a-z]{2,}\b/i, label: 'allow/enable + O + to-V' },
    { match: /\b(force|compel|push|oblige)\b[^,]*\bto-?v\b/i, re: /\b(force|forces|forced|forcing|compel|compels|compelled|push|pushes|pushed|oblige|obliges|obliged)\b[^.!?]{1,55}\bto\s+[a-z]{2,}\b/i, label: 'force + O + to-V' },
    { match: /\b(tend\s+to|likely\s+to)\b/i, re: /\b(tend|tends|tended|likely|prone)\s+to\b/i, label: 'tend to / likely to' },
    { match: /\b(lead\s+to|result\s+in|contribute\s+to)\b/i, re: /\b(lead|leads|led|leading)\s+to\b|\b(result|results|resulted|resulting)\s+in\b|\b(contribute|contributes|contributed)\s+to\b/i, label: 'lead to / result in' },
    { match: /\bmake\s*\+\s*o\s*\+\s*adj\b/i, re: /\b(make|makes|made|making)\b[^.!?]{1,45}\b[a-z]{3,}\b/i, label: 'make + O + adj' },
    { match: /\bsince\b|\bbecause\b/i, re: /\b(since|because|given that|as)\b/i, label: 'since / because' },
    { match: /\bif\s*\+/i, re: /\b(if|when|whenever|unless|once)\b/i, label: 'If / When' },
    { match: /\bwhen\s*\+/i, re: /\b(when|whenever|once|as soon as)\b/i, label: 'When' },
    { match: /^with\s*\+\s*n\b/i, re: /\bwith\s+(?:a|an|the|[a-z]{3,})\b/i, label: 'With + N' },
    { match: /\b(first|firstly)\s*,/i, re: /\b(first|firstly|to begin with|primarily|initially)\b/i, label: 'First / Firstly' },
    { match: /\bso\s*\+[^,]*\bthat\b|\bsuch\s*\+[^,]*\bthat\b/i, re: /\b(so|such)\b[^.!?]{1,45}\bthat\b/i, label: 'so / such ... that' },
    { match: /^to\s*\+\s*v\b/i, re: /(?:^|[.!?]\s+)to\s+[a-z]{3,}\b|\bin order to\b/i, label: 'To + V (mục đích)' },
    { match: /\bwhich\b/i, re: /\b(which|that|who|where)\b/i, label: 'Mệnh đề quan hệ (which/that)' },
    { match: /\b(v-?ed\s*\+|v-?ing\s*\+)/i, re: /\b[a-z]{4,}(?:ing|ed)\b/i, label: 'Cấu trúc phân từ (V-ing / V-ed)' }
  ];

  function evaluateGrammarSentence(rawText, sentence) {
    const raw = String(rawText || '').trim();
    const flex = normFlexText(raw);
    const formula = String(sentence?.grammar || '');
    const rawMust = Array.isArray(sentence?.mustGrammar) ? sentence.mustGrammar : [];
    const cleanMust = rawMust
      .map((g) => String(g || '').trim())
      .filter((g) => g && (g.includes(' ') || (g.length >= 4 && !TRIVIAL_STOPWORDS.has(g.toLowerCase())) || /^(if|so|as|yet)$/i.test(g)));

    const matchedPatterns = GRAMMAR_FORMULA_PATTERNS.filter((p) => p.match.test(formula));

    if (!raw) {
      const hints = matchedPatterns.slice(0, 2).map((p) => p.label);
      if (!hints.length && cleanMust.length) hints.push(...cleanMust.slice(0, 2));
      return { ok: false, missing: hints.length ? hints : [formula || 'cấu trúc câu'] };
    }

    // Check 1: structural regex from formula
    if (matchedPatterns.some((p) => p.re.test(raw))) {
      return { ok: true, missing: [] };
    }
    // Check 2: meaningful mustGrammar tokens with word boundaries + inflections
    if (cleanMust.length > 0 && cleanMust.some((g) => tokenMatchesInText(flex, g))) {
      return { ok: true, missing: [] };
    }
    // Check 3: if sentence had neither matchedPatterns nor cleanMust, check non-placeholder words in formula
    if (matchedPatterns.length === 0 && cleanMust.length === 0) {
      const formulaWords = (formula.match(/\b[a-z]{3,}\b/gi) || [])
        .map((w) => w.toLowerCase())
        .filter((w) => !/^(adj|adv|ing|the|and|for|with|not|can|may)$/i.test(w));
      if (formulaWords.length === 0) return { ok: flex.split(' ').length >= 6, missing: [] };
      const ok = formulaWords.some((fw) => tokenMatchesInText(flex, fw));
      return { ok, missing: ok ? [] : formulaWords.slice(0, 2) };
    }

    const hints = matchedPatterns.slice(0, 2).map((p) => p.label);
    if (!hints.length) hints.push(...cleanMust.slice(0, 2));
    return { ok: false, missing: hints };
  }

  function evaluateT3Readiness(rawText, mod) {
    const raw = String(rawText || '').trim();
    const wc = raw ? raw.split(/\s+/).length : 0;
    const sents = mod?.sentences || [];
    const allPhrases = (mod?.vocab || []).map((v) => v.en).filter(Boolean);
    const paraPhrases = (mod?.paraphrases || []).flatMap((p) => (p.items || []).map((it) => it.en)).filter(Boolean);
    const vocabPool = [...new Set([...allPhrases, ...paraPhrases])];

    const typos = raw ? detectSpellingTypos(raw, vocabPool) : [];
    const words = (raw.match(/[A-Za-z'-]+/g) || []);
    words.forEach((w) => {
      const lw = w.toLowerCase();
      if (COMMON_IELTS_TYPOS.has(lw) && !typos.some((t) => t.toLowerCase() === lw)) typos.push(w);
    });
    const gramErrs = raw && wc >= 4 ? detectIeltsGrammarErrors(raw) : [];

    const matchedVocab = allPhrases.filter((ph) => vocabHitsInText(raw, ph));
    const matchedParas = paraPhrases.filter((ph) => !matchedVocab.includes(ph) && vocabHitsInText(raw, ph));
    const vocabHits = matchedVocab.length + matchedParas.length;
    const vocabNeed = Math.min(3, Math.max(1, allPhrases.length));

    const gramRows = sents.map((s) => evaluateGrammarSentence(raw, s));
    const gramHits = gramRows.filter((r) => r.ok).length;
    const gramNeed = Math.min(2, Math.max(1, sents.length));

    const lenOk = wc >= 85;
    const vocabOk = vocabHits >= vocabNeed;
    const gramOk = gramHits >= gramNeed;
    const cleanOk = typos.length === 0 && gramErrs.length === 0;

    return {
      wc, lenOk,
      vocabHits, vocabNeed, vocabOk,
      gramHits, gramNeed, gramOk,
      typos, gramErrs, cleanOk
    };
  }

  function validateRecallSentence(rawSentence, card, mod) {
    const text = String(rawSentence || '').trim();
    const low = normStr(text);
    const words = (text.match(/[A-Za-z'-]+/g) || []);
    const acceptedList = card.kind === 'paraphrase'
      ? getParaphraseAccepted(card)
      : [card.en];
    const primaryPhrase = acceptedList[0] || card.en;
    const phraseWords = normStr(primaryPhrase).replace(/^to\s+/, '').split(' ').filter(Boolean);
    const minWords = Math.max(6, phraseWords.length + 3);

    if (!text) return { ok: false, errors: ['Hãy viết lại câu tiếng Anh hoàn chỉnh.'] };

    const errors = [];
    // 1. Gibberish check
    const gibberish = words.find((w) => /[bcdfghjklmnpqrstvwxz]{5,}/i.test(w) || /(.)\1\1/i.test(w));
    if (gibberish) errors.push(`Từ không hợp lệ: "${gibberish}".`);

    // 2. Spelling check
    const modPhrases = [...acceptedList, ...(mod?.vocab || []).map((v) => v.en)];
    const typos = detectSpellingTypos(text, modPhrases);
    words.forEach((w) => {
      const lw = w.toLowerCase();
      if (COMMON_IELTS_TYPOS.has(lw) && !typos.some((t) => t.toLowerCase() === lw)) typos.push(w);
    });
    if (typos.length > 0) {
      errors.push(`Sai chính tả: ${typos.map((t) => `"${t}"`).join(', ')}.`);
    }

    // 3. Grammar check
    const gramErrs = detectIeltsGrammarErrors(text);
    gramErrs.forEach((g) => errors.push(`Lỗi ngữ pháp: ${g}`));

    // 4. Target phrase inclusion check (ZERO English leak!)
    const matched = acceptedList.some((ph) => phraseMatchesSentence(low, ph));
    if (!matched) {
      errors.push('Câu chưa sử dụng đúng cụm từ tiếng Anh vừa học cho ý trên (hoặc bị sai chính tả trong cụm).');
    }

    // 5. Length & anti-repeat & predicate check
    if (words.length < minWords) {
      errors.push(`Câu còn quá ngắn (${words.length} từ) — cần diễn đạt trọn vẹn câu Tiếng Việt trên.`);
    }
    const uniqueCount = new Set(words.map((w) => w.toLowerCase())).size;
    if (words.length >= 6 && uniqueCount < Math.ceil(words.length * 0.6)) {
      errors.push('Câu bị lặp từ quá nhiều — hãy viết tự nhiên.');
    }
    const hasVerb = words.some((w) => {
      const lw = w.toLowerCase();
      return ENGLISH_PREDICATE_MARKERS.has(lw) || /(ed|ing|ize|ise|ate|ify)$/.test(lw);
    });
    if (words.length >= 4 && !hasVerb) {
      errors.push('Lỗi ngữ pháp: Câu chưa có động từ chính hoàn chỉnh.');
    }

    return errors.length === 0 ? { ok: true, errors: [] } : { ok: false, errors };
  }

  function openRecallModal(card) {
    ensureOverlays();
    const mmap = getMasteryMap();
    const isStrictSrs = (mmap[card.id]?.reviews || 0) >= 1;
    const mod = getModById(card.modId) || getActiveMod();
    const correctAns = card.kind === 'paraphrase' ? (card.items?.[0]?.en || card.en) : card.en;

    recallState = {
      card,
      mod,
      stage: 1, // 1: Hint-Free Exact Typing (45s, 2 tries) -> 2: VI->EN Sentence (300s, 6 tries)
      isStrictSrs,
      attemptsLeft: isStrictSrs ? 1 : 2,
      secLeft: 45,
      timerId: null,
      targetPhrase: correctAns,
      sentenceDraft: '',
      lastErrors: [],
      lastPraise: '',
      lastEngineLabel: '',
      checking: false,
      passedModel: false,
      done: false
    };

    const scene = document.getElementById('ws-fc-scene');
    if (scene) scene.style.visibility = 'hidden';

    renderRecallModal();
    document.getElementById('ws-recall-modal').classList.add('open');

    recallState.timerId = setInterval(() => {
      if (!recallState || recallState.done || recallState.checking) return;
      recallState.secLeft--;
      const pill = document.getElementById('ws-recall-timer');
      if (pill) {
        pill.textContent = recallState.stage === 2 ? fmtMmSs(recallState.secLeft) : `${Math.max(0, recallState.secLeft)}s`;
        pill.classList.toggle('urgent', recallState.secLeft <= (recallState.stage === 2 ? 30 : 8));
      }
      if (recallState.secLeft <= 0) {
        failRecall('Hết giờ!');
      }
    }, 1000);
  }

  function renderRecallModal() {
    if (!recallState) return;
    const { card, stage, attemptsLeft, secLeft, targetPhrase, passedModel, lastErrors, lastPraise, lastEngineLabel, checking } = recallState;
    const cardEl = document.getElementById('ws-recall-card');
    cardEl.classList.toggle('is-wide', false);

    if (stage === 2) {
      const curWc = String(recallState.sentenceDraft || '').trim()
        ? String(recallState.sentenceDraft).trim().split(/\s+/).length
        : 0;
      const viPromptText = card.viPrompt || `Hãy viết một câu tiếng Anh hoàn chỉnh diễn đạt ý: "${card.vi}".`;
      const enRefText = card.enRef || '';
      const exampleSentence = card.example || '';

      cardEl.innerHTML = `
        <div class="ws-modal-head">
          <div class="ws-modal-title">KIỂM TRA ĐÃ THUỘC · TEST 2 · VIẾT CÂU TIẾNG ANH</div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <span class="ws-pill info" title="AI kiểm tra nghĩa câu, từ vựng mục tiêu, chính tả & ngữ pháp">${esc(lastEngineLabel || 'AI Chấm Ngữ Pháp & Từ Vựng')}</span>
            ${!passedModel ? `<span class="ws-pill">Còn ${attemptsLeft} lượt</span>` : '<span class="ws-pill ok">Đã chốt Đã thuộc ✓</span>'}
            ${!passedModel ? `<span class="ws-pill ${secLeft <= 30 ? 'urgent' : ''}" id="ws-recall-timer">${fmtMmSs(secLeft)}</span>` : ''}
          </div>
        </div>
        <div class="ws-recall-vi-prompt">${esc(viPromptText)}</div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <div class="ws-col-lbl" style="margin:0;">Viết lại câu trên bằng Tiếng Anh đúng nghĩa, từ vựng, chính tả &amp; ngữ pháp</div>
          <span class="ws-pill tabular" id="ws-recall-sent-wc">${curWc} từ</span>
        </div>
        <textarea class="ws-recall-sent-input" id="ws-recall-sent-input" ${(passedModel || checking) ? 'readonly' : ''}
          autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"
          placeholder="Viết câu tiếng Anh của bạn tại đây..."
          oninput="WritingStudio.updateRecallSentenceDraft(this.value)"
          onkeydown="if(event.key==='Enter' && !event.shiftKey){ event.preventDefault(); WritingStudio.submitRecallSentence(); }"
          onpaste="event.preventDefault(); WritingStudio.toastMsg('Không được dán khi đang kiểm tra!');">${esc(recallState.sentenceDraft || '')}</textarea>
        ${checking ? `
          <div class="ws-feedback" id="ws-recall-fb" style="color:var(--accent);font-weight:700;">
            ⏳ AI đang kiểm tra nghĩa câu, từ vựng, chính tả &amp; ngữ pháp (đồng hồ tạm dừng)...
          </div>
        ` : (!passedModel && lastErrors && lastErrors.length ? `
          <div class="ws-feedback err" id="ws-recall-fb">
            ${lastErrors.map((er) => `<div>✕ ${esc(er)}</div>`).join('')}
            <div style="margin-top:4px;opacity:0.9;">Còn ${attemptsLeft} lượt sửa.</div>
          </div>
        ` : `<div class="ws-feedback ${passedModel ? 'ok' : ''}" id="ws-recall-fb">${passedModel ? esc(lastPraise || 'Đạt chuẩn nghĩa, từ vựng, chính tả & ngữ pháp! Đã chốt Đã thuộc.') : ''}</div>`)}
        ${passedModel ? `
          <div class="ws-recall-model-box">
            ${enRefText ? `
              <div>
                <div class="ws-col-lbl" style="color:var(--accent);margin-bottom:3px;">Câu Tiếng Anh tham khảo</div>
                <div style="font-size:14.5px;line-height:1.62;color:var(--ink);text-align:justify;">${highlightInExample(enRefText, targetPhrase)}</div>
              </div>
            ` : ''}
            ${exampleSentence ? `
              <div style="${enRefText ? 'padding-top:8px;border-top:1px dashed var(--border);' : ''}">
                <div class="ws-col-lbl" style="color:var(--ink-2);margin-bottom:3px;">Câu học thuật Band 8.5+ đối chiếu</div>
                <div style="font-size:14.2px;line-height:1.62;color:var(--ink);text-align:justify;">${highlightInExample(exampleSentence, targetPhrase)}</div>
              </div>
            ` : ''}
          </div>
        ` : ''}
        <div style="display:flex;justify-content:flex-end;gap:10px;">
          ${passedModel
            ? `<button type="button" class="btn btn-primary" id="ws-recall-finish-btn" onclick="WritingStudio.finishRecallPass()">Tiếp tục →</button>`
            : `
              <button type="button" class="btn" onclick="WritingStudio.abortRecall()">Bỏ kiểm tra</button>
              <button type="button" class="btn btn-primary" id="ws-recall-sent-submit" ${checking ? 'disabled' : ''} onclick="WritingStudio.submitRecallSentence()">${checking ? 'Đang chấm AI...' : 'Xác nhận câu'}</button>
            `}
        </div>
      `;
      if (!passedModel && !checking) setTimeout(() => document.getElementById('ws-recall-sent-input')?.focus(), 40);
    } else {
      const promptLine = card.kind === 'paraphrase'
        ? `Gõ chính xác 1 cụm Paraphrase C1–C2 thay thế cho "${esc(card.en)}" · còn ${attemptsLeft} lần.`
        : `Gõ chính xác cụm từ tiếng Anh vừa học · còn ${attemptsLeft} lần.`;
      cardEl.innerHTML = `
        <div class="ws-modal-head">
          <div class="ws-modal-title">KIỂM TRA ĐÃ THUỘC · TEST 1</div>
          <div style="display:flex;gap:8px;align-items:center;">
            <span class="ws-pill">Bước 1 / 2</span>
            <span class="ws-pill ${secLeft <= 8 ? 'urgent' : ''}" id="ws-recall-timer">${secLeft}s</span>
          </div>
        </div>
        <form onsubmit="WritingStudio.submitRecallTyping(event)" autocomplete="off">
          <div class="ws-recall-box">
            <input type="text" class="ws-underline-input" id="ws-recall-input" placeholder="_ _ _ _"
              autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"
              onpaste="event.preventDefault(); WritingStudio.toastMsg('Không được dán khi đang kiểm tra!');" />
            <div style="font-size:13.5px;color:var(--ink-2);text-align:center;" id="ws-recall-sub">${promptLine}</div>
          </div>
          <div class="ws-feedback" id="ws-recall-fb" style="margin-top:12px;"></div>
          <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:14px;">
            <button type="button" class="btn" onclick="WritingStudio.abortRecall()">Bỏ kiểm tra</button>
            <button type="submit" class="btn btn-primary" id="ws-recall-submit">Tiếp sang Test 2 →</button>
          </div>
        </form>
      `;
      setTimeout(() => document.getElementById('ws-recall-input')?.focus(), 40);
    }
  }

  function submitRecallTyping(e) {
    if (e) e.preventDefault();
    if (!recallState || recallState.done) return;
    const inp = document.getElementById('ws-recall-input');
    const fb = document.getElementById('ws-recall-fb');
    const rawTyped = String(inp?.value || '').trim();
    const typed = normStr(rawTyped);
    if (!typed) { inp?.focus(); return; }

    const card = recallState.card;
    const accepted = card.kind === 'paraphrase'
      ? getParaphraseAccepted(card).map(normStr)
      : [normStr(card.en)];

    if (accepted.includes(typed)) {
      recallState.stage = 2;
      recallState.secLeft = 300;
      recallState.attemptsLeft = 6;
      recallState.targetPhrase = card.kind === 'paraphrase' ? rawTyped : card.en;
      recallState.sentenceDraft = '';
      recallState.lastErrors = [];
      recallState.lastPraise = '';
      recallState.lastEngineLabel = '';
      recallState.checking = false;
      renderRecallModal();
      toast('Chính tả chuẩn xác! Bây giờ hãy viết lại câu Tiếng Việt sang Tiếng Anh.');
      return;
    }

    if (card.kind === 'paraphrase' && typed === normStr(card.en) && !accepted.includes(typed)) {
      if (fb) {
        fb.className = 'ws-feedback err';
        fb.textContent = `"${rawTyped}" là từ gốc trong đề — hãy gõ 1 cụm Paraphrase C1–C2 ở mặt sau thẻ (không bị trừ lượt).`;
      }
      inp?.select();
      inp?.focus();
      return;
    }

    recallState.attemptsLeft--;
    if (recallState.attemptsLeft > 0) {
      const sub = document.getElementById('ws-recall-sub');
      if (sub) sub.textContent = `Chưa chính xác · còn ${recallState.attemptsLeft} lần.`;
      if (fb) {
        fb.className = 'ws-feedback err';
        fb.textContent = `Chưa chính xác! Bạn còn ${recallState.attemptsLeft} lần thử lại.`;
      }
      inp?.select();
      inp?.focus();
    } else {
      failRecall('Chưa chính xác!');
    }
  }

  function updateRecallSentenceDraft(val) {
    if (!recallState) return;
    recallState.sentenceDraft = String(val || '');
    const wc = recallState.sentenceDraft.trim() ? recallState.sentenceDraft.trim().split(/\s+/).length : 0;
    const pill = document.getElementById('ws-recall-sent-wc');
    if (pill) pill.textContent = `${wc} từ`;
  }

  function getSentenceCheckApiUrl() {
    if (window.SpeechSTT?.getApiUrl) return window.SpeechSTT.getApiUrl('/api/check-sentence');
    const host = String(window.location?.hostname || '').toLowerCase();
    if (host.includes('pages.dev')) return '/api/check-sentence';
    return 'https://totoro-ieltsmaster.pages.dev/api/check-sentence';
  }

  function getActiveClassIdForCheck() {
    try {
      return String(
        window.AccessPolicy?.getClassId?.()
        || window.AccessPolicy?.getActivePolicy?.()?.classId
        || window.__VOCAB_BRIDGE__?.getCurrentUser?.()?.classId
        || 'lop_thay_man'
      ).trim().toLowerCase() || 'lop_thay_man';
    } catch (_) {
      return 'lop_thay_man';
    }
  }

  function formatSentenceEngineLabel(engine, ltIssues) {
    const e = String(engine || '').toLowerCase();
    const ltTag = ltIssues != null ? ' + LT' : '';
    if (e.startsWith('groq:')) return `AI Groq${ltTag}`;
    if (e.startsWith('gemini:')) return `AI Gemini${ltTag}`;
    if (e.startsWith('cloudflare:')) return `AI Cloudflare${ltTag}`;
    if (e.startsWith('xkiro:')) return `AI Qwen${ltTag}`;
    if (e === 'offline') return 'Chấm nhanh offline';
    return 'AI Chấm Câu';
  }

  function formatAiSentenceError(errObj) {
    if (typeof errObj === 'string') return errObj;
    const typeMap = {
      grammar: '[Ngữ pháp]',
      spelling: '[Chính tả]',
      vocab: '[Từ vựng]',
      meaning: '[Nghĩa câu]'
    };
    const tag = typeMap[String(errObj?.type || '').toLowerCase()] || '[Nhận xét]';
    const msg = String(errObj?.msg || errObj?.message || '').trim();
    return msg ? `${tag} ${msg}` : '';
  }

  async function evaluateRecallSentenceWithAI(rawSentence, card, mod) {
    const text = String(rawSentence || '').trim();
    const words = (text.match(/[A-Za-z'-]+/g) || []);

    // Instant pre-flight checks (avoid wasting API quota on blank / 2-word / gibberish input)
    if (!text) {
      return { ok: false, noPenalty: true, errors: ['Hãy viết câu tiếng Anh hoàn chỉnh trước khi xác nhận.'] };
    }
    const gibberish = words.find((w) => /[bcdfghjklmnpqrstvwxz]{5,}/i.test(w) || /(.)\1\1/i.test(w));
    if (gibberish) {
      return { ok: false, errors: [`[Chính tả] Từ không hợp lệ: "${gibberish}".`], engine: 'offline' };
    }
    if (words.length < 4) {
      return { ok: false, errors: [`[Nghĩa câu] Câu còn quá ngắn (${words.length} từ) — cần diễn đạt trọn vẹn câu Tiếng Việt trên.`], engine: 'offline' };
    }

    const targetPhrases = card.kind === 'paraphrase'
      ? getParaphraseAccepted(card)
      : [card.en];
    const viPrompt = card.viPrompt || `Hãy viết một câu tiếng Anh hoàn chỉnh diễn đạt ý: "${card.vi}".`;

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 14000) : null;
    try {
      const res = await fetch(getSentenceCheckApiUrl(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sentence: text,
          viPrompt,
          targetPhrases,
          enRef: card.enRef || '',
          cardKind: card.kind || 'vocab',
          classId: getActiveClassIdForCheck(),
        }),
        signal: controller ? controller.signal : undefined,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data || data.fallback === true) throw new Error(data?.error || 'AI fallback requested');

      const formattedErrors = Array.isArray(data.errors)
        ? data.errors.map(formatAiSentenceError).filter(Boolean)
        : [];
      return {
        ok: Boolean(data.ok) && formattedErrors.length === 0,
        errors: formattedErrors.length ? formattedErrors : (data.ok ? [] : ['Câu chưa đạt chuẩn ngữ pháp, chính tả hoặc nghĩa câu.']),
        praise: String(data.praise || '').trim(),
        engine: data.engine || 'ai',
        ltIssues: data.ltIssues ?? null,
      };
    } catch (_) {
      // Seamless offline fallback so students are never blocked on network / API outages
      const local = validateRecallSentence(text, card, mod);
      return {
        ok: local.ok,
        errors: local.errors,
        praise: local.ok ? 'Đạt chuẩn chính tả & ngữ pháp (chế độ dự phòng offline)!' : '',
        engine: 'offline',
        ltIssues: null,
      };
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }

  async function submitRecallSentence() {
    if (!recallState || recallState.done || recallState.checking) return;
    const inp = document.getElementById('ws-recall-sent-input');
    const raw = inp ? inp.value : recallState.sentenceDraft;
    recallState.sentenceDraft = raw;

    if (!String(raw || '').trim()) {
      const fb = document.getElementById('ws-recall-fb');
      if (fb) {
        fb.className = 'ws-feedback err';
        fb.textContent = 'Hãy viết câu tiếng Anh hoàn chỉnh trước khi xác nhận (chưa bị trừ lượt).';
      }
      inp?.focus();
      return;
    }

    const sessionRef = recallState;
    recallState.checking = true;
    recallState.lastErrors = [];
    renderRecallModal();

    const check = await evaluateRecallSentenceWithAI(raw, sessionRef.card, sessionRef.mod);

    // Abort safely if student closed/aborted modal while AI was in flight
    if (recallState !== sessionRef || recallState.done) return;
    recallState.checking = false;
    recallState.lastEngineLabel = formatSentenceEngineLabel(check.engine, check.ltIssues);

    if (check.ok) {
      recallState.lastErrors = [];
      recallState.lastPraise = check.praise || 'Đạt chuẩn nghĩa, từ vựng, chính tả & ngữ pháp! Đã chốt Đã thuộc.';
      passRecall();
      return;
    }

    if (!check.noPenalty) {
      recallState.attemptsLeft--;
    }
    recallState.lastErrors = check.errors;
    if (recallState.attemptsLeft > 0) {
      renderRecallModal();
      setTimeout(() => document.getElementById('ws-recall-sent-input')?.focus(), 40);
    } else {
      failRecall(check.errors[0] || 'Chưa đạt yêu cầu!');
    }
  }

  function passRecall() {
    if (!recallState || recallState.done) return;
    recallState.done = true;
    recallState.passedModel = true;
    clearInterval(recallState.timerId);
    const card = recallState.card;
    commitCardMastery(card, 3);
    renderRecallModal();
    toast('Đã chốt Đã thuộc!');
  }

  function finishRecallPass() {
    closeRecallModalSilent();
    renderFlashcardWorkspace();
  }

  function failRecall(reason) {
    if (!recallState || recallState.done) return;
    recallState.done = true;
    clearInterval(recallState.timerId);
    const card = recallState.card;
    const coolSec = recallState.isStrictSrs ? 60 : 35;
    setCardCooldown(card.id, coolSec);
    commitCardMastery(card, 1);

    const ans = card.kind === 'paraphrase' ? (card.items?.[0]?.en || card.en) : card.en;
    const fb = document.getElementById('ws-recall-fb');
    if (fb) {
      fb.className = 'ws-feedback err';
      fb.textContent = `${reason} Đáp án chuẩn: ${ans}. Hạ về Chưa nhớ và khóa nút Đã thuộc ${coolSec}s.`;
    }
    setTimeout(() => {
      closeRecallModalSilent();
      renderFlashcardWorkspace();
    }, 1500);
  }

  function abortRecall() {
    if (!recallState || recallState.done) return;
    recallState.done = true;
    clearInterval(recallState.timerId);
    const card = recallState.card;
    const penSec = recallState.isStrictSrs ? 90 : 60;
    setCardCooldown(card.id, penSec);
    commitCardMastery(card, 1);
    closeRecallModalSilent();
    toast(`Bỏ kiểm tra giữa chừng — hạ về Chưa nhớ và khóa nút Đã thuộc ${penSec}s!`);
  }

  function closeRecallModalSilent() {
    if (recallState?.timerId) clearInterval(recallState.timerId);
    recallState = null;
    document.getElementById('ws-recall-modal')?.classList.remove('open');
    const scene = document.getElementById('ws-fc-scene');
    if (scene) scene.style.visibility = '';
  }

  /* ================= TASK HUB & ENTRY GATE (SPEED QUIZ + 100% MASTERY) ================= */
  function renderTaskHub(tabsEl, gridEl) {
    ensureOverlays();
    if (window.AccessPolicy && !window.AccessPolicy.can('writing.flow_mindmap')) {
      const titleEl = document.querySelector('#screen-tasks-hub .tot-shell-title');
      if (titleEl) titleEl.textContent = 'IELTS Writing · Luyện Đề Thi Thật';
      const subEl = document.getElementById('inline-task-sub');
      if (subEl) subEl.textContent = 'Lớp của bạn không dùng bộ Flow Ideas riêng — mở ngay kho đề Writing Task 1, Task 2 & Full Test 60p.';
      if (tabsEl) tabsEl.innerHTML = '';
      if (gridEl) {
        gridEl.innerHTML = `
          <div style="grid-column:1 / -1;padding:28px 20px;border-radius:16px;border:1.5px dashed var(--border-strong);background:var(--surface-panel);text-align:center;display:flex;flex-direction:column;align-items:center;gap:12px;">
            <strong style="font-size:15.5px;color:var(--ink);">Kho Đề Writing Thi Thật Sẵn Sàng</strong>
            <div style="font-size:13px;color:var(--ink-2);max-width:500px;line-height:1.55;">28 đề Academic Task 1 Cambridge 14–20 (hình gốc) + 57 đề Task 2 + 16 Full Test 60 phút chuẩn CD-IELTS.</div>
            <button type="button" class="btn btn-primary" style="padding:9px 18px;" onclick="window.TotoroUI?.enterSkillMode?.('Writing', 'practice')">Vào Kho Đề Writing →</button>
          </div>
        `;
      }
      return;
    }
    const titleEl = document.querySelector('#screen-tasks-hub .tot-shell-title');
    if (titleEl) titleEl.textContent = 'Task bài tập · Writing';

    const subtopics = DATA().SUBTOPICS || [];
    if (tabsEl) {
      tabsEl.innerHTML = subtopics.map((st) => `
        <button type="button" class="tot-seg-btn ${state.taskHubSubtopic === st.key ? 'active' : ''}" onclick="WritingStudio.switchTaskHubSubtopic('${esc(st.key)}')">${esc(st.shortTitle)}</button>
      `).join('');
    }

    const mods = (DATA().MODULES || []).filter((m) => m.subtopic === state.taskHubSubtopic);
    const prog = getTaskProgMap();
    const doneCnt = mods.filter((m) => prog[m.id]?.status === 'completed').length;
    const subEl = document.getElementById('inline-task-sub');
    if (subEl) subEl.textContent = `${doneCnt} / ${mods.length} Idea đã hoàn thành · Khóa chặt Flow, Grammar và Viết thực chiến.`;

    const core = mods.filter((m) => m.tier === 'core');
    const cross = mods.filter((m) => m.tier === 'cross');
    const sol = mods.filter((m) => m.tier === 'solution');

    const cardHtml = (m) => {
      const mStat = getModMasteryStats(m);
      const p = prog[m.id];
      const isDone = p?.status === 'completed';
      const savedDraft = !isDone && !isTeacherBypass() ? loadWsTaskExamDraft(m.id) : null;
      const resumeStage = savedDraft && [1, 2, 3].includes(Number(savedDraft.stage)) ? Number(savedDraft.stage) : 0;
      const tierCls = m.tier === 'cross' ? 'is-cross' : (m.tier === 'solution' ? 'is-solution' : 'is-core');
      const pillCls = isDone ? 'ok' : (resumeStage ? 'info' : (m.tier === 'cross' ? 'warm' : (m.tier === 'solution' ? 'info' : '')));
      const tierLabel = m.tier === 'cross' ? 'Cross-Topic' : (m.tier === 'solution' ? 'Solution' : 'Core Flow');
      const firstPromptId = (m.linkedPromptIds && m.linkedPromptIds[0]) || (getModulePrompts(m)[0]?.id) || '';
      return `
        <article class="ws-task-card ${tierCls} ${isDone ? 'is-done' : ''}">
          <div>
            <div class="ws-task-card-top">
              <div class="ws-task-title">${esc(flowLabel(m))}</div>
              ${isDone
                ? `<span class="ws-pill ok">Band ${Number(p.band || 7.5).toFixed(1)}</span>`
                : (resumeStage
                  ? `<span class="ws-pill info">Đang làm dở · Test ${resumeStage}</span>`
                  : `<span class="ws-pill ${pillCls}">${mStat.done}/${mStat.total} thẻ</span>`)}
            </div>
            <div class="ws-task-meta">${esc((m.viFlowSteps || []).slice(0, 2).join(' → '))}</div>
          </div>
          <div>
            <div class="ws-task-prog" title="Tiến độ thuộc thẻ Flashcard">
              <div class="ws-task-prog-track"><div class="ws-task-prog-fill" style="width:${mStat.pct}%;"></div></div>
              <span class="ws-task-prog-pct">${mStat.pct}%</span>
            </div>
            <div class="ws-task-foot" style="margin-top:10px;gap:6px;">
              ${isTeacherBypass()
                ? `<button type="button" class="btn ws-task-sec-btn" onclick="WritingStudio.copyTaskLink('${esc(m.id)}')">Copy link</button>`
                : (firstPromptId
                  ? `<button type="button" class="btn ws-task-sec-btn" onclick="WritingStudio.launchPracticeFromTask('${esc(firstPromptId)}', 'practice')" title="Thực hành viết bài hoàn chỉnh ngay trên đề thật của Flow này">Viết đề thật</button>`
                  : `<span class="ws-task-steps-hint">${isDone ? 'Đã hoàn thành ✓' : 'Flow · Gram · Write'}</span>`)}
              <button type="button" class="btn btn-primary ws-task-pri-btn" onclick="WritingStudio.openTask('${esc(m.id)}')">
                ${isDone ? 'Làm lại Task' : (resumeStage ? `Làm tiếp Test ${resumeStage} →` : 'Vào Task →')}
              </button>
            </div>
          </div>
        </article>
      `;
    };

    const secHdr = (label, count, cls) => `
      <div class="ws-task-section-hdr">
        <span class="ws-task-sec-pill ${cls || ''}">${label} · ${count}</span>
        <span class="ws-task-sec-line"></span>
      </div>
    `;

    let html = '';
    if (core.length) html += secHdr('Core Lessons', core.length, 'is-core') + core.map(cardHtml).join('');
    if (cross.length) html += secHdr('Cross-Topic Spillover', cross.length, 'is-cross') + cross.map(cardHtml).join('');
    if (sol.length) html += secHdr('Transferable Solutions', sol.length, 'is-solution') + sol.map(cardHtml).join('');
    if (gridEl) gridEl.innerHTML = html;
  }

  function switchTaskHubSubtopic(stKey) {
    state.taskHubSubtopic = stKey;
    persistWsNav();
    const tabsEl = document.getElementById('inline-task-suites');
    const gridEl = document.getElementById('inline-tasks-grid');
    renderTaskHub(tabsEl, gridEl);
  }

  function copyTaskLink(modId) {
    const base = `${window.location.origin}${window.location.pathname}`;
    const url = `${base}?task=${encodeURIComponent(modId)}`;
    const msg = `DAILY HOMEWORK\n-WRITING: ${url}`;
    navigator.clipboard?.writeText?.(msg).then(() => toast('Đã copy mẫu DAILY HOMEWORK (Writing) gửi Zalo!')).catch(() => toast(msg));
  }

  function openTask(modId) {
    ensureOverlays();
    const lock = getLockout(TASK_LOCK_KEY_BASE);
    if (lock) {
      showAntiCheatModal('TẠM KHÓA TASK WRITING', `Tính năng Task Writing đang bị khóa do vi phạm quy chế. Toàn bộ tiến trình và bài làm của bạn vẫn được giữ nguyên — mở khóa sau ${fmtMmSs(lock.remainingMs / 1000)}.`, true);
      return;
    }
    const mod = getModById(modId);
    if (!mod) return;
    if (!isTeacherBypass()) {
      const dlInfo = window.TeacherStudio?.getTaskDeadlineInfo?.(mod.id);
      if (dlInfo?.hasDeadline && dlInfo.expired) {
        showAntiCheatModal(
          'HẾT HẠN NỘP BÀI (KHÔNG PHẢI BỊ KHÓA)',
          `Task ${flowLabel(mod)} đã đóng hạn nộp lúc ${dlInfo.formattedAt}. Đây là bài hết hạn nộp (không phải bị khóa chống gian lận) — em nhắn giáo viên bấm gia hạn (+1h) rồi bấm "Kiểm tra gia hạn" nhé!`,
          'expired'
        );
        return;
      }
    }

    const savedDraft = !isTeacherBypass() ? loadWsTaskExamDraft(mod.id) : null;
    const modStats = getModMasteryStats(mod);
    const canResumeSavedExam = Boolean(savedDraft && [1, 2, 3].includes(Number(savedDraft.stage)) && modStats.done >= modStats.total);

    // From Task 2+, require 4s Old-Review Speed Quiz if student has mastered cards from OTHER modules
    // (Skip Speed Quiz if student is resuming a saved in-progress Test 1/2/3 after unlock!)
    const allMods = DATA().MODULES || [];
    const modIdx = allMods.findIndex((m) => m.id === modId);
    const sqUnlocked = getSpeedUnlockMap();
    if (!isTeacherBypass() && !canResumeSavedExam && modIdx > 0 && !sqUnlocked[modId]) {
      const mmap = getMasteryMap();
      const oldPool = [];
      allMods.slice(0, modIdx).forEach((om) => {
        buildModuleCards(om).forEach((c) => {
          if (c.kind === 'vocab' && mmap[c.id]?.level === 3) oldPool.push(c);
        });
      });
      if (oldPool.length >= 4) {
        startOldReviewSpeedQuiz(modId, shuffle(oldPool).slice(0, 8));
        return;
      }
    }

    // Enter Task Flashcard Study Mode first (locked rule: learn 100% cards before Test!)
    state.activeTaskModId = mod.id;
    state.selectedModId = mod.id;
    state.cardIdx = 0;
    state.flipped = false;
    state.lastActivityAt = Date.now();
    window.TotoroUI?.enterSkillMode?.('Writing', 'flashcard');
    renderFlashcardWorkspace();
    if (canResumeSavedExam) {
      startTaskExam(mod.id);
      return;
    }
    toast(`Đã vào Task: ${flowLabel(mod)} · Học thuộc 100% thẻ để mở khóa Test!`);
  }

  function exitTaskStudyMode() {
    state.activeTaskModId = null;
    renderFlashcardWorkspace();
  }

  /* ================= 4s OLD-REVIEW SPEED QUIZ (UNLOCK TASK 2+) ================= */
  function startOldReviewSpeedQuiz(targetModId, items) {
    const allVocab = (DATA().MODULES || []).flatMap((m) => m.vocab || []);
    sqState = {
      targetModId,
      items,
      allVocab,
      idx: 0,
      correct: 0,
      timerId: null,
      deadline: 0,
      locked: false
    };
    document.getElementById('ws-sq-modal').classList.add('open');
    renderSqQuestion();
  }

  function renderSqQuestion() {
    if (!sqState) return;
    const cardEl = document.getElementById('ws-sq-card');
    if (sqState.idx >= sqState.items.length) {
      clearInterval(sqState.timerId);
      const passed = sqState.correct >= Math.ceil(sqState.items.length * 0.85);
      if (passed) {
        const map = getSpeedUnlockMap();
        map[sqState.targetModId] = true;
        saveSpeedUnlockMap(map);
      }
      cardEl.innerHTML = `
        <div class="ws-modal-head"><div class="ws-modal-title">KẾT QUẢ SPEED QUIZ ÔN TỪ CŨ</div></div>
        <div style="text-align:center;padding:18px 8px;">
          <div style="font-size:30px;font-weight:700;color:${passed ? 'var(--ok)' : 'var(--danger)'};">${sqState.correct} / ${sqState.items.length}</div>
          <p style="margin-top:8px;font-size:14px;color:var(--ink-2);">${passed ? 'Đạt chuẩn ôn bài cũ! Đã mở khóa Task mới.' : 'Cần đạt tối thiểu 85% để mở khóa Task mới.'}</p>
        </div>
        <div style="display:flex;justify-content:center;gap:10px;">
          ${passed
            ? `<button type="button" class="btn btn-primary" onclick="WritingStudio.finishSqAndOpenTask()">Vào Task ngay →</button>`
            : `<button type="button" class="btn btn-primary" onclick="WritingStudio.retrySq()">Làm lại Speed Quiz</button>
               <button type="button" class="btn" onclick="WritingStudio.closeSq()">Đóng</button>`}
        </div>
      `;
      return;
    }

    const cur = sqState.items[sqState.idx];
    const distractors = shuffle(sqState.allVocab.filter((v) => v.vi && v.vi !== cur.vi)).slice(0, 3);
    const opts = shuffle([{ text: cur.vi, ok: true }, ...distractors.map((d) => ({ text: d.vi, ok: false }))]);
    sqState.curOpts = opts;
    sqState.locked = false;
    sqState.deadline = Date.now() + SQ_PER_Q_MS;

    speakText(cur.en, 'en-US');
    cardEl.innerHTML = `
      <div class="ws-modal-head">
        <div class="ws-modal-title">SPEED QUIZ · ÔN TỪ CŨ MỞ KHÓA TASK</div>
        <div style="display:flex;gap:8px;align-items:center;">
          <span class="ws-pill">${sqState.idx + 1} / ${sqState.items.length}</span>
          <span class="ws-pill urgent" id="ws-sq-timer">${(SQ_PER_Q_MS / 1000).toFixed(1)}s</span>
        </div>
      </div>
      <div style="text-align:center;padding:18px 10px;background:var(--surface-panel);border-radius:14px;border:1px solid var(--border);">
        <div style="font-size:24px;font-weight:700;color:var(--accent);">${esc(cur.en)}</div>
      </div>
      <div class="ws-sq-grid">
        ${opts.map((o, i) => `<button type="button" class="ws-sq-opt" id="ws-sq-opt-${i}" onclick="WritingStudio.answerSq(${i})">${esc(o.text)}</button>`).join('')}
      </div>
    `;

    clearInterval(sqState.timerId);
    sqState.timerId = setInterval(() => {
      if (!sqState || sqState.locked) return;
      const rem = sqState.deadline - Date.now();
      const el = document.getElementById('ws-sq-timer');
      if (el) el.textContent = `${Math.max(0, rem / 1000).toFixed(1)}s`;
      if (rem <= 0) {
        sqState.locked = true;
        clearInterval(sqState.timerId);
        setTimeout(() => { sqState.idx++; renderSqQuestion(); }, 350);
      }
    }, 100);
  }

  function answerSq(idx) {
    if (!sqState || sqState.locked) return;
    sqState.locked = true;
    clearInterval(sqState.timerId);
    const picked = sqState.curOpts[idx];
    const btn = document.getElementById(`ws-sq-opt-${idx}`);
    if (picked?.ok) {
      sqState.correct++;
      btn?.classList.add('ok');
    } else {
      btn?.classList.add('bad');
    }
    setTimeout(() => { sqState.idx++; renderSqQuestion(); }, 350);
  }
  function finishSqAndOpenTask() {
    const tid = sqState?.targetModId;
    closeSq();
    if (tid) openTask(tid);
  }
  function retrySq() {
    if (!sqState) return;
    sqState.idx = 0;
    sqState.correct = 0;
    sqState.items = shuffle(sqState.items);
    renderSqQuestion();
  }
  function closeSq() {
    if (sqState?.timerId) clearInterval(sqState.timerId);
    sqState = null;
    document.getElementById('ws-sq-modal')?.classList.remove('open');
  }

  /* ================= 3-STAGE SEQUENTIAL TASK EXAM =================
     Stage 1: Vietnamese Idea Flow -> Write in English (Spelling + Core Collocations)
     Stage 2: Grammar Skeleton -> Write Cohesive Paragraph
     Stage 3: Real IELTS Task 2 Prompt -> Write Full Body Paragraph + Model Key Compare
     ================================================================== */
  function getModulePrompts(mod) {
    const allP = DATA().PRACTICE_PROMPTS || [];
    const ids = mod?.linkedPromptIds || [];
    const list = ids.map((id) => allP.find((p) => p.id === id)).filter(Boolean);
    if (list.length) return list;
    return allP.filter((p) => p.subtopic === mod?.subtopic).slice(0, 2);
  }

  function getTaskStageLimitSec(mod, stageNum) {
    if (stageNum === 1) return mod?.smartFlow?.mode === 'branches' ? 8 * 60 : 6 * 60;
    if (stageNum === 2) return 20 * 60;
    return 20 * 60;
  }

  function getWsTaskDraftKey(modId) {
    return `totoro_ws_task_draft_v1_${getUid()}_${modId || 'default'}`;
  }
  function loadWsTaskExamDraft(modId) {
    try {
      const raw = localStorage.getItem(getWsTaskDraftKey(modId));
      return raw ? JSON.parse(raw) : null;
    } catch (_) { return null; }
  }
  function saveWsTaskExamDraft() {
    if (!examState || !examState.mod?.id || examState.t3Finalized || isTeacherBypass()) return;
    try {
      localStorage.setItem(getWsTaskDraftKey(examState.mod.id), JSON.stringify({
        modId: examState.mod.id,
        stage: Number(examState.stage || 1),
        stageSecsLeft: Number(examState.stageSecsLeft || getTaskStageLimitSec(examState.mod, examState.stage || 1)),
        t1NodeDrafts: examState.t1NodeDrafts || {},
        t1NodeAudit: examState.t1NodeAudit || {},
        t1NodeLocked: examState.t1NodeLocked || {},
        t1NodeClauseIdx: examState.t1NodeClauseIdx || {},
        t2Paragraph: String(examState.t2Paragraph || ''),
        t2Audit: examState.t2Audit || null,
        promptIdx: Number(examState.promptIdx || 0),
        t3Body: String(examState.t3Body || ''),
        t3Audit: examState.t3Audit || null,
        t3RetriesLeft: Number(examState.t3RetriesLeft ?? 2),
        updatedAt: Date.now()
      }));
    } catch (_) {}
  }
  let wsTaskDraftDebounce = null;
  function scheduleWsTaskDraftSave() {
    if (!examState || !examState.mod?.id || examState.t3Finalized || isTeacherBypass()) return;
    clearTimeout(wsTaskDraftDebounce);
    wsTaskDraftDebounce = setTimeout(() => {
      wsTaskDraftDebounce = null;
      saveWsTaskExamDraft();
    }, 400);
  }
  function clearWsTaskExamDraft(modId) {
    clearTimeout(wsTaskDraftDebounce);
    wsTaskDraftDebounce = null;
    if (!modId) return;
    try { localStorage.removeItem(getWsTaskDraftKey(modId)); } catch (_) {}
  }

  function startTaskExam(modId) {
    ensureOverlays();
    const lock = getLockout(TASK_LOCK_KEY_BASE);
    if (lock) {
      showAntiCheatModal('TẠM KHÓA TASK WRITING', `Bạn đang bị khóa luyện tập. Toàn bộ tiến trình bài làm của bạn vẫn được giữ nguyên — mở lại sau ${fmtMmSs(lock.remainingMs / 1000)}.`, true);
      return;
    }
    const mod = getModById(modId || state.activeTaskModId || state.selectedModId);
    if (!mod) return;
    const stats = getModMasteryStats(mod);
    if (!isTeacherBypass() && stats.done < stats.total) {
      toast(`Cần thuộc đủ ${stats.total}/${stats.total} thẻ trước khi vào bài Test!`);
      return;
    }
    if (!isTeacherBypass() && B()?.syncExamLock?.(true, `Writing Task ${flowLabel(mod)}`) === false) return;

    const prompts = getModulePrompts(mod);
    const saved = !isTeacherBypass() ? loadWsTaskExamDraft(mod.id) : null;
    const restoredStage = saved && [1, 2, 3].includes(Number(saved.stage)) ? Number(saved.stage) : 1;
    const fullStageSec = getTaskStageLimitSec(mod, restoredStage);
    const savedSec = Number(saved?.stageSecsLeft || 0);
    const restoredSecsLeft = saved && savedSec > 10
      ? Math.max(savedSec, Math.min(180, fullStageSec))
      : fullStageSec;
    state.lastActivityAt = Date.now();
    examState = {
      mod,
      stage: restoredStage,
      strikes: 0,
      stageSecsLeft: restoredSecsLeft,
      // Stage 1 state (Inline Editable Smart Flow Nodes · 100% Tab-controlled)
      t1NodeDrafts: saved?.t1NodeDrafts ? { ...saved.t1NodeDrafts } : {},
      t1NodeAudit: saved?.t1NodeAudit ? { ...saved.t1NodeAudit } : {},
      t1NodeLocked: saved?.t1NodeLocked ? { ...saved.t1NodeLocked } : {},
      t1NodeClauseIdx: saved?.t1NodeClauseIdx ? { ...saved.t1NodeClauseIdx } : {},
      t1FocusedKey: null,
      // Stage 2 state (Grammar Skeleton -> Full Paragraph)
      t2Paragraph: saved?.t2Paragraph || '',
      t2Audit: saved?.t2Audit || null,
      // Stage 3 state (Real Exam Prompt -> Body Paragraph)
      prompts,
      promptIdx: saved ? Math.min(Math.max(0, prompts.length - 1), Number(saved.promptIdx || 0)) : 0,
      t3Body: saved?.t3Body || '',
      t3Audit: saved?.t3Audit || null,
      t3RetriesLeft: saved && Number.isFinite(Number(saved.t3RetriesLeft)) ? Number(saved.t3RetriesLeft) : 2,
      t3Finalized: false,
      timerId: null
    };

    document.getElementById('ws-task-exam-modal').classList.add('open');
    startStageTimer();
    renderExamModal();
    if (saved) {
      toast(`Đã khôi phục tiến trình Test ${restoredStage} của Task ${flowLabel(mod)} — tiếp tục làm bài nhé!`);
    }
  }

  function advanceTaskStage(nextStage) {
    if (!examState) return;
    examState.stage = nextStage;
    examState.stageSecsLeft = getTaskStageLimitSec(examState.mod, nextStage);
    state.lastActivityAt = Date.now();
    saveWsTaskExamDraft();
    startStageTimer();
    renderExamModal();
  }

  function startStageTimer() {
    if (!examState) return;
    clearInterval(examState.timerId);
    examState.timerId = setInterval(() => {
      if (!examState || examState.t3Finalized) return;
      if (!isTeacherBypass()) {
        examState.stageSecsLeft = Math.max(0, (examState.stageSecsLeft || 0) - 1);
        if (examState.stageSecsLeft > 0 && examState.stageSecsLeft % 5 === 0) {
          saveWsTaskExamDraft();
        }
      }
      const el = document.getElementById('ws-exam-timer');
      if (el) {
        const txtEl = el.querySelector('span');
        if (txtEl) txtEl.textContent = fmtMmSs(examState.stageSecsLeft);
        else el.textContent = fmtMmSs(examState.stageSecsLeft);
        el.classList.toggle('urgent', examState.stageSecsLeft <= 60);
      }
      if (!isTeacherBypass() && examState.stageSecsLeft <= 0) {
        clearInterval(examState.timerId);
        if (examState.stage === 3) {
          const raw = String(examState.t3Body || '').trim();
          if (raw && raw.split(/\s+/).length >= 10) {
            examState.t3RetriesLeft = 0;
            toast('Hết 20 phút — hệ thống tự động nộp và chấm đoạn Body hiện tại!');
            submitTaskTest3();
          } else {
            closeTaskExamModal(true);
            showAntiCheatModal('HẾT THỜI GIAN · TEST 3', 'Đã hết 20 phút viết đoạn Body nhưng chưa có nội dung. Hãy ôn kỹ bài và thử lại.', true);
          }
        } else {
          const stNum = examState.stage;
          closeTaskExamModal(true);
          showAntiCheatModal(`HẾT THỜI GIAN · TEST ${stNum}`, `Bạn đã hết thời gian hoàn thành Test ${stNum}. Hãy ôn lại Flow và từ vựng trước khi làm lại.`, true);
        }
      }
    }, 1000);
  }

  function renderExamModal() {
    if (!examState) return;
    const { mod, stage } = examState;
    const sents = mod.sentences || [];
    const card = document.getElementById('ws-task-exam-card');
    const canJump = isTeacherBypass();
    const clockSvg = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';

    let bodyHtml = '';
    let topActionHtml = '';

    if (stage === 1) {
      const t1Total = getFlowNodeSpecList(mod).length;
      topActionHtml = `<button type="button" class="btn btn-primary ws-t1-cta" onclick="WritingStudio.checkTaskTest1()">Kiểm tra &amp; Sang Test 2 →</button>`;
      bodyHtml = `
        <div class="ws-t1-stage-head">
          <div>
            <div class="ws-t1-stage-title">Dịch sơ đồ Flow từ Tiếng Việt sang Tiếng Anh</div>
            <div class="ws-t1-stage-sub">Gõ câu/cụm tiếng Anh vào ô bên dưới từng mắt xích — nhấn <strong>Tab</strong> hoặc <strong>Enter</strong> để chuyển nhanh sang ô tiếp theo.</div>
          </div>
          <div class="ws-t1-telemetry">
            <div class="ws-t1-stat is-accent">
              <svg class="ws-t1-ring" viewBox="0 0 18 18" aria-hidden="true">
                <circle class="ws-t1-ring-bg" cx="9" cy="9" r="7" />
                <circle class="ws-t1-ring-fg" id="ws-t1-ring-fg" cx="9" cy="9" r="7" />
              </svg>
              <strong id="ws-t1-stat-done">0/${t1Total}</strong><span>ô</span>
            </div>
            <div class="ws-t1-stat"><strong id="ws-t1-stat-words">0</strong><span>từ</span></div>
            <div class="ws-t1-stat" id="ws-t1-stat-err-wrap"><strong id="ws-t1-stat-typos">0</strong><span>lỗi</span></div>
          </div>
        </div>
        ${renderSmartFlowDiagram(mod, {
          editable: true,
          drafts: examState.t1NodeDrafts,
          audit: examState.t1NodeAudit,
          locked: examState.t1NodeLocked,
          clauseIdx: examState.t1NodeClauseIdx
        })}
        <div class="ws-t1-footer">
          <span class="ws-t1-footer-note">Tự do paraphrase hoặc biến đổi thì/dạng từ miễn diễn đạt đúng ý &amp; chuẩn chính tả tiếng Anh.</span>
          <div class="ws-t1-kb-group">
            <button type="button" class="ws-t1-kb-btn is-primary" id="ws-t1-btn-next">Ô tiếp theo <kbd>Tab</kbd></button>
            <button type="button" class="ws-t1-kb-btn" id="ws-t1-btn-prev">Lùi ô <kbd>Shift</kbd>+<kbd>Tab</kbd></button>
          </div>
        </div>
      `;
    } else if (stage === 2) {
      const rawT2 = String(examState.t2Paragraph || '');
      const wc = rawT2.trim() ? rawT2.trim().split(/\s+/).length : 0;
      const minWords = Math.max(30, sents.length * 8);
      const minNeed = Math.max(1, sents.length - 1);
      const liveRows = sents.map((s) => evaluateGrammarSentence(rawT2, s));
      const livePassed = liveRows.filter((r) => r.ok).length;
      const aud = examState.t2Audit;
      topActionHtml = `<button type="button" class="btn btn-primary ws-t1-cta" onclick="WritingStudio.checkTaskTest2()">Kiểm tra &amp; Sang Test 3 →</button>`;
      bodyHtml = `
        <div class="ws-write-2col ws-task-2col">
          <div class="ws-pane ws-task-ref-pane">
            <div class="ws-task-write-head">
              <div class="ws-col-lbl" style="margin:0;">Ý tiếng Việt &amp; Khung Grammar</div>
              <span class="ws-pill tabular ${livePassed >= minNeed ? 'ok' : ''}" id="ws-t2-gram-stat">Khớp ${livePassed}/${sents.length}</span>
            </div>
            <div class="ws-gram-skeleton-list">
              ${sents.map((s, idx) => {
                const liveR = liveRows[idx];
                const audR = aud?.rows?.[idx];
                const isOk = liveR.ok;
                const isBad = !isOk && Boolean(audR && !audR.ok);
                const cls = isOk ? 'is-ok' : (isBad ? 'is-bad' : '');
                const statusTxt = isOk
                  ? '✓ Khớp khung'
                  : (isBad ? `Thiếu: ${esc((audR.missing || liveR.missing || []).join(' / '))}` : '');
                return `
                  <div class="ws-gram-skel-item ${cls}" id="ws-t2-row-${idx}">
                    <div class="ws-gram-skel-top">
                      <span class="ws-t1-step-badge"><span class="ws-t1-step-num">${idx + 1}</span><span class="ws-t1-step-role">Câu ${idx + 1}</span></span>
                      <strong class="ws-gram-status ${isOk ? 'is-ok' : (isBad ? 'is-bad' : '')}" id="ws-t2-status-${idx}">${statusTxt}</strong>
                    </div>
                    <div class="ws-gram-skel-vi">${esc(s.vi || s.viBrief || '')}</div>
                    <div class="ws-gram-skel-formula">${esc(s.grammar || 'S + V + O')}</div>
                    ${s.grammarVi ? `<div class="ws-gram-skel-hint">${esc(s.grammarVi)}</div>` : ''}
                  </div>
                `;
              }).join('')}
            </div>
          </div>
          <div class="ws-pane ws-task-write-pane">
            <div class="ws-task-write-head">
              <div class="ws-col-lbl" style="margin:0;">Đoạn văn của bạn</div>
              <span class="ws-pill tabular ${wc >= minWords ? 'ok' : ''}" id="ws-t2-wc">${wc} / ${minWords}+ từ</span>
            </div>
            <textarea class="ws-para-editor ws-task-editor" id="ws-t2-para"
              placeholder="Viết liền mạch nguyên đoạn văn tiếng Anh gồm ${sents.length} câu (tối thiểu ${minWords} từ) bám sát ý và công thức Grammar bên trái..."
              oninput="WritingStudio.saveT2Paragraph(this.value)"
              onpaste="${!isTeacherBypass() ? "event.preventDefault(); WritingStudio.toastMsg('Không được dán bài — hãy tự gõ trực tiếp!');" : ''}">${esc(examState.t2Paragraph || '')}</textarea>
            ${(aud?.typos?.length || aud?.gramErrs?.length || (aud && wc < minWords)) ? `
              <div class="ws-chk-tags">
                ${(aud && wc < minWords) ? `<span class="ws-chk-tag miss">✕ Độ dài tối thiểu ${minWords} từ (hiện tại ${wc} từ)</span>` : ''}
                ${(aud.typos || []).map((tp) => `<span class="ws-chk-tag miss">✕ Sai chính tả: "${esc(tp)}"</span>`).join('')}
                ${(aud.gramErrs || []).map((ge) => `<span class="ws-chk-tag miss">✕ ${esc(ge)}</span>`).join('')}
              </div>
            ` : ''}
          </div>
        </div>
      `;
    } else {
      const prompts = examState.prompts || [];
      const curPrompt = prompts[examState.promptIdx] || { type: 'IELTS Writing Task 2', prompt: mod.title, bodyGuide: [], paraphrases: [] };
      const rawT3 = String(examState.t3Body || '');
      const liveT3 = evaluateT3Readiness(rawT3, mod);
      const wc = liveT3.wc;
      const aud = examState.t3Audit;
      const modelParagraph = sents.map((s) => s.enKey).join(' ');
      const cleanParas = cleanPromptParaphrases(curPrompt);
      const focusVi = mod.bodyFocusVi || `mạch lập luận của ${flowLabel(mod)}`;
      const viFlowSummary = (mod.viFlowSteps && mod.viFlowSteps.length)
        ? mod.viFlowSteps
        : (mod.smartFlow?.mode === 'branches'
          ? (mod.smartFlow.rows || []).map((r) => `${r.label}: ${(r.nodes || []).join(' → ')}`)
          : (mod.smartFlow?.stages || []).map((st) => `${st.role}: ${st.text}`));

      const renderPromptSwitcher = () => {
        if (prompts.length <= 1 || examState.t3Finalized) return '';
        if (prompts.length <= 4) {
          return `
            <div class="ws-t3-prompt-pills">
              ${prompts.map((pr, pIdx) => `
                <button type="button" class="ws-pill ws-prompt-sw ${pIdx === examState.promptIdx ? 'is-active' : ''}" onclick="WritingStudio.selectT3Prompt(${pIdx})" title="${esc(pr.prompt || '')}">Đề ${pIdx + 1}</button>
              `).join('')}
            </div>
          `;
        }
        return `
          <div class="ws-t3-prompt-bar">
            <button type="button" class="ws-t3-nav-btn" onclick="WritingStudio.stepT3Prompt(-1)" title="Đề trước" aria-label="Đề trước">‹</button>
            <select class="ws-t3-prompt-select" onchange="WritingStudio.selectT3Prompt(Number(this.value))" aria-label="Chọn đề thi thật">
              ${prompts.map((pr, pIdx) => {
                const snippet = String(pr.prompt || '').trim();
                const shortTxt = snippet.length > 56 ? `${snippet.slice(0, 56)}…` : snippet;
                return `<option value="${pIdx}" ${pIdx === examState.promptIdx ? 'selected' : ''}>Đề ${pIdx + 1}/${prompts.length} · ${esc(pr.type || 'Task 2')} — ${esc(shortTxt)}</option>`;
              }).join('')}
            </select>
            <button type="button" class="ws-t3-nav-btn" onclick="WritingStudio.stepT3Prompt(1)" title="Đề tiếp theo" aria-label="Đề tiếp theo">›</button>
          </div>
        `;
      };

      const t3ErrCount = liveT3.typos.length + liveT3.gramErrs.length;

      topActionHtml = !examState.t3Finalized
        ? `<button type="button" class="btn btn-primary ws-t1-cta" onclick="WritingStudio.submitTaskTest3()">${aud ? `Nộp lại · Còn ${examState.t3RetriesLeft} lượt` : 'Nộp đoạn Body & Chấm bài'}</button>`
        : `
          ${curPrompt.id ? `
            <button type="button" class="btn btn-primary ws-t1-cta" onclick="WritingStudio.launchPracticeFromTask('${esc(curPrompt.id)}', 'practice')">Viết bài hoàn chỉnh →</button>
            <button type="button" class="btn" onclick="WritingStudio.launchPracticeFromTask('${esc(curPrompt.id)}', 'exam')">Thi thật 40p</button>
          ` : ''}
          <button type="button" class="btn" onclick="WritingStudio.closeTaskExamModal(true)">Hoàn tất Task ✓</button>
        `;

      bodyHtml = `
        <div class="ws-write-2col ws-task-2col">
          <div class="ws-pane ws-task-ref-pane">
            <div class="ws-task-write-head">
              <div class="ws-col-lbl" style="margin:0;">Đề thi thật IELTS Task 2</div>
              ${prompts.length > 1 ? `<span class="ws-pill tabular">Đề ${examState.promptIdx + 1}/${prompts.length}</span>` : ''}
            </div>
            ${renderPromptSwitcher()}
            <div class="ws-prompt-box ws-task-prompt-card">
              <span class="ws-type-pill">${esc(curPrompt.type || 'Task 2')}</span>
              <div class="ws-prompt-q">${esc(curPrompt.prompt)}</div>
              <div class="ws-task-focus-note">
                <strong>Trọng tâm đoạn Body:</strong> Viết 01 đoạn Body từ 90–140 từ giải quyết phần <strong>${esc(focusVi)}</strong> bằng mạch lập luận vừa học.
              </div>
            </div>
            ${!examState.t3Finalized ? `
              <div class="ws-t3-check-card" id="ws-t3-checklist">
                <div class="ws-t3-check-title">Tiêu chí đạt chuẩn nộp bài</div>
                <div class="ws-t3-check-list">
                  <div class="ws-t3-check-row ${liveT3.lenOk ? 'is-ok' : ''}" id="ws-t3-ck-len">
                    <span class="ws-t3-ck-dot">${liveT3.lenOk ? '✓' : '1'}</span>
                    <span class="ws-t3-ck-lbl">Độ dài đoạn Body</span>
                    <strong class="ws-t3-ck-val tabular">${wc} / 85+ từ</strong>
                  </div>
                  <div class="ws-t3-check-row ${liveT3.vocabOk ? 'is-ok' : ''}" id="ws-t3-ck-vocab">
                    <span class="ws-t3-ck-dot">${liveT3.vocabOk ? '✓' : '2'}</span>
                    <span class="ws-t3-ck-lbl">Từ vựng học thuật của bài</span>
                    <strong class="ws-t3-ck-val tabular">${liveT3.vocabHits} / ${liveT3.vocabNeed}+ cụm</strong>
                  </div>
                  <div class="ws-t3-check-row ${liveT3.gramOk ? 'is-ok' : ''}" id="ws-t3-ck-gram">
                    <span class="ws-t3-ck-dot">${liveT3.gramOk ? '✓' : '3'}</span>
                    <span class="ws-t3-ck-lbl">Cấu trúc Grammar của bài</span>
                    <strong class="ws-t3-ck-val tabular">${liveT3.gramHits} / ${liveT3.gramNeed}+ mẫu</strong>
                  </div>
                  <div class="ws-t3-check-row ${wc >= 10 && liveT3.cleanOk ? 'is-ok' : (t3ErrCount > 0 ? 'is-bad' : '')}" id="ws-t3-ck-clean">
                    <span class="ws-t3-ck-dot">${wc >= 10 && liveT3.cleanOk ? '✓' : (t3ErrCount > 0 ? '!' : '4')}</span>
                    <span class="ws-t3-ck-lbl">Chính tả &amp; Ngữ pháp cơ bản</span>
                    <strong class="ws-t3-ck-val">${t3ErrCount > 0 ? `${t3ErrCount} lỗi` : (wc >= 10 ? 'Sạch lỗi' : 'Đang chờ')}</strong>
                  </div>
                </div>
              </div>
              ${viFlowSummary.length ? `
                <details class="ws-t3-flow-details">
                  <summary>Xem lại mạch Flow tiếng Việt (không lộ tiếng Anh)</summary>
                  <ol class="ws-t3-flow-ol">
                    ${viFlowSummary.map((step) => `<li>${esc(step)}</li>`).join('')}
                  </ol>
                </details>
              ` : ''}
            ` : ''}
          </div>

          <div class="ws-pane ws-task-write-pane">
            <div class="ws-task-write-head">
              <div class="ws-col-lbl" style="margin:0;">Đoạn Body của bạn</div>
              <span class="ws-pill tabular ${wc >= 85 ? 'ok' : ''}" id="ws-t3-wc">${wc} / 85+ từ</span>
            </div>
            <textarea class="ws-para-editor ws-task-editor ${examState.t3Finalized ? 'is-submitted' : ''}" id="ws-t3-body" ${examState.t3Finalized ? 'readonly' : ''}
              placeholder="Mở đoạn paraphrase đề bài → Triển khai nhân quả theo Flow → Từ vựng và cấu trúc học thuật..."
              oninput="WritingStudio.saveT3Body(this.value)"
              onpaste="${!isTeacherBypass() ? "event.preventDefault(); WritingStudio.toastMsg('Không được dán bài — hãy tự viết như thi thật!');" : ''}">${esc(examState.t3Body || '')}</textarea>

            ${aud && !examState.t3Finalized ? `
              <div class="ws-chk-tags">
                ${(aud.typos || []).map((tp) => `<span class="ws-chk-tag miss">✕ Sai chính tả: "${esc(tp)}"</span>`).join('')}
                ${(aud.gramErrs || []).map((ge) => `<span class="ws-chk-tag miss">✕ ${esc(ge)}</span>`).join('')}
                ${!aud.lenOk ? '<span class="ws-chk-tag miss">✕ Đoạn Body cần tối thiểu 85 từ</span>' : ''}
                ${!aud.vocabOk ? `<span class="ws-chk-tag miss">✕ Hãy vận dụng ít nhất ${liveT3.vocabNeed} cụm từ học thuật của bài (hiện khớp ${aud.vocabHits ?? liveT3.vocabHits})</span>` : ''}
                ${!aud.gramOk ? `<span class="ws-chk-tag miss">✕ Hãy vận dụng ít nhất ${liveT3.gramNeed} cấu trúc Grammar của bài (hiện khớp ${aud.gramHits ?? liveT3.gramHits})</span>` : ''}
              </div>
            ` : ''}

            ${examState.t3Finalized ? `
              <div class="ws-key-box">
                ${examState.t3Grading
                  ? (window.IeltsGrader?.renderLoadingHtml('Giám khảo IELTS AI đang chấm 4 tiêu chí TR / CC / LR / GRA & soi lỗi câu...') || '<div style="font-size:13px;font-weight:700;color:var(--accent);">Đang chấm chuẩn IELTS...</div>')
                  : (safeRenderExaminerReportHtml(examState.t3Report, { title: 'Kết quả chấm Đoạn Body · Chuẩn IELTS' })
                    || `
                      <div style="font-size:14.5px;font-weight:800;color:var(--ok);">Chấm điểm Đoạn Body: Band ${Number(examState.finalBand || 7.5).toFixed(1)}</div>
                      <div class="ws-criteria-grid">
                        <div class="ws-crit-cell"><div class="ws-crit-lbl">Task Response</div><div class="ws-crit-val">${Number(aud?.tr || 7.5).toFixed(1)}</div></div>
                        <div class="ws-crit-cell"><div class="ws-crit-lbl">Coherence &amp; Flow</div><div class="ws-crit-val">${Number(aud?.cc || 7.5).toFixed(1)}</div></div>
                        <div class="ws-crit-cell"><div class="ws-crit-lbl">Lexical &amp; Spelling</div><div class="ws-crit-val">${Number(aud?.lr || 7.5).toFixed(1)}</div></div>
                        <div class="ws-crit-cell"><div class="ws-crit-lbl">Grammar Range</div><div class="ws-crit-val">${Number(aud?.gra || 7.5).toFixed(1)}</div></div>
                      </div>
                    `)}
                <div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border);">
                  <div style="font-size:12px;font-weight:800;text-transform:uppercase;color:var(--accent);margin-bottom:5px;">Đoạn Body Mẫu Band 8.5+ · Giáo Trình Gốc</div>
                  <p style="font-size:13.8px;line-height:1.68;color:var(--ink);text-align:left;">${esc(modelParagraph)}</p>
                </div>
                ${curPrompt.bodyGuide?.length ? `
                  <div style="margin-top:8px;font-size:12.5px;line-height:1.55;color:var(--ink-2);">
                    <strong>Gợi ý ráp vào đề thi này:</strong><br>${curPrompt.bodyGuide.map((g) => `• ${esc(g)}`).join('<br>')}
                  </div>
                ` : ''}
                ${cleanParas.length ? `
                  <div style="margin-top:6px;font-size:12.5px;line-height:1.55;color:var(--ink-2);">
                    <strong>Paraphrase đề thi:</strong> ${cleanParas.slice(0, 4).map(esc).join(' · ')}
                  </div>
                ` : ''}
              </div>
            ` : ''}
          </div>
        </div>
      `;
    }

    const stepItems = [
      { n: 1, lbl: 'Flow VI → EN' },
      { n: 2, lbl: 'Khung Grammar' },
      { n: 3, lbl: 'Viết Body Đề Thật' }
    ];
    const stepperHtml = stepItems.map((st, idx) => {
      const cls = stage === st.n ? 'active' : (stage > st.n ? 'done' : '');
      const numDisp = stage > st.n ? '✓' : String(st.n);
      const clickAttr = canJump ? `onclick="WritingStudio.teacherJumpExam(${st.n})" title="Chuyển nhanh sang Test ${st.n}"` : '';
      const tag = canJump ? 'button' : 'span';
      const sep = idx > 0 ? `<span class="ws-stepper-line ${stage >= st.n ? 'is-lit' : ''}" aria-hidden="true"></span>` : '';
      return `${sep}<${tag} ${canJump ? 'type="button"' : ''} class="ws-step-pill is-v2 ${cls} ${canJump ? 'is-clickable' : ''}" ${clickAttr}><span class="ws-step-dot">${numDisp}</span><span>${st.lbl}</span></${tag}>`;
    }).join('');

    card.innerHTML = `
      <div class="ws-modal-head ws-task-topbar">
        <div class="ws-task-topbar-left">
          <button type="button" class="ws-task-back-btn" onclick="WritingStudio.requestExitTaskExam()" title="Thoát bài tập">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
            <span>Thoát</span>
          </button>
          <div class="ws-modal-title">${esc(flowLabel(mod))}</div>
        </div>
        <div class="ws-step-pills is-stepper">${stepperHtml}</div>
        <div class="ws-task-topbar-right" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span class="ws-pill ws-timer-chip tabular ${examState.stageSecsLeft <= 60 ? 'urgent' : ''}" id="ws-exam-timer">${clockSvg}<span>${fmtMmSs(examState.stageSecsLeft)}</span></span>
          ${topActionHtml}
        </div>
      </div>
      ${bodyHtml}
    `;
    if (stage === 1) bindT1InlineFlow();
    else if (stage === 2) setTimeout(() => document.getElementById('ws-t2-para')?.focus(), 40);
    else if (stage === 3 && !examState.t3Finalized) setTimeout(() => document.getElementById('ws-t3-body')?.focus(), 40);
  }

  function teacherJumpExam(stageNum) {
    if (!examState || !isTeacherBypass()) return;
    advanceTaskStage(stageNum);
  }

  /* Stage 1 Handlers: Clean 2-Zone Cue-Above-Input Flow + Live Spelling Check */
  function saveT1NodeDraft(nodeKey, val) {
    if (examState) examState.t1NodeDrafts[nodeKey] = val;
  }

  function getFlowNodeSpecList(mod) {
    const sf = mod?.smartFlow;
    const list = [];
    if (!sf) return list;
    if (sf.mode === 'branches') {
      (sf.rows || []).forEach((row, rIdx) => {
        (row.nodes || []).forEach((nd, cIdx) => {
          list.push({
            key: `${rIdx}_${cIdx}`,
            cue: nd,
            keys: sf.nodeKeys?.[rIdx]?.[cIdx] || []
          });
        });
      });
    } else {
      (sf.stages || []).forEach((st, sIdx) => {
        list.push({
          key: `s_${sIdx}`,
          cue: st.text || '',
          keys: sf.nodeKeys?.[sIdx] || []
        });
      });
    }
    return list;
  }

  function detectLiveNodeTypos(rawText, targetPhrases, isFocused) {
    const raw = String(rawText || '');
    if (!raw.trim()) return [];
    const tokens = raw.match(/[A-Za-z'-]+/g) || [];
    const endsWithSpaceOrPunct = /[\s.,;:!?)]$/.test(raw);
    const completedText = (isFocused && !endsWithSpaceOrPunct && tokens.length > 0)
      ? raw.replace(/[A-Za-z'-]+$/, '')
      : raw;
    if (!completedText.trim()) return [];
    const typos = detectSpellingTypos(completedText, targetPhrases);
    const compWords = completedText.match(/[A-Za-z'-]+/g) || [];
    compWords.forEach((w) => {
      const lw = w.toLowerCase();
      if (COMMON_IELTS_TYPOS.has(lw) && !typos.some((t) => t.toLowerCase() === lw)) typos.push(w);
    });
    return typos;
  }

  function bindT1InlineFlow() {
    if (!examState || examState.stage !== 1) return;
    const mod = examState.mod;
    const specs = getFlowNodeSpecList(mod);
    const specMap = {};
    specs.forEach((s) => { specMap[s.key] = s; });
    const allPhrases = (mod.vocab || []).map((v) => v.en);
    const card = document.getElementById('ws-task-exam-card');
    if (!card) return;

    const entries = [];
    const typoByNode = {};

    const autoGrow = (ta) => {
      ta.style.height = 'auto';
      ta.style.height = `${Math.max(38, ta.scrollHeight)}px`;
    };

    const updateTelemetry = () => {
      let doneCnt = 0;
      let wordCnt = 0;
      let typoCnt = 0;
      entries.forEach((en) => {
        const val = en.ta.value.trim();
        const wc = val ? val.split(/\s+/).length : 0;
        wordCnt += wc;
        const locked = Boolean(examState.t1NodeLocked[en.key]);
        const nodeTypos = typoByNode[en.key] || 0;
        const isBad = en.cell.classList.contains('is-bad');
        if (locked || (wc >= 2 && nodeTypos === 0 && !isBad)) doneCnt++;
        typoCnt += nodeTypos;
      });
      const total = entries.length || 1;
      const doneEl = document.getElementById('ws-t1-stat-done');
      const wordEl = document.getElementById('ws-t1-stat-words');
      const typoEl = document.getElementById('ws-t1-stat-typos');
      const errWrap = document.getElementById('ws-t1-stat-err-wrap');
      const ringFg = document.getElementById('ws-t1-ring-fg');
      if (doneEl) doneEl.textContent = `${doneCnt}/${entries.length}`;
      if (wordEl) wordEl.textContent = String(wordCnt);
      if (typoEl) typoEl.textContent = String(typoCnt);
      if (errWrap) errWrap.classList.toggle('is-err', typoCnt > 0);
      if (ringFg) ringFg.style.strokeDashoffset = (44 * (1 - doneCnt / total)).toFixed(2);
    };

    const syncEntry = (en, isTypingEvent) => {
      if (!examState) return;
      const val = en.ta.value;
      examState.t1NodeDrafts[en.key] = val;
      if (isTypingEvent) {
        state.lastActivityAt = Date.now();
        scheduleWsTaskDraftSave();
      }
      autoGrow(en.ta);
      const locked = Boolean(examState.t1NodeLocked[en.key]);
      const typos = detectLiveNodeTypos(val, en.targetPhrases, en.focused);
      typoByNode[en.key] = typos.length;

      if (en.typoBar) {
        en.typoBar.innerHTML = typos.length
          ? `<span class="ws-t1-typo-chip">Sai chính tả: ${typos.map((t) => `"${esc(t)}"`).join(', ')}</span>`
          : '';
      }

      const wc = val.trim() ? val.trim().split(/\s+/).length : 0;
      const isBad = en.cell.classList.contains('is-bad');
      const isDone = locked || (wc >= 2 && typos.length === 0 && !isBad);
      en.cell.classList.toggle('is-done', isDone);
      if (en.arrowAfter) en.arrowAfter.classList.toggle('is-lit', isDone);

      updateTelemetry();
    };

    const stepFocusedNode = (dir) => {
      const idx = entries.findIndex((e) => e.key === examState.t1FocusedKey);
      const curIdx = idx >= 0 ? idx : 0;
      let nextIdx = curIdx + dir;
      while (nextIdx >= 0 && nextIdx < entries.length && entries[nextIdx].ta.readOnly) {
        nextIdx += dir;
      }
      if (nextIdx >= 0 && nextIdx < entries.length) {
        entries[nextIdx].ta.focus();
      }
    };

    card.querySelectorAll('.ws-t1-cell[data-t1-key]').forEach((cell) => {
      const key = cell.getAttribute('data-t1-key');
      const spec = specMap[key] || { cue: '', keys: [] };
      const ta = cell.querySelector('.ws-t1-input');
      const typoBar = cell.querySelector('.ws-t1-typo-bar');
      if (!ta) return;

      const entry = {
        key,
        cell,
        ta,
        typoBar,
        targetPhrases: [...(spec.keys || []), ...allPhrases],
        arrowAfter: card.querySelector(`.ws-t1-arrow[data-t1-arrow-after="${key}"]`),
        focused: false
      };
      entries.push(entry);

      cell.addEventListener('mousedown', (e) => {
        if (e.target !== ta && !ta.readOnly) {
          e.preventDefault();
          ta.focus();
        }
      });
      ta.addEventListener('focus', () => {
        entry.focused = true;
        examState.t1FocusedKey = key;
        cell.classList.add('is-focused');
        syncEntry(entry, false);
      });
      ta.addEventListener('blur', () => {
        entry.focused = false;
        cell.classList.remove('is-focused');
        syncEntry(entry, false);
      });
      ta.addEventListener('input', () => {
        if (examState.t1NodeAudit && examState.t1NodeAudit[key] && !examState.t1NodeAudit[key].pass) {
          cell.classList.remove('is-bad');
          const errEl = cell.querySelector('.ws-sf-node-err');
          if (errEl) errEl.remove();
        }
        syncEntry(entry, true);
      });
      ta.addEventListener('keydown', (e) => {
        if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
          e.preventDefault();
          examState.t1FocusedKey = key;
          stepFocusedNode(e.key === 'Tab' && e.shiftKey ? -1 : 1);
        }
      });
    });

    const btnNext = document.getElementById('ws-t1-btn-next');
    const btnPrev = document.getElementById('ws-t1-btn-prev');
    if (btnNext) btnNext.addEventListener('mousedown', (e) => { e.preventDefault(); stepFocusedNode(1); });
    if (btnPrev) btnPrev.addEventListener('mousedown', (e) => { e.preventDefault(); stepFocusedNode(-1); });

    entries.forEach((en) => syncEntry(en, false));

    // Auto-focus first unlocked or failed node so student sees immediately where to type
    const focusTarget = entries.find((en) => en.cell.classList.contains('is-bad') && !en.ta.readOnly)
      || entries.find((en) => !en.ta.readOnly && !en.ta.value.trim())
      || entries.find((en) => !en.ta.readOnly);
    if (focusTarget) {
      setTimeout(() => {
        if (examState && examState.stage === 1) focusTarget.ta.focus();
      }, 45);
    }
  }

  function checkTaskTest1() {
    if (!examState) return;
    const mod = examState.mod;
    const nodes = getFlowNodeSpecList(mod);
    const allPhrases = (mod.vocab || []).map((v) => v.en).filter(Boolean);
    const paraPhrases = (mod.paraphrases || []).flatMap((p) => (p.items || []).map((it) => it.en)).filter(Boolean);
    const modLexPool = [...allPhrases, ...paraPhrases];
    const allDraftVals = nodes.map((n) => String(examState.t1NodeDrafts[n.key] || '').trim());

    if (isTeacherBypass() && allDraftVals.every((v) => !v)) {
      advanceTaskStage(2);
      return;
    }

    const auditMap = {};
    let allPass = true;
    nodes.forEach((n) => {
      const raw = String(examState.t1NodeDrafts[n.key] || '').trim();
      const flex = normFlexText(raw);
      const words = (raw.match(/[A-Za-z'-]+/g) || []);
      const contentWords = words.filter((w) => w.length >= 3 && !TRIVIAL_STOPWORDS.has(w.toLowerCase()));
      if (!raw) {
        auditMap[n.key] = { pass: false, msg: '✕ Chưa gõ tiếng Anh' };
        allPass = false;
        return;
      }
      const typos = detectSpellingTypos(raw, [...n.keys, ...modLexPool]);
      words.forEach((w) => {
        const lw = w.toLowerCase();
        if (COMMON_IELTS_TYPOS.has(lw) && !typos.some((t) => t.toLowerCase() === lw)) typos.push(w);
      });
      if (typos.length > 0) {
        auditMap[n.key] = { pass: false, msg: `✕ Sai chính tả: ${typos.map((t) => `"${t}"`).join(', ')}` };
        allPass = false;
        return;
      }
      const meaningfulKeys = (n.keys || []).filter((k) => {
        const ck = normFlexText(k);
        return ck && (ck.includes(' ') || (ck.length >= 3 && !TRIVIAL_STOPWORDS.has(ck)));
      });
      const keyPool = meaningfulKeys.length ? meaningfulKeys : (n.keys || []);
      const directKeyHit = keyPool.some((k) => tokenMatchesInText(flex, k));
      const vocabHit = modLexPool.some((ph) => vocabHitsInText(raw, ph));
      const validShortClause = contentWords.length >= 2 && (directKeyHit || vocabHit);
      const validParaphraseClause = contentWords.length >= 4 && detectIeltsGrammarErrors(raw.charAt(0).toUpperCase() + raw.slice(1)).length === 0;
      if (!validShortClause && !validParaphraseClause) {
        auditMap[n.key] = { pass: false, msg: '✕ Diễn đạt rõ ý mắt xích này bằng từ khóa tiếng Anh của bài' };
        allPass = false;
        return;
      }
      examState.t1NodeLocked[n.key] = true;
      examState.t1NodeClauseIdx[n.key] = 99;
      auditMap[n.key] = { pass: true, msg: '' };
    });

    examState.t1NodeAudit = auditMap;
    saveWsTaskExamDraft();
    if (allPass) {
      toast('Diễn đạt toàn bộ sơ đồ Flow sang Tiếng Anh chuẩn xác! Mở khóa Test 2.');
      setTimeout(() => {
        if (!examState) return;
        advanceTaskStage(2);
      }, 450);
    } else {
      renderExamModal();
      toast('Một số ô trong sơ đồ còn thiếu hoặc sai chính tả (báo đỏ) — hãy sửa lại ngay trong ô đó!');
    }
  }

  /* Stage 2 Handlers: Grammar Skeleton -> Cohesive Paragraph */
  function updateT2LiveUI(val) {
    if (!examState || examState.stage !== 2) return;
    const raw = String(val || '');
    const sents = examState.mod.sentences || [];
    const wc = raw.trim() ? raw.trim().split(/\s+/).length : 0;
    const minWords = Math.max(30, sents.length * 8);
    const minNeed = Math.max(1, sents.length - 1);

    const wcEl = document.getElementById('ws-t2-wc');
    if (wcEl) {
      wcEl.textContent = `${wc} / ${minWords}+ từ`;
      wcEl.classList.toggle('ok', wc >= minWords);
    }

    let passed = 0;
    sents.forEach((s, idx) => {
      const res = evaluateGrammarSentence(raw, s);
      if (res.ok) passed++;
      const rowEl = document.getElementById(`ws-t2-row-${idx}`);
      const stEl = document.getElementById(`ws-t2-status-${idx}`);
      if (rowEl) {
        rowEl.classList.toggle('is-ok', res.ok);
        if (res.ok) rowEl.classList.remove('is-bad');
      }
      if (stEl) {
        if (res.ok) {
          stEl.className = 'ws-gram-status is-ok';
          stEl.textContent = '✓ Khớp khung';
        } else if (!rowEl?.classList.contains('is-bad')) {
          stEl.className = 'ws-gram-status';
          stEl.textContent = '';
        }
      }
    });

    const statEl = document.getElementById('ws-t2-gram-stat');
    if (statEl) {
      statEl.textContent = `Khớp ${passed}/${sents.length}`;
      statEl.classList.toggle('ok', passed >= minNeed);
    }
  }

  function saveT2Paragraph(val) {
    if (!examState) return;
    examState.t2Paragraph = val;
    state.lastActivityAt = Date.now();
    scheduleWsTaskDraftSave();
    updateT2LiveUI(val);
  }

  function checkTaskTest2() {
    if (!examState) return;
    const raw = String(examState.t2Paragraph || '').trim();
    if (isTeacherBypass() && !raw) {
      advanceTaskStage(3);
      return;
    }
    const sents = examState.mod.sentences || [];
    const allPhrases = (examState.mod.vocab || []).map((v) => v.en);
    const typos = detectSpellingTypos(raw, allPhrases);
    const words = (raw.match(/[A-Za-z'-]+/g) || []);
    words.forEach((w) => {
      const lw = w.toLowerCase();
      if (COMMON_IELTS_TYPOS.has(lw) && !typos.some((t) => t.toLowerCase() === lw)) typos.push(w);
    });
    const gramErrs = detectIeltsGrammarErrors(raw);

    const rows = sents.map((s) => evaluateGrammarSentence(raw, s));
    const passedRows = rows.filter((r) => r.ok).length;
    const minNeed = Math.max(1, sents.length - 1);
    const minWords = Math.max(30, sents.length * 8);
    const wc = raw ? raw.split(/\s+/).length : 0;
    examState.t2Audit = { rows, typos, gramErrs };
    saveWsTaskExamDraft();

    if (wc >= minWords && passedRows >= minNeed && typos.length === 0 && gramErrs.length === 0) {
      toast('Đoạn văn bám sát Khung Grammar & chuẩn chính tả! Mở khóa Test 3 Đề thi thật.');
      setTimeout(() => {
        if (!examState) return;
        advanceTaskStage(3);
      }, 550);
    } else {
      renderExamModal();
      if (typos.length > 0) toast(`Phát hiện từ gõ sai chính tả (${typos.join(', ')}) — hãy sửa lại!`);
      else if (gramErrs.length > 0) toast(`Còn lỗi ngữ pháp: ${gramErrs[0]}`);
      else if (wc < minWords) toast(`Đoạn văn cần tối thiểu ${minWords} từ (hiện tại ${wc} từ).`);
      else toast(`Hãy vận dụng ít nhất ${minNeed}/${sents.length} công thức trong Khung Grammar bên trái (hiện khớp ${passedRows}).`);
    }
  }

  /* Stage 3 Handlers: Real Exam Prompt -> Full Body Paragraph */
  function selectT3Prompt(idx) {
    if (!examState || examState.t3Finalized) return;
    const total = (examState.prompts || []).length;
    if (!total) return;
    examState.promptIdx = ((idx % total) + total) % total;
    saveWsTaskExamDraft();
    renderExamModal();
  }

  function stepT3Prompt(delta) {
    if (!examState || examState.t3Finalized) return;
    selectT3Prompt((examState.promptIdx || 0) + delta);
  }

  function updateT3LiveChecklist(rawVal) {
    if (!examState || examState.stage !== 3 || examState.t3Finalized) return;
    const r = evaluateT3Readiness(rawVal, examState.mod);
    const wcEl = document.getElementById('ws-t3-wc');
    if (wcEl) {
      wcEl.textContent = `${r.wc} / 85+ từ`;
      wcEl.classList.toggle('ok', r.lenOk);
    }
    const setRow = (id, ok, bad, dotTxt, valTxt) => {
      const row = document.getElementById(id);
      if (!row) return;
      row.classList.toggle('is-ok', Boolean(ok));
      row.classList.toggle('is-bad', Boolean(bad));
      const dot = row.querySelector('.ws-t3-ck-dot');
      const val = row.querySelector('.ws-t3-ck-val');
      if (dot) dot.textContent = dotTxt;
      if (val) val.textContent = valTxt;
    };
    setRow('ws-t3-ck-len', r.lenOk, false, r.lenOk ? '✓' : '1', `${r.wc} / 85+ từ`);
    setRow('ws-t3-ck-vocab', r.vocabOk, false, r.vocabOk ? '✓' : '2', `${r.vocabHits} / ${r.vocabNeed}+ cụm`);
    setRow('ws-t3-ck-gram', r.gramOk, false, r.gramOk ? '✓' : '3', `${r.gramHits} / ${r.gramNeed}+ mẫu`);
    const errCnt = r.typos.length + r.gramErrs.length;
    setRow(
      'ws-t3-ck-clean',
      r.wc >= 10 && r.cleanOk,
      errCnt > 0,
      r.wc >= 10 && r.cleanOk ? '✓' : (errCnt > 0 ? '!' : '4'),
      errCnt > 0 ? `${errCnt} lỗi` : (r.wc >= 10 ? 'Sạch lỗi' : 'Đang chờ')
    );
  }

  function saveT3Body(val) {
    if (!examState) return;
    examState.t3Body = val;
    state.lastActivityAt = Date.now();
    scheduleWsTaskDraftSave();
    updateT3LiveChecklist(val);
  }

  async function submitTaskTest3() {
    if (!examState || examState.t3Finalized) return;
    const raw = String(examState.t3Body || '').trim();
    const mod = examState.mod;
    const sents = mod.sentences || [];
    const allPhrases = (mod.vocab || []).map((v) => v.en);
    const allGram = sents.map((s) => s.grammar || '').filter(Boolean);

    const live = evaluateT3Readiness(raw, mod);
    const { wc, typos, gramErrs, lenOk, vocabOk, gramOk, vocabHits, gramHits } = live;

    examState.t3Audit = { typos, gramErrs, lenOk, vocabOk, gramOk, vocabHits, gramHits, tr: 6.0, cc: 6.0, lr: 6.0, gra: 6.0 };

    const allPass = lenOk && vocabOk && gramOk && typos.length === 0 && gramErrs.length === 0;
    if (!allPass && examState.t3RetriesLeft > 0 && !isTeacherBypass()) {
      examState.t3RetriesLeft--;
      saveWsTaskExamDraft();
      renderExamModal();
      if (typos.length > 0) toast(`Còn lỗi chính tả ("${typos[0]}") — hãy sửa lại (còn ${examState.t3RetriesLeft + 1} lượt)!`);
      else if (gramErrs.length > 0) toast(`Còn lỗi ngữ pháp: ${gramErrs[0]}`);
      else toast(`Đoạn Body chưa đủ chuẩn (xem bảng Tiêu chí bên trái) — hãy hoàn thiện thêm!`);
      return;
    }

    const activeExamRef = examState;
    examState.t3Finalized = true;
    examState.t3Grading = !(isTeacherBypass() && !raw);
    clearInterval(examState.timerId);
    B()?.syncExamLock?.(false);

    if (isTeacherBypass() && !raw) {
      examState.finalBand = 8.5;
      examState.t3Audit = { typos: [], gramErrs: [], lenOk: true, vocabOk: true, gramOk: true, tr: 8.5, cc: 8.5, lr: 8.5, gra: 8.5 };
      const prog = getTaskProgMap();
      prog[mod.id] = { status: 'completed', score: sents.length, total: sents.length, band: 8.5, completedAt: Date.now() };
      saveTaskProgMap(prog);
      renderExamModal();
      return;
    }

    renderExamModal();

    const prompts = getModulePrompts(mod);
    const curPrompt = prompts[examState.promptIdx] || prompts[0] || { prompt: mod.title, type: 'Task 2' };
    const focusVi = mod.bodyFocusVi || mod.title || '';

    let report = null;
    try {
      if (window.IeltsGrader?.gradeWriting) {
        report = await window.IeltsGrader.gradeWriting({
          mode: 'body',
          essayType: curPrompt.type || 'Task 2',
          bodyFocusVi: focusVi,
          prompt: curPrompt.prompt || mod.title || '',
          curriculumContext: `${mod.enFlow || ''}\nTarget phrases: ${allPhrases.slice(0, 12).join(', ')}`,
          curriculumKeywords: allPhrases.join(' '),
          targetVocab: allPhrases,
          targetGrammar: allGram,
          text: raw,
        });
      }
    } catch (err) {
      console.warn('[WritingStudio] Test 3 IELTS grader error:', err);
    }

    if (!examState || examState !== activeExamRef) return;

    const band = report ? report.overall : (wc >= 85 ? 6.0 : 5.0);
    examState.t3Grading = false;
    examState.t3Report = report;
    examState.finalBand = band;
    examState.t3Audit = {
      typos, gramErrs, lenOk, vocabOk, gramOk, vocabHits, gramHits,
      tr: report?.criteria?.tr?.band ?? band,
      cc: report?.criteria?.cc?.band ?? band,
      lr: report?.criteria?.lr?.band ?? band,
      gra: report?.criteria?.gra?.band ?? band,
    };

    const prog = getTaskProgMap();
    prog[mod.id] = {
      status: 'completed',
      score: vocabHits + gramHits,
      total: sents.length,
      band,
      criteria: report ? {
        tr: report.criteria.tr.band,
        cc: report.criteria.cc.band,
        lr: report.criteria.lr.band,
        gra: report.criteria.gra.band,
      } : null,
      completedAt: Date.now()
    };
    saveTaskProgMap(prog);
    clearWsTaskExamDraft(mod.id);
    renderExamModal();
    toast(`Hoàn thành Task ${flowLabel(mod)} · Band ${band.toFixed(1)}! Đã mở nhận xét Giám khảo & Đoạn Body Mẫu.`);
  }

  function requestExitTaskExam() {
    if (!examState) return;
    if (isTeacherBypass() || examState.t3Finalized) {
      closeTaskExamModal(true);
      return;
    }
    showAntiCheatModal(
      'CẢNH BÁO THOÁT GIỮA CHỪNG',
      'Bạn đang làm bài Test Task Writing. Nếu thoát lúc này, Task sẽ tạm khóa 30 phút — toàn bộ tiến trình và nội dung bài làm của bạn vẫn được giữ nguyên để làm tiếp sau khi mở khóa.',
      false,
      () => {
        saveWsTaskExamDraft();
        setLockout(TASK_LOCK_KEY_BASE, 'Thoát bài Test Task giữa chừng');
        closeTaskExamModal(true);
      }
    );
  }

  function closeTaskExamModal(silent) {
    if (examState && !examState.t3Finalized) saveWsTaskExamDraft();
    if (examState?.timerId) clearInterval(examState.timerId);
    examState = null;
    document.getElementById('ws-task-exam-modal')?.classList.remove('open');
    B()?.syncExamLock?.(false);
    if (silent) {
      state.activeTaskModId = null;
      const tabsEl = document.getElementById('inline-task-suites');
      const gridEl = document.getElementById('inline-tasks-grid');
      if (document.documentElement.getAttribute('data-skill') === 'writing') {
        renderTaskHub(tabsEl, gridEl);
        renderFlashcardWorkspace();
      }
    }
  }

  /* ================= TASK 1 ACADEMIC VISUAL RENDERER (REAL CAMBRIDGE CHARTS + SVG FALLBACK) ================= */
  function renderTask1VisualHtml(p, isThumb = false) {
    if (!p) return '';
    const cls = isThumb ? 'wt1-vis is-thumb' : 'wt1-vis is-full';

    if (p.imageUrl) {
      return `<div class="${cls} wt1-img-wrap"><img src="${esc(p.imageUrl)}" alt="${esc(p.title || 'Cambridge IELTS Writing Task 1 Chart')}" class="wt1-real-img" loading="${isThumb ? 'lazy' : 'eager'}" decoding="async"/></div>`;
    }
    if (!p.chartData) return '';
    const d = p.chartData;

    if (p.chartType === 'line') {
      const W = 520, H = 248, padL = 44, padR = 24, padT = 22, padB = 36;
      const plotW = W - padL - padR, plotH = H - padT - padB;
      const yMax = d.yMax || 100, yStep = d.yStep || 20;
      const labels = d.labels || [];
      const xAt = (i) => padL + (labels.length > 1 ? (i / (labels.length - 1)) * plotW : plotW / 2);
      const yAt = (v) => padT + plotH - (Math.max(0, Math.min(yMax, v)) / yMax) * plotH;

      let gridSvg = '';
      for (let y = 0; y <= yMax; y += yStep / 2) {
        const py = yAt(y).toFixed(1);
        const isMajor = y % yStep === 0;
        gridSvg += `<line x1="${padL}" y1="${py}" x2="${W - padR}" y2="${py}" class="${isMajor ? 'wt1-grid-line' : 'wt1-grid-minor'}"/>`;
        if (isMajor) gridSvg += `<text x="${padL - 7}" y="${Number(py) + 3.5}" text-anchor="end" class="wt1-axis-txt">${y}${esc(d.unit || '')}</text>`;
      }
      gridSvg += `<line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" class="wt1-axis-line"/>`;
      gridSvg += `<line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" class="wt1-axis-line"/>`;
      const xLabelsSvg = labels.map((lb, i) => `<text x="${xAt(i).toFixed(1)}" y="${H - 12}" text-anchor="middle" class="wt1-axis-txt">${esc(lb)}</text>`).join('');
      const linesSvg = (d.series || []).map((s) => {
        const pts = s.values.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join(' ');
        const dots = s.values.map((v, i) => {
          const cx = xAt(i).toFixed(1), cy = yAt(v).toFixed(1);
          const tip = `${s.name} (${labels[i]}): ${v}${d.unit || ''}`;
          return `<circle cx="${cx}" cy="${cy}" r="${isThumb ? 3 : 4.2}" fill="${s.color}" stroke="#ffffff" stroke-width="1.4"><title>${esc(tip)}</title></circle>${!isThumb && i === s.values.length - 1 ? `<text x="${Number(cx) + 4}" y="${Number(cy) - 6}" text-anchor="middle" class="wt1-val-txt" fill="${s.color}">${v}%</text>` : ''}`;
        }).join('');
        return `<polyline fill="none" stroke="${s.color}" stroke-width="${isThumb ? 2.4 : 2.8}" stroke-linecap="round" stroke-linejoin="round" points="${pts}"/>${dots}`;
      }).join('');
      const legendHtml = `<div class="wt1-legend">${(d.series || []).map((s) => `<span class="wt1-leg-item"><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>`;
      return `<div class="${cls}"><svg viewBox="0 0 ${W} ${H}" class="wt1-svg" role="img" aria-label="${esc(p.title)}">${gridSvg}${xLabelsSvg}${linesSvg}</svg>${legendHtml}</div>`;
    }

    if (p.chartType === 'bar') {
      const W = 520, H = 248, padL = 42, padR = 16, padT = 22, padB = 36;
      const plotW = W - padL - padR, plotH = H - padT - padB;
      const yMax = d.yMax || 80, yStep = d.yStep || 20;
      const cats = d.categories || [];
      const series = d.series || [];
      const yAt = (v) => padT + plotH - (Math.max(0, Math.min(yMax, v)) / yMax) * plotH;

      let gridSvg = '';
      for (let y = 0; y <= yMax; y += yStep / 2) {
        const py = yAt(y).toFixed(1);
        const isMajor = y % yStep === 0;
        gridSvg += `<line x1="${padL}" y1="${py}" x2="${W - padR}" y2="${py}" class="${isMajor ? 'wt1-grid-line' : 'wt1-grid-minor'}"/>`;
        if (isMajor) gridSvg += `<text x="${padL - 7}" y="${Number(py) + 3.5}" text-anchor="end" class="wt1-axis-txt">${y}%</text>`;
      }
      gridSvg += `<line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" class="wt1-axis-line"/>`;
      gridSvg += `<line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" class="wt1-axis-line"/>`;
      const grpW = plotW / Math.max(1, cats.length);
      const barW = Math.min(22, (grpW - 18) / Math.max(1, series.length));
      const barsSvg = cats.map((cat, ci) => {
        const grpCenter = padL + ci * grpW + grpW / 2;
        const startX = grpCenter - (series.length * barW + (series.length - 1) * 3) / 2;
        const rects = series.map((s, si) => {
          const val = s.values[ci] || 0;
          const x = startX + si * (barW + 3);
          const y = yAt(val);
          const h = Math.max(2, padT + plotH - y);
          const tip = `${cat} — ${s.name}: ${val}%`;
          return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="${s.color}"><title>${esc(tip)}</title></rect>${!isThumb ? `<text x="${(x + barW / 2).toFixed(1)}" y="${(y - 4).toFixed(1)}" text-anchor="middle" class="wt1-val-txt">${val}%</text>` : ''}`;
        }).join('');
        return `${rects}<text x="${grpCenter.toFixed(1)}" y="${H - 12}" text-anchor="middle" class="wt1-axis-txt">${esc(cat)}</text>`;
      }).join('');
      const legendHtml = `<div class="wt1-legend">${series.map((s) => `<span class="wt1-leg-item"><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>`;
      return `<div class="${cls}"><svg viewBox="0 0 ${W} ${H}" class="wt1-svg" role="img" aria-label="${esc(p.title)}">${gridSvg}${barsSvg}</svg>${legendHtml}</div>`;
    }

    if (p.chartType === 'pie') {
      const pies = d.pies || [];
      const makePie = (pie, cx, cy, r) => {
        let acc = -Math.PI / 2;
        const total = pie.slices.reduce((a, b) => a + b.value, 0) || 100;
        const paths = pie.slices.map((sl) => {
          const ang = (sl.value / total) * Math.PI * 2;
          const x1 = cx + r * Math.cos(acc), y1 = cy + r * Math.sin(acc);
          const x2 = cx + r * Math.cos(acc + ang), y2 = cy + r * Math.sin(acc + ang);
          const mid = acc + ang / 2;
          const radPos = sl.value >= 9 ? r * 0.68 : r * 0.78;
          const lx = cx + radPos * Math.cos(mid), ly = cy + radPos * Math.sin(mid);
          const large = ang > Math.PI ? 1 : 0;
          acc += ang;
          const tip = `${pie.title} — ${sl.label}: ${sl.value}%`;
          return `<path d="M${cx},${cy} L${x1.toFixed(1)},${y1.toFixed(1)} A${r},${r} 0 ${large},1 ${x2.toFixed(1)},${y2.toFixed(1)} Z" fill="${sl.color}" stroke="#ffffff" stroke-width="1.5"><title>${esc(tip)}</title></path>${!isThumb ? `<text x="${lx.toFixed(1)}" y="${(ly + 3.5).toFixed(1)}" text-anchor="middle" fill="#ffffff" font-size="${sl.value >= 9 ? '10.5' : '9'}" font-weight="800">${sl.value}%</text>` : ''}`;
        }).join('');
        return `${paths}<circle cx="${cx}" cy="${cy}" r="${(r * 0.34).toFixed(1)}" class="wt1-pie-hole"/><text x="${cx}" y="${cy + 4}" text-anchor="middle" class="wt1-pie-yr">${esc(pie.title)}</text>`;
      };
      const svgBody = pies.map((pie, idx) => makePie(pie, idx === 0 ? 130 : 370, 108, 86)).join('');
      const legendSlices = pies[0]?.slices || [];
      const legendHtml = `<div class="wt1-legend">${legendSlices.map((sl) => `<span class="wt1-leg-item"><i style="background:${sl.color}"></i>${esc(sl.label)}</span>`).join('')}</div>`;
      return `<div class="${cls}"><svg viewBox="0 0 500 212" class="wt1-svg" role="img" aria-label="${esc(p.title)}">${svgBody}</svg>${legendHtml}</div>`;
    }

    if (p.chartType === 'table') {
      const rows = isThumb ? (d.rows || []).slice(0, 4) : (d.rows || []);
      return `
        <div class="${cls} wt1-table-wrap">
          <table class="wt1-table">
            <thead><tr>${(d.headers || []).map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
            <tbody>${rows.map((r) => `<tr>${r.map((cell, ci) => `<td class="${ci === 0 ? 'is-lead' : 'tabular'}">${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody>
          </table>
        </div>
      `;
    }

    if (p.chartType === 'process') {
      const steps = d.steps || [];
      const coords = [
        { x: 16, y: 16 }, { x: 186, y: 16 }, { x: 356, y: 16 },
        { x: 356, y: 112 }, { x: 186, y: 112 }, { x: 16, y: 112 }
      ];
      const boxesSvg = steps.slice(0, 6).map((st, idx) => {
        const c = coords[idx];
        const detailTxt = String(st.detail || '').trim();
        const words = detailTxt ? detailTxt.split(/\s+/) : [];
        let line1 = '';
        let line2 = '';
        const halfLen = detailTxt.length / 2;
        words.forEach((w) => {
          if (!line2 && (line1.length === 0 || (line1.length + w.length + 1) <= Math.min(25, Math.max(21, halfLen + 2)))) {
            line1 = line1 ? `${line1} ${w}` : w;
          } else {
            line2 = line2 ? `${line2} ${w}` : w;
          }
        });
        return `
          <g>
            <rect x="${c.x}" y="${c.y}" width="148" height="66" rx="10" class="wt1-proc-rect"/>
            <circle cx="${c.x + 17}" cy="${c.y + 18}" r="10" fill="#2F663D"/>
            <text x="${c.x + 17}" y="${c.y + 21.5}" text-anchor="middle" fill="#ffffff" font-size="10.5" font-weight="800">${st.num}</text>
            <text x="${c.x + 33}" y="${c.y + 21.5}" class="wt1-proc-title-svg">${esc(st.title)}</text>
            <text x="${c.x + 10}" y="${c.y + 41}" class="wt1-proc-sub-svg">${esc(line1)}</text>
            <text x="${c.x + 10}" y="${c.y + 54}" class="wt1-proc-sub-svg">${esc(line2)}</text>
          </g>
        `;
      }).join('');
      const arrowsSvg = `
        <defs><marker id="wt1Arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,1 L9,5 L0,9 Z" fill="#2F663D"/></marker></defs>
        <line x1="166" y1="49" x2="183" y2="49" stroke="#2F663D" stroke-width="2" marker-end="url(#wt1Arr)"/>
        <line x1="336" y1="49" x2="353" y2="49" stroke="#2F663D" stroke-width="2" marker-end="url(#wt1Arr)"/>
        <line x1="430" y1="84" x2="430" y2="109" stroke="#2F663D" stroke-width="2" marker-end="url(#wt1Arr)"/>
        <line x1="354" y1="145" x2="337" y2="145" stroke="#2F663D" stroke-width="2" marker-end="url(#wt1Arr)"/>
        <line x1="184" y1="145" x2="167" y2="145" stroke="#2F663D" stroke-width="2" marker-end="url(#wt1Arr)"/>
        <path d="M 90 110 L 90 86" stroke="#2F663D" stroke-width="1.8" stroke-dasharray="4 3" marker-end="url(#wt1Arr)"/>
      `;
      return `
        <div class="${cls} wt1-proc-wrap">
          <svg viewBox="0 0 520 194" class="wt1-svg" role="img" aria-label="${esc(p.title)}">${arrowsSvg}${boxesSvg}</svg>
          ${!isThumb && d.cycleNote ? `<div class="wt1-proc-note">↻ ${esc(d.cycleNote)}</div>` : ''}
        </div>
      `;
    }

    if (p.chartType === 'map') {
      const isCampus = d.theme === 'campus';
      const topFill = isCampus ? '#DCEAD6' : '#DCEBF6';
      const topTxtColor = isCampus ? '#3D613C' : '#4C6F8C';
      const topLbl = d.topBackdropLabel || 'NORTH SEA';
      const drawMap = (zones, yr, road) => `
        <div class="wt1-map-box">
          <div class="wt1-map-yr">${esc(yr)} <span class="wt1-compass">N ↑ · S ↓ · W ← · E →</span></div>
          <svg viewBox="0 0 280 156" class="wt1-svg">
            <rect x="0" y="0" width="280" height="66" fill="${topFill}"/>
            <text x="140" y="15" text-anchor="middle" font-size="8.2" font-weight="700" fill="${topTxtColor}" letter-spacing="1.1">${esc(topLbl)}</text>
            <path d="M0,66 Q35,61 70,66 T140,66 T210,66 T280,66 L280,156 L0,156 Z" fill="#F4F1E8"/>
            <rect x="0" y="128" width="280" height="20" fill="#D5D2C8"/>
            <text x="140" y="141" text-anchor="middle" font-size="8.2" font-weight="700" fill="#3D3A34">${esc(road)}</text>
            ${(zones || []).map((z) => `
              <rect x="${z.x}" y="${z.y}" width="${z.w}" height="${z.h}" rx="5" fill="${z.fill}" stroke="${z.stroke}" stroke-width="1.35"/>
              <text x="${z.x + z.w / 2}" y="${z.y + z.h / 2 + 2.8}" text-anchor="middle" font-size="7.7" font-weight="700" fill="#1F2420">${esc(z.label)}</text>
            `).join('')}
          </svg>
        </div>
      `;
      return `<div class="${cls} wt1-map-pair">${drawMap(d.beforeZones, d.beforeYear, d.roadBefore)}${drawMap(d.afterZones, d.afterYear, d.roadAfter)}</div>`;
    }

    if (p.chartType === 'mixed') {
      // Left Panel: Grouped Bar Chart
      const BW = 276, BH = 210, bPadL = 38, bPadR = 10, bPadT = 18, bPadB = 30;
      const bPlotW = BW - bPadL - bPadR, bPlotH = BH - bPadT - bPadB;
      const bYMax = d.leftYMax || 3500, bYStep = d.leftYStep || 700;
      const cats = d.categories || [];
      const bSeries = d.barSeries || [];
      const bYAt = (v) => bPadT + bPlotH - (Math.max(0, Math.min(bYMax, v)) / bYMax) * bPlotH;
      let bGrid = '';
      for (let y = 0; y <= bYMax; y += bYStep) {
        const py = bYAt(y).toFixed(1);
        bGrid += `<line x1="${bPadL}" y1="${py}" x2="${BW - bPadR}" y2="${py}" class="wt1-grid-line"/>`;
        bGrid += `<text x="${bPadL - 5}" y="${Number(py) + 3}" text-anchor="end" class="wt1-axis-txt">${y}</text>`;
      }
      bGrid += `<line x1="${bPadL}" y1="${bPadT}" x2="${bPadL}" y2="${bPadT + bPlotH}" class="wt1-axis-line"/>`;
      bGrid += `<line x1="${bPadL}" y1="${bPadT + bPlotH}" x2="${BW - bPadR}" y2="${bPadT + bPlotH}" class="wt1-axis-line"/>`;
      const grpW = bPlotW / Math.max(1, cats.length);
      const barW = Math.min(13, (grpW - 10) / Math.max(1, bSeries.length));
      const bBars = cats.map((cat, ci) => {
        const center = bPadL + ci * grpW + grpW / 2;
        const startX = center - (bSeries.length * barW + (bSeries.length - 1) * 2) / 2;
        const rects = bSeries.map((s, si) => {
          const val = s.values[ci] || 0;
          const x = startX + si * (barW + 2);
          const y = bYAt(val);
          const h = Math.max(2, bPadT + bPlotH - y);
          return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${s.color}"><title>${esc(`${cat} — ${s.name}: ${val}`)}</title></rect>`;
        }).join('');
        return `${rects}<text x="${center.toFixed(1)}" y="${BH - 10}" text-anchor="middle" class="wt1-axis-txt">${esc(cat)}</text>`;
      }).join('');
      const bLegend = `<div class="wt1-legend">${bSeries.map((s) => `<span class="wt1-leg-item"><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>`;

      // Right Panel: Trend Line Graph
      const LW = 244, LH = 210, lPadL = 32, lPadR = 18, lPadT = 18, lPadB = 30;
      const lPlotW = LW - lPadL - lPadR, lPlotH = LH - lPadT - lPadB;
      const lYMax = d.rightYMax || 10, lYStep = d.rightYStep || 2;
      const lbls = d.labels || cats;
      const lXAt = (i) => lPadL + (lbls.length > 1 ? (i / (lbls.length - 1)) * lPlotW : lPlotW / 2);
      const lYAt = (v) => lPadT + lPlotH - (Math.max(0, Math.min(lYMax, v)) / lYMax) * lPlotH;
      let lGrid = '';
      for (let y = 0; y <= lYMax; y += lYStep) {
        const py = lYAt(y).toFixed(1);
        lGrid += `<line x1="${lPadL}" y1="${py}" x2="${LW - lPadR}" y2="${py}" class="wt1-grid-line"/>`;
        lGrid += `<text x="${lPadL - 5}" y="${Number(py) + 3}" text-anchor="end" class="wt1-axis-txt">${y}${esc(d.rightUnit || '')}</text>`;
      }
      lGrid += `<line x1="${lPadL}" y1="${lPadT}" x2="${lPadL}" y2="${lPadT + lPlotH}" class="wt1-axis-line"/>`;
      lGrid += `<line x1="${lPadL}" y1="${lPadT + lPlotH}" x2="${LW - lPadR}" y2="${lPadT + lPlotH}" class="wt1-axis-line"/>`;
      const lXLbls = lbls.map((lb, i) => `<text x="${lXAt(i).toFixed(1)}" y="${LH - 10}" text-anchor="middle" class="wt1-axis-txt">${esc(lb)}</text>`).join('');
      const lLines = (d.lineSeries || []).map((s) => {
        const pts = s.values.map((v, i) => `${lXAt(i).toFixed(1)},${lYAt(v).toFixed(1)}`).join(' ');
        const dots = s.values.map((v, i) => {
          const cx = lXAt(i).toFixed(1), cy = lYAt(v).toFixed(1);
          return `<circle cx="${cx}" cy="${cy}" r="${isThumb ? 3 : 4}" fill="${s.color}" stroke="#ffffff" stroke-width="1.3"><title>${esc(`${s.name} (${lbls[i]}): ${v}${d.rightUnit || ''}`)}</title></circle>${!isThumb ? `<text x="${cx}" y="${Number(cy) - 7}" text-anchor="middle" class="wt1-val-txt" fill="${s.color}">${v}${esc(d.rightUnit || '')}</text>` : ''}`;
        }).join('');
        return `<polyline fill="none" stroke="${s.color}" stroke-width="${isThumb ? 2.4 : 2.8}" stroke-linecap="round" stroke-linejoin="round" points="${pts}"/>${dots}`;
      }).join('');
      const lLegend = `<div class="wt1-legend">${(d.lineSeries || []).map((s) => `<span class="wt1-leg-item"><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>`;

      return `
        <div class="${cls} wt1-mixed-pair">
          <div class="wt1-mixed-panel">
            <div class="wt1-mixed-ttl">${esc(d.leftTitle || 'Chart 1')}</div>
            <svg viewBox="0 0 ${BW} ${BH}" class="wt1-svg" role="img" aria-label="${esc(d.leftTitle || p.title)}">${bGrid}${bBars}</svg>
            ${bLegend}
          </div>
          <div class="wt1-mixed-panel">
            <div class="wt1-mixed-ttl">${esc(d.rightTitle || 'Chart 2')}</div>
            <svg viewBox="0 0 ${LW} ${LH}" class="wt1-svg" role="img" aria-label="${esc(d.rightTitle || p.title)}">${lGrid}${lXLbls}${lLines}</svg>
            ${lLegend}
          </div>
        </div>
      `;
    }
    return '';
  }

  /* ================= CUSTOM PROMPT (TỰ NHẬP ĐỀ NGOÀI TASK 1 & 2) ================= */
  const CUSTOM_PROMPTS_KEY_BASE = 'totoro_writing_custom_prompts_v1_';
  const CUSTOM_T2_TYPES = ['Opinion', 'Discussion', 'Advantages & Disadvantages', 'Problem & Solution', 'Two-Part Question'];
  const CUSTOM_T1_TYPES = ['Line Graph', 'Bar Chart', 'Pie Chart', 'Table', 'Process', 'Map', 'Mixed Chart'];

  let customModalState = {
    isTask1: false,
    type: 'Opinion',
    title: '',
    prompt: '',
    imageUrl: '',
    imageMime: '',
    imageName: ''
  };
  let customPasteBound = false;

  function getCustomPrompts() {
    const arr = readJson(`${CUSTOM_PROMPTS_KEY_BASE}${getUid()}`, []);
    return Array.isArray(arr) ? arr : [];
  }

  function saveCustomPromptsList(arr) {
    const clean = (Array.isArray(arr) ? arr : []).slice(0, 12);
    try {
      localStorage.setItem(`${CUSTOM_PROMPTS_KEY_BASE}${getUid()}`, JSON.stringify(clean));
    } catch (_) {
      // If quota exceeded due to large chart images, trim oldest entries and retry
      try {
        localStorage.setItem(`${CUSTOM_PROMPTS_KEY_BASE}${getUid()}`, JSON.stringify(clean.slice(0, 4)));
      } catch (__) {}
    }
  }

  function findCustomPromptById(id) {
    if (!id) return null;
    return getCustomPrompts().find((x) => x && x.id === id) || null;
  }

  function compressChartImageFile(file) {
    return new Promise((resolve, reject) => {
      if (!file || !String(file.type || '').startsWith('image/')) {
        reject(new Error('Vui lòng chọn đúng file ảnh (.png, .jpg, .webp).'));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Không đọc được file ảnh.'));
      reader.onload = () => {
        const rawUrl = String(reader.result || '');
        const img = new Image();
        img.onerror = () => resolve({ dataUrl: rawUrl, mime: file.type || 'image/png' });
        img.onload = () => {
          try {
            const maxDim = 1280;
            let w = img.naturalWidth || img.width || 800;
            let h = img.naturalHeight || img.height || 600;
            if (w > maxDim || h > maxDim) {
              const scale = maxDim / Math.max(w, h);
              w = Math.round(w * scale);
              h = Math.round(h * scale);
            }
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            let dataUrl = canvas.toDataURL('image/jpeg', 0.86);
            let mime = 'image/jpeg';
            if (dataUrl.length > 1100000) {
              dataUrl = canvas.toDataURL('image/jpeg', 0.72);
            }
            resolve({ dataUrl, mime });
          } catch (_) {
            resolve({ dataUrl: rawUrl, mime: file.type || 'image/png' });
          }
        };
        img.src = rawUrl;
      };
      reader.readAsDataURL(file);
    });
  }

  function ensureCustomPromptModal() {
    let ov = document.getElementById('ws-custom-prompt-modal');
    if (ov) return ov;
    ov = document.createElement('div');
    ov.id = 'ws-custom-prompt-modal';
    ov.className = 'modal-overlay';
    ov.style.cssText = 'position:fixed;inset:0;z-index:10060;background:rgba(18,24,20,0.52);backdrop-filter:blur(4px);display:none;align-items:center;justify-content:center;padding:16px;';
    ov.onclick = (e) => { if (e.target === ov) closeCustomPromptModal(); };
    ov.innerHTML = `<div class="modal-card" id="ws-custom-prompt-card" style="max-width:680px;width:100%;max-height:92vh;overflow-y:auto;background:var(--surface,#fffdf8);border:1px solid var(--border);border-radius:18px;padding:20px 22px;box-shadow:0 24px 60px rgba(0,0,0,0.28);" onclick="event.stopPropagation()"></div>`;
    document.body.appendChild(ov);

    if (!customPasteBound) {
      customPasteBound = true;
      document.addEventListener('paste', (e) => {
        const modal = document.getElementById('ws-custom-prompt-modal');
        if (!modal || modal.style.display === 'none') return;
        const items = e.clipboardData?.items || [];
        for (let i = 0; i < items.length; i++) {
          if (items[i].type && items[i].type.startsWith('image/')) {
            const file = items[i].getAsFile();
            if (file) {
              e.preventDefault();
              if (!customModalState.isTask1) {
                customModalState.isTask1 = true;
                customModalState.type = CUSTOM_T1_TYPES[0];
              }
              handleCustomChartFile(file, 'Ảnh dán từ Clipboard');
              break;
            }
          }
        }
      });
    }
    return ov;
  }

  function renderCustomPromptModalBody() {
    const card = document.getElementById('ws-custom-prompt-card');
    if (!card) return;
    const isT1 = Boolean(customModalState.isTask1);
    const types = isT1 ? CUSTOM_T1_TYPES : CUSTOM_T2_TYPES;
    if (!types.includes(customModalState.type)) customModalState.type = types[0];
    const recent = getCustomPrompts().slice(0, 5);

    card.innerHTML = `
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:14px;">
        <div>
          <div style="font-size:17px;font-weight:800;color:var(--ink);">Tự nhập đề Writing ngoài</div>
          <div style="font-size:12.5px;color:var(--ink-2);margin-top:2px;">Dán đề bất kỳ (Task 1 có hỗ trợ <strong>Ctrl + V dán ảnh biểu đồ</strong> cho AI Vision chấm chuẩn số liệu).</div>
        </div>
        <button type="button" class="btn" style="padding:5px 10px;font-size:12px;" onclick="WritingStudio.closeCustomPromptModal()" aria-label="Đóng">✕</button>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:14px;">
        <button type="button" class="btn ${!isT1 ? 'btn-primary' : ''}" style="padding:9px 12px;font-size:13px;font-weight:700;" onclick="WritingStudio.setCustomPromptTask(false)">Task 2 · Bài luận (40p · 250+ từ)</button>
        <button type="button" class="btn ${isT1 ? 'btn-primary' : ''}" style="padding:9px 12px;font-size:13px;font-weight:700;" onclick="WritingStudio.setCustomPromptTask(true)">Task 1 · Biểu đồ / Map (20p · 150+ từ)</button>
      </div>

      <div style="margin-bottom:12px;">
        <div style="font-size:12px;font-weight:700;color:var(--ink-2);margin-bottom:6px;">Dạng đề</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;">
          ${types.map((tp) => `
            <button type="button" class="ws-pill ${customModalState.type === tp ? 'ok' : ''}" style="cursor:pointer;border:1px solid ${customModalState.type === tp ? 'var(--accent)' : 'var(--border)'};font-weight:${customModalState.type === tp ? '800' : '600'};" onclick="WritingStudio.setCustomPromptType('${esc(tp)}')">${esc(tp)}</button>
          `).join('')}
        </div>
      </div>

      <div style="margin-bottom:12px;">
        <label for="ws-cp-prompt" style="display:block;font-size:12px;font-weight:700;color:var(--ink-2);margin-bottom:5px;">Nội dung đề bài tiếng Anh *</label>
        <textarea id="ws-cp-prompt" rows="4" style="width:100%;padding:10px 12px;border-radius:11px;border:1px solid var(--border-strong,var(--border));background:var(--bg-soft,var(--surface));color:var(--ink);font-size:13.5px;line-height:1.55;resize:vertical;" placeholder="${isT1 ? 'VD: The chart below shows the percentage of households in owned and rented accommodation in England and Wales between 1918 and 2011. Summarise the information...' : 'VD: Some people think that governments should invest more in public transport than building new roads. To what extent do you agree or disagree?'}" oninput="WritingStudio.updateCustomPromptField('prompt', this.value)">${esc(customModalState.prompt)}</textarea>
      </div>

      ${isT1 ? `
        <div style="margin-bottom:14px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
            <span style="font-size:12px;font-weight:700;color:var(--ink-2);">Ảnh biểu đồ / bản đồ / quy trình (Khuyên đính kèm để AI Vision chấm TA chính xác)</span>
            ${customModalState.imageUrl ? `<button type="button" class="btn" style="padding:3px 9px;font-size:11.5px;" onclick="WritingStudio.clearCustomChartImage()">Xóa ảnh</button>` : ''}
          </div>
          ${customModalState.imageUrl ? `
            <div style="border:1px solid var(--border);border-radius:12px;padding:10px;background:var(--bg-soft,#f6f4ee);text-align:center;">
              <img src="${esc(customModalState.imageUrl)}" alt="Biểu đồ tự tải lên" style="max-width:100%;max-height:220px;border-radius:8px;display:block;margin:0 auto;object-fit:contain;" />
              <div style="font-size:11.5px;color:var(--accent);font-weight:700;margin-top:6px;">✓ Đã gắn ảnh (${esc(customModalState.imageName || 'Biểu đồ Task 1')}) — sẵn sàng chấm bằng Gemini Vision</div>
            </div>
          ` : `
            <label for="ws-cp-file" id="ws-cp-dropzone" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;padding:16px 14px;border:1.8px dashed var(--border-strong,#b9b4a8);border-radius:12px;background:var(--bg-soft,rgba(0,0,0,0.02));cursor:pointer;text-align:center;" ondragover="event.preventDefault();" ondrop="event.preventDefault(); if(event.dataTransfer?.files?.[0]) WritingStudio.handleCustomChartFile(event.dataTransfer.files[0]);">
              <span style="font-size:13px;font-weight:700;color:var(--ink);">📷 Chọn ảnh biểu đồ hoặc bấm <strong>Ctrl + V</strong> để dán ảnh chụp màn hình</span>
              <span style="font-size:11.5px;color:var(--ink-3);">Hỗ trợ PNG, JPG, WEBP · Tự nén gọn để chấm nhanh bằng AI Vision</span>
              <input id="ws-cp-file" type="file" accept="image/*" style="display:none;" onchange="if(this.files?.[0]) WritingStudio.handleCustomChartFile(this.files[0]);" />
            </label>
          `}
        </div>
      ` : ''}

      <div style="display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap;padding-top:10px;border-top:1px solid var(--border);">
        <button type="button" class="btn" style="padding:9px 14px;font-size:13px;" onclick="WritingStudio.closeCustomPromptModal()">Hủy</button>
        <button type="button" class="btn" style="padding:9px 14px;font-size:13px;font-weight:700;" onclick="WritingStudio.launchCustomPrompt('practice')">Vào Luyện tập</button>
        <button type="button" class="btn btn-primary" style="padding:9px 16px;font-size:13px;font-weight:700;" onclick="WritingStudio.launchCustomPrompt('exam')">Thi thật (${isT1 ? '20p' : '40p'}) →</button>
      </div>

      ${recent.length ? `
        <div style="margin-top:14px;padding-top:12px;border-top:1px dashed var(--border);">
          <div style="font-size:12px;font-weight:750;color:var(--ink-2);margin-bottom:8px;">Đề tự nhập gần đây (${recent.length})</div>
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${recent.map((cp) => `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;border-radius:10px;border:1px solid var(--border);background:var(--bg-soft,rgba(0,0,0,0.02));">
                <div style="min-width:0;flex:1;">
                  <span class="ws-pill ${cp.isTask1 ? 'info' : ''}" style="font-size:10.5px;padding:2px 7px;">${cp.isTask1 ? 'Task 1' : 'Task 2'} · ${esc(cp.type)}</span>
                  <div style="font-size:12.5px;font-weight:650;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:3px;">${esc(cp.prompt)}</div>
                </div>
                <div style="display:flex;gap:5px;flex-shrink:0;">
                  <button type="button" class="btn" style="padding:4px 8px;font-size:11.5px;" onclick="WritingStudio.closeCustomPromptModal(); WritingStudio.startPracticePrompt('${esc(cp.id)}', 'practice')">Luyện</button>
                  <button type="button" class="btn btn-primary" style="padding:4px 8px;font-size:11.5px;" onclick="WritingStudio.closeCustomPromptModal(); WritingStudio.startPracticePrompt('${esc(cp.id)}', 'exam')">Thi</button>
                  <button type="button" class="btn" style="padding:4px 7px;font-size:11.5px;" onclick="WritingStudio.deleteCustomPrompt('${esc(cp.id)}')" title="Xóa đề này">✕</button>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}
    `;
  }

  function openCustomPromptModal(defaultTask1 = false) {
    customModalState = {
      isTask1: Boolean(defaultTask1),
      type: defaultTask1 ? CUSTOM_T1_TYPES[0] : CUSTOM_T2_TYPES[0],
      title: '',
      prompt: '',
      imageUrl: '',
      imageMime: '',
      imageName: ''
    };
    const ov = ensureCustomPromptModal();
    renderCustomPromptModalBody();
    ov.style.display = 'flex';
    setTimeout(() => document.getElementById('ws-cp-prompt')?.focus(), 50);
  }

  function closeCustomPromptModal() {
    const ov = document.getElementById('ws-custom-prompt-modal');
    if (ov) ov.style.display = 'none';
  }

  function setCustomPromptTask(isT1) {
    customModalState.isTask1 = Boolean(isT1);
    customModalState.type = isT1 ? CUSTOM_T1_TYPES[0] : CUSTOM_T2_TYPES[0];
    renderCustomPromptModalBody();
  }

  function setCustomPromptType(tp) {
    customModalState.type = String(tp || '');
    renderCustomPromptModalBody();
  }

  function updateCustomPromptField(field, val) {
    customModalState[field] = String(val || '');
  }

  async function handleCustomChartFile(file, labelOverride = '') {
    try {
      const { dataUrl, mime } = await compressChartImageFile(file);
      customModalState.imageUrl = dataUrl;
      customModalState.imageMime = mime;
      customModalState.imageName = labelOverride || file.name || 'Biểu đồ Task 1';
      renderCustomPromptModalBody();
      toast('Đã gắn ảnh biểu đồ Task 1 (hỗ trợ AI Vision chấm số liệu).');
    } catch (err) {
      toast(err?.message || 'Không thể tải ảnh biểu đồ.');
    }
  }

  function clearCustomChartImage() {
    customModalState.imageUrl = '';
    customModalState.imageMime = '';
    customModalState.imageName = '';
    renderCustomPromptModalBody();
  }

  function deleteCustomPrompt(id) {
    const next = getCustomPrompts().filter((x) => x && x.id !== id);
    saveCustomPromptsList(next);
    renderCustomPromptModalBody();
    renderPracticeHub();
  }

  function launchCustomPrompt(mode) {
    const rawPrompt = String(document.getElementById('ws-cp-prompt')?.value ?? customModalState.prompt ?? '').trim();
    if (rawPrompt.length < 15) {
      toast('Vui lòng dán nội dung đề bài tiếng Anh (tối thiểu 15 ký tự).');
      document.getElementById('ws-cp-prompt')?.focus();
      return;
    }
    const isT1 = Boolean(customModalState.isTask1);
    const id = `custom_${isT1 ? 't1' : 't2'}_${Date.now().toString(36)}`;
    const shortTitle = rawPrompt.length > 72 ? `${rawPrompt.slice(0, 70).replace(/\s+\S*$/, '')}…` : rawPrompt;
    const item = {
      id,
      isCustom: true,
      isTask1: isT1,
      source: 'Đề tự nhập',
      type: customModalState.type || (isT1 ? 'Bar Chart' : 'Opinion'),
      title: shortTitle,
      topic: 'Đề tự nhập',
      prompt: rawPrompt,
      imageUrl: isT1 ? (customModalState.imageUrl || '') : '',
      imageMime: isT1 ? (customModalState.imageMime || '') : '',
      createdAt: Date.now()
    };
    const existing = getCustomPrompts().filter((x) => x && x.prompt !== rawPrompt);
    existing.unshift(item);
    saveCustomPromptsList(existing);
    closeCustomPromptModal();
    renderPracticeHub();
    startPracticePrompt(item.id, mode || 'practice');
  }

  function openTask1ChartZoom(promptId) {
    ensureOverlays();
    const p = (DATA_T1().TASK1_PROMPTS || []).find((x) => x.id === promptId) || findCustomPromptById(promptId);
    const modal = document.getElementById('ws-chart-zoom-modal');
    const body = document.getElementById('ws-chart-zoom-body');
    if (!p || !modal || !body) return;
    body.innerHTML = `
      <div class="ws-modal-head" style="margin-bottom:10px;">
        <div>
          <div class="ws-modal-title">${p.source ? `${esc(p.source)} · ` : ''}${esc(p.type)} · ${esc(p.title)}</div>
          <div style="font-size:12.5px;color:var(--ink-2);margin-top:2px;">${esc(p.prompt)}</div>
        </div>
        <button type="button" class="btn" style="padding:5px 11px;font-size:12px;" onclick="WritingStudio.closeTask1ChartZoom()">Đóng ✕</button>
      </div>
      <div class="wt1-zoom-stage">${renderTask1VisualHtml(p, false)}</div>
    `;
    modal.classList.add('open');
  }

  function closeTask1ChartZoom() {
    document.getElementById('ws-chart-zoom-modal')?.classList.remove('open');
  }

  /* ================= PRACTICE HUB (EDITORIAL 3-PORTAL: TASK 1 · TASK 2 · FULL TEST 60M) ================= */
  function classifyPromptType(typeStr) {
    const t = String(typeStr || '').toLowerCase();
    if (t.includes('two-part') || t.includes('two part')) return 'twopart';
    if (t.includes('discuss')) return 'discuss';
    if (t.includes('advantage')) return 'advantage';
    if (t.includes('cause') || t.includes('problem') || t.includes('solution')) return 'cause';
    if (t.includes('agree') || t.includes('opinion') || t.includes('positive') || t.includes('negative')) return 'opinion';
    return 'opinion';
  }

  function cleanPromptParaphrases(p) {
    const bodySet = new Set((p?.bodyGuide || []).map((x) => normStr(x)));
    return (p?.paraphrases || []).filter((item) => {
      const n = normStr(item);
      if (!n) return false;
      if (n.startsWith('hướng dẫn ráp body')) return false;
      if (bodySet.has(n)) return false;
      return true;
    });
  }

  function getBestBandMap(hist) {
    const map = {};
    (hist || []).forEach((h) => {
      if (!h?.promptId) return;
      const prev = map[h.promptId] || 0;
      map[h.promptId] = Math.max(prev, Number(h.band) || 0);
    });
    return map;
  }

  function renderPracticeHub() {
    ensureOverlays();
    const root = document.getElementById('wp-app-root');
    if (!root) return;
    if (!_wsRoomAutoRestoreDone && !pracState) tryRestoreActiveWsRoom();
    const t1Prompts = DATA_T1().TASK1_PROMPTS || [];
    const t2Prompts = DATA().PRACTICE_PROMPTS || [];
    const fullTests = DATA_T1().FULL_TESTS || [];
    const subtopics = DATA().SUBTOPICS || [];
    const subMap = {};
    subtopics.forEach((st) => { subMap[st.key] = st.shortTitle || st.title; });

    const hist = getPracticeHist();
    const doneSet = new Set(hist.map((h) => h.promptId));
    const bestBandMap = getBestBandMap(hist);
    const t1Done = t1Prompts.filter((p) => doneSet.has(p.id)).length;
    const t2Done = t2Prompts.filter((p) => doneSet.has(p.id)).length;
    const fullDone = fullTests.filter((f) => doneSet.has(f.id)).length;
    const view = ['portal', 'task1', 'task2', 'full'].includes(state.pracView) ? state.pracView : 'portal';
    const randIcoSvg = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink:0;"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg>';
    const zoomIcoSvg = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>';

    const customCount = getCustomPrompts().length;
    const topNavHtml = `
      <div class="wp-view-tabs" role="tablist" aria-label="Chọn khu luyện đề Writing" style="align-items:center;">
        <button type="button" class="wp-view-tab ${view === 'portal' ? 'active' : ''}" onclick="WritingStudio.setPracView('portal')">Tổng quan kho đề</button>
        <button type="button" class="wp-view-tab ${view === 'task1' ? 'active' : ''}" onclick="WritingStudio.setPracView('task1')">Task 1 · Biểu đồ (${t1Prompts.length})</button>
        <button type="button" class="wp-view-tab ${view === 'task2' ? 'active' : ''}" onclick="WritingStudio.setPracView('task2')">Task 2 · Luận (${t2Prompts.length})</button>
        <button type="button" class="wp-view-tab ${view === 'full' ? 'active' : ''}" onclick="WritingStudio.setPracView('full')">Full Test 60p (${fullTests.length})</button>
        <button type="button" class="btn btn-primary" id="ws-btn-custom-prompt" style="margin-left:auto;padding:7px 13px;font-size:12.5px;font-weight:750;" onclick="WritingStudio.openCustomPromptModal(${view === 'task1' ? 'true' : 'false'})" title="Tự dán đề Writing Task 1 (kèm ảnh biểu đồ) hoặc Task 2 bất kỳ để luyện tập & chấm AI">＋ Tự nhập đề ngoài${customCount ? ` (${customCount})` : ''}</button>
      </div>
    `;

    // ===== VIEW 1: EDITORIAL 3-PORTAL (Matching Reading & Listening Practice!) =====
    if (view === 'portal') {
      const recT1 = t1Prompts.find((p) => !doneSet.has(p.id)) || t1Prompts[0];
      const recT2 = t2Prompts.find((p) => !doneSet.has(p.id)) || t2Prompts[0];
      const recFull = fullTests.find((f) => !doneSet.has(f.id)) || fullTests[0];
      const avgBand = hist.length ? (hist.reduce((a, b) => a + (Number(b.band) || 0), 0) / hist.length).toFixed(1) : '—';

      root.innerHTML = `
        <div class="tot-section-shell ink-brackets">
          <div class="tot-shell-head">
            <div>
              <h2 class="tot-shell-title">Luyện Đề IELTS Writing · Academic</h2>
              <p class="tot-shell-sub">Đầy đủ <strong>Task 1 Academic (${t1Prompts.length} đề · đủ 7 dạng biểu đồ)</strong>, <strong>${t2Prompts.length} đề Task 2 thật</strong> &amp; <strong>${fullTests.length} Full Test 60 phút</strong> chấm 4 tiêu chí AI chuẩn giám khảo.</p>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
              <span class="ws-pill tabular">Band TB: ${avgBand}</span>
              <span class="ws-pill ok tabular">${t1Done + t2Done + fullDone} bài đã nộp</span>
            </div>
          </div>

          ${topNavHtml}

          <div class="wp-portal-grid">
            <article class="wp-portal-card" onclick="WritingStudio.setPracView('task1')">
              <div class="wp-portal-cover is-t1">
                <div class="wp-cover-top">
                  <span class="wp-cover-eyebrow">ACADEMIC TASK 1</span>
                  <span class="wp-cover-badge tabular">${t1Done}/${t1Prompts.length} bài</span>
                </div>
                <div class="wp-cover-art">
                  <svg viewBox="0 0 180 74" fill="none" aria-hidden="true">
                    <rect x="8" y="8" width="76" height="58" rx="8" fill="rgba(255,255,255,0.1)" stroke="rgba(244,238,220,0.28)"/>
                    <polyline points="18,52 34,42 50,32 66,20 76,16" stroke="#E5C573" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
                    <circle cx="34" cy="42" r="2.6" fill="#FAF6EB"/><circle cx="66" cy="20" r="2.6" fill="#FAF6EB"/>
                    <rect x="96" y="8" width="76" height="58" rx="8" fill="rgba(255,255,255,0.1)" stroke="rgba(244,238,220,0.28)"/>
                    <rect x="108" y="38" width="11" height="20" rx="2" fill="#9BC99F"/>
                    <rect x="125" y="24" width="11" height="34" rx="2" fill="#E5C573"/>
                    <rect x="142" y="31" width="11" height="27" rx="2" fill="#89B4D8"/>
                  </svg>
                </div>
                <div class="wp-cover-title">Writing Task 1<br><span>${t1Prompts.length} Đề Thi Thật Cambridge</span></div>
              </div>
              <div class="wp-portal-body">
                <h3>IELTS Academic Task 1 · Cambridge 14–20</h3>
                <p>Trọn bộ ${t1Prompts.length} đề thi thật Cambridge IELTS 14–20 đủ 7 dạng Line, Bar, Pie, Table, Process, Map &amp; Mixed Chart với hình gốc sắc nét + bài mẫu Band 8.0+.</p>
                <div class="wp-portal-foot">
                  <span class="wp-portal-meta">20 phút · 150+ từ · Chấm TA</span>
                  <span class="btn btn-primary wp-portal-cta">Mở Task 1 →</span>
                </div>
              </div>
            </article>

            <article class="wp-portal-card" onclick="WritingStudio.setPracView('task2')">
              <div class="wp-portal-cover is-t2">
                <div class="wp-cover-top">
                  <span class="wp-cover-eyebrow">REAL EXAM TASK 2</span>
                  <span class="wp-cover-badge tabular">${t2Done}/${t2Prompts.length} đề</span>
                </div>
                <div class="wp-cover-art">
                  <svg viewBox="0 0 180 74" fill="none" aria-hidden="true">
                    <rect x="20" y="10" width="140" height="54" rx="9" fill="rgba(255,255,255,0.1)" stroke="rgba(244,238,220,0.28)"/>
                    <line x1="34" y1="24" x2="112" y2="24" stroke="#E5C573" stroke-width="3" stroke-linecap="round"/>
                    <line x1="34" y1="36" x2="144" y2="36" stroke="rgba(250,246,235,0.55)" stroke-width="2.4" stroke-linecap="round"/>
                    <line x1="34" y1="47" x2="128" y2="47" stroke="rgba(250,246,235,0.45)" stroke-width="2.4" stroke-linecap="round"/>
                    <circle cx="144" cy="24" r="6" fill="#9BC99F"/>
                  </svg>
                </div>
                <div class="wp-cover-title">Writing Task 2<br><span>${t2Prompts.length} Đề Thi Thật</span></div>
              </div>
              <div class="wp-portal-body">
                <h3>Ngân hàng 57 Đề Task 2 (2020–2026)</h3>
                <p>Phân loại 5 dạng đề Opinion, Discussion, Advantages, Causes &amp; Two-part — gắn liền 41 Module Flow Idea &amp; dàn ý Body chuẩn giáo trình.</p>
                <div class="wp-portal-foot">
                  <span class="wp-portal-meta">40 phút · 250+ từ · Chấm TR</span>
                  <span class="btn btn-primary wp-portal-cta">Mở Task 2 →</span>
                </div>
              </div>
            </article>

            <article class="wp-portal-card" onclick="WritingStudio.setPracView('full')">
              <div class="wp-portal-cover is-full">
                <div class="wp-cover-top">
                  <span class="wp-cover-eyebrow">CD-IELTS FULL TEST</span>
                  <span class="wp-cover-badge tabular">${fullDone}/${fullTests.length} đề</span>
                </div>
                <div class="wp-cover-art">
                  <svg viewBox="0 0 180 74" fill="none" aria-hidden="true">
                    <rect x="12" y="10" width="70" height="54" rx="8" fill="rgba(255,255,255,0.12)" stroke="#E5C573"/>
                    <text x="47" y="34" text-anchor="middle" fill="#FAF6EB" font-size="11" font-weight="800">PART 1</text>
                    <text x="47" y="50" text-anchor="middle" fill="#E5C573" font-size="10" font-weight="700">150w · 1/3</text>
                    <path d="M86 37h8" stroke="#FAF6EB" stroke-width="2" stroke-linecap="round"/>
                    <rect x="98" y="10" width="70" height="54" rx="8" fill="rgba(255,255,255,0.12)" stroke="#9BC99F"/>
                    <text x="133" y="34" text-anchor="middle" fill="#FAF6EB" font-size="11" font-weight="800">PART 2</text>
                    <text x="133" y="50" text-anchor="middle" fill="#9BC99F" font-size="10" font-weight="700">250w · 2/3</text>
                  </svg>
                </div>
                <div class="wp-cover-title">Full Writing Test<br><span>60 Phút Thi Máy</span></div>
              </div>
              <div class="wp-portal-body">
                <h3>Thi thử Full Test Part 1 + Part 2</h3>
                <p>Mô phỏng phòng thi máy CD-IELTS 60 phút liên tục, chuyển mượt giữa Part 1 &amp; Part 2 và tính điểm Writing tổng theo trọng số 1/3 + 2/3.</p>
                <div class="wp-portal-foot">
                  <span class="wp-portal-meta">60 phút · 400+ từ · Chuẩn thi</span>
                  <span class="btn btn-primary wp-portal-cta">Mở Full Test →</span>
                </div>
              </div>
            </article>
          </div>

          <div class="wp-rec-section">
            <div class="wp-rec-head">
              <strong>Gợi ý bắt đầu ngay hôm nay</strong>
              <span>Chọn nhanh 1 đề chưa làm để giữ nhịp viết mỗi ngày</span>
            </div>
            <div class="wp-rec-grid">
              ${recT1 ? `
                <div class="wp-rec-item">
                  <span class="ws-pill info">Task 1 · ${esc(recT1.type)}</span>
                  <div class="wp-rec-title">${esc(recT1.title)}</div>
                  <div class="wp-rec-sub">20 phút · 150+ từ · ${esc(recT1.topic)}</div>
                  <div class="wp-rec-acts">
                    <button type="button" class="btn" style="padding:6px 10px;font-size:12px;" onclick="WritingStudio.startPracticePrompt('${esc(recT1.id)}', 'practice')">Luyện tập</button>
                    <button type="button" class="btn btn-primary" style="padding:6px 10px;font-size:12px;" onclick="WritingStudio.startPracticePrompt('${esc(recT1.id)}', 'exam')">Thi 20p</button>
                  </div>
                </div>
              ` : ''}
              ${recT2 ? `
                <div class="wp-rec-item">
                  <span class="ws-pill">Task 2 · ${esc(recT2.type)}</span>
                  <div class="wp-rec-title">${esc(String(recT2.prompt || '').slice(0, 96))}…</div>
                  <div class="wp-rec-sub">40 phút · 250+ từ · ${esc(subMap[recT2.subtopic] || 'IELTS Task 2')}</div>
                  <div class="wp-rec-acts">
                    <button type="button" class="btn" style="padding:6px 10px;font-size:12px;" onclick="WritingStudio.startPracticePrompt('${esc(recT2.id)}', 'practice')">Luyện tập</button>
                    <button type="button" class="btn btn-primary" style="padding:6px 10px;font-size:12px;" onclick="WritingStudio.startPracticePrompt('${esc(recT2.id)}', 'exam')">Thi 40p</button>
                  </div>
                </div>
              ` : ''}
              ${recFull ? `
                <div class="wp-rec-item">
                  <span class="ws-pill warm">Full Test · 60 phút</span>
                  <div class="wp-rec-title">${esc(recFull.title)}</div>
                  <div class="wp-rec-sub">${esc(recFull.desc)}</div>
                  <div class="wp-rec-acts">
                    <button type="button" class="btn" style="padding:6px 10px;font-size:12px;" onclick="WritingStudio.startFullWritingTest('${esc(recFull.id)}', 'practice')">Luyện 60p</button>
                    <button type="button" class="btn btn-primary" style="padding:6px 10px;font-size:12px;" onclick="WritingStudio.startFullWritingTest('${esc(recFull.id)}', 'exam')">Thi thật</button>
                  </div>
                </div>
              ` : ''}
            </div>
          </div>
        </div>
      `;
      return;
    }

    // ===== VIEW 2: WRITING TASK 1 ACADEMIC (12 CHARTS ACROSS ALL 7 OFFICIAL TYPES) =====
    if (view === 'task1') {
      const t1Types = [
        ['all', `Tất cả (${t1Prompts.length})`],
        ['line', 'Line Graph'],
        ['bar', 'Bar Chart'],
        ['pie', 'Pie Charts'],
        ['table', 'Table'],
        ['process', 'Process'],
        ['map', 'Map'],
        ['mixed', 'Mixed Chart']
      ];
      const t1Filtered = t1Prompts.filter((p) => state.pracT1Type === 'all' || p.chartType === state.pracT1Type);
      root.innerHTML = `
        <div class="tot-section-shell ink-brackets">
          <div class="tot-shell-head">
            <div>
              <h2 class="tot-shell-title">IELTS Writing Task 1 · Đề Thi Thật Cambridge 14–20</h2>
              <p class="tot-shell-sub">${t1Prompts.length} đề thi thật Cambridge IELTS 14–20 đầy đủ 7 dạng biểu đồ/bản đồ/quy trình gốc — kèm Overview mẫu, bài mẫu Band 8.0+ &amp; chấm Task Achievement (TA) chuẩn 150+ từ.</p>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn" style="padding:6px 12px;font-size:12px;display:inline-flex;align-items:center;gap:6px;" onclick="WritingStudio.openRandomWritingPrompt('task1')" title="Bốc ngẫu nhiên 1 đề Task 1 chưa luyện">${randIcoSvg}<span>Bốc đề ngẫu nhiên</span></button>
              <span class="ws-pill tabular">${t1Done} / ${t1Prompts.length} bài đã luyện</span>
            </div>
          </div>

          ${topNavHtml}

          <div class="ws-prac-toolbar">
            <div class="ws-prac-typebar">
              <div class="ws-prac-type-pills">
                ${t1Types.map(([k, lbl]) => `
                  <button type="button" class="ws-type-filter-btn ${state.pracT1Type === k ? 'active' : ''}" onclick="WritingStudio.setPracT1Type('${k}')">${lbl}</button>
                `).join('')}
              </div>
              <span class="ws-prac-count">Hiển thị ${t1Filtered.length} / ${t1Prompts.length} đề</span>
            </div>
          </div>

          <div class="wt1-cards-grid">
            ${t1Filtered.map((p) => {
              const isDone = doneSet.has(p.id);
              const bestB = bestBandMap[p.id];
              return `
                <article class="wt1-card ${isDone ? 'is-done' : ''}">
                  <div class="wt1-card-head">
                    ${p.source ? `<span class="ws-pill warm">${esc(p.source.replace(/^Cambridge IELTS /i, 'Cam '))}</span>` : ''}
                    <span class="ws-type-pill is-discuss">${esc(p.type)}</span>
                    <span class="ws-prac-sub-tag">${esc(p.topic)}</span>
                    ${bestB ? `<button type="button" class="ws-pill ok tabular" style="margin-left:auto;border:none;cursor:pointer;" onclick="event.stopPropagation(); WritingStudio.openHistoryReviewByPrompt('${esc(p.id)}')" title="Bấm để xem lại bài viết &amp; nhận xét đã chấm">Band ${bestB.toFixed(1)}</button>` : ''}
                  </div>
                  <h3 class="wt1-card-title">${esc(p.title)}</h3>
                  <div class="wt1-thumb-box" onclick="WritingStudio.openTask1ChartZoom('${esc(p.id)}')" title="Bấm để phóng to biểu đồ">
                    ${renderTask1VisualHtml(p, true)}
                    <span class="wt1-thumb-zoom" style="display:inline-flex;align-items:center;gap:4px;">${zoomIcoSvg}<span>Phóng to</span></span>
                  </div>
                  <p class="ws-prac-review">${esc(p.review)}</p>
                  <div class="ws-prac-foot">
                    <div class="ws-prac-meta-row">
                      <span>Task 1 · 20 phút · 150+ từ</span>
                      <span>${esc(p.type || 'Academic Task 1')}</span>
                    </div>
                    <div class="ws-prac-btns">
                      <button type="button" class="btn" style="padding:8px 10px;font-size:12.5px;" onclick="WritingStudio.startPracticePrompt('${esc(p.id)}', 'practice')">Luyện tập</button>
                      <button type="button" class="btn btn-primary" style="padding:8px 10px;font-size:12.5px;" onclick="WritingStudio.startPracticePrompt('${esc(p.id)}', 'exam')">Thi thật 20p</button>
                      ${isDone ? `<button type="button" class="btn" style="grid-column:1 / -1;padding:7px 10px;font-size:12px;background:var(--accent-soft);color:var(--accent);border-color:var(--accent);" onclick="WritingStudio.openHistoryReviewByPrompt('${esc(p.id)}')">Xem lại bài đã nộp &amp; Nhận xét →</button>` : ''}
                      ${isTeacherBypass() ? `<button type="button" class="rp-btn-assign" style="grid-column:1 / -1;padding:6px 10px;font-size:12px;" onclick="event.stopPropagation(); window.TeacherStudio?.openPracticeAssignModal?.({ skill: 'writing', itemId: '${esc(p.id)}', isFull: false, title: '${esc(`Task 1 · ${p.title}`).replace(/'/g, "\\'")}', subtitle: '${esc(p.type || 'Academic Task 1').replace(/'/g, "\\'")}' })" title="Tạo link giao đề Task 1 này cho học sinh">🔗 Giao link đề này</button>` : ''}
                    </div>
                  </div>
                </article>
              `;
            }).join('')}
          </div>
        </div>
      `;
      return;
    }

    // ===== VIEW 3: FULL WRITING TEST (60 MIN · PART 1 + PART 2) =====
    if (view === 'full') {
      root.innerHTML = `
        <div class="tot-section-shell ink-brackets">
          <div class="tot-shell-head">
            <div>
              <h2 class="tot-shell-title">Full IELTS Writing Test · 60 Phút</h2>
              <p class="tot-shell-sub">${fullTests.length} đề thi đầy đủ ghép trọn vẹn Part 1 (Task 1 · 150+ từ · 1/3 điểm) và Part 2 (Task 2 · 250+ từ · 2/3 điểm) chuẩn phòng thi máy CD-IELTS.</p>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn" style="padding:6px 12px;font-size:12px;display:inline-flex;align-items:center;gap:6px;" onclick="WritingStudio.openRandomWritingPrompt('full')" title="Bốc ngẫu nhiên 1 đề Full Test 60 phút">${randIcoSvg}<span>Bốc đề ngẫu nhiên</span></button>
              <span class="ws-pill tabular">${fullDone} / ${fullTests.length} đề đã hoàn thành</span>
            </div>
          </div>

          ${topNavHtml}

          <div class="wt1-cards-grid">
            ${fullTests.map((ft) => {
              const t1 = t1Prompts.find((x) => x.id === ft.task1Id);
              const t2 = t2Prompts.find((x) => x.id === ft.task2Id) || t2Prompts[0];
              const bestB = bestBandMap[ft.id];
              return `
                <article class="wt1-card ${doneSet.has(ft.id) ? 'is-done' : ''}">
                  <div class="wt1-card-head">
                    <span class="ws-pill warm">${esc(ft.badge)}</span>
                    ${bestB ? `<span class="ws-pill ok tabular" style="margin-left:auto;">Band ${bestB.toFixed(1)}</span>` : ''}
                  </div>
                  <h3 class="wt1-card-title">${esc(ft.title)}</h3>
                  <div class="wfull-pair-box">
                    <div class="wfull-part-row"><strong>Part 1 (${esc(t1?.type || 'Task 1')}):</strong> <span>${esc(t1?.title || '')}</span></div>
                    <div class="wfull-part-row"><strong>Part 2 (${esc(t2?.type || 'Task 2')}):</strong> <span>${esc(String(t2?.prompt || '').slice(0, 120))}…</span></div>
                  </div>
                  <div class="ws-prac-foot">
                    <div class="ws-prac-meta-row"><span>60 phút · Part 1 (150w) + Part 2 (250w)</span></div>
                    <div class="ws-prac-btns">
                      <button type="button" class="btn" style="padding:8px 10px;font-size:12.5px;" onclick="WritingStudio.startFullWritingTest('${esc(ft.id)}', 'practice')">Luyện 60p</button>
                      <button type="button" class="btn btn-primary" style="padding:8px 10px;font-size:12.5px;" onclick="WritingStudio.startFullWritingTest('${esc(ft.id)}', 'exam')">Thi thật 60p</button>
                      ${doneSet.has(ft.id) ? `<button type="button" class="btn" style="grid-column:1 / -1;padding:7px 10px;font-size:12px;background:var(--accent-soft);color:var(--accent);border-color:var(--accent);" onclick="WritingStudio.openHistoryReviewByPrompt('${esc(ft.id)}')">Xem lại bài đã nộp &amp; Nhận xét →</button>` : ''}
                      ${isTeacherBypass() ? `<button type="button" class="rp-btn-assign" style="grid-column:1 / -1;padding:6px 10px;font-size:12px;" onclick="event.stopPropagation(); window.TeacherStudio?.openPracticeAssignModal?.({ skill: 'writing', itemId: '${esc(ft.id)}', isFull: true, title: '${esc(ft.title).replace(/'/g, "\\'")}', subtitle: 'Full Writing Test · 60 phút' })" title="Tạo link giao Full Writing Test này cho học sinh">🔗 Giao link Full Test này</button>` : ''}
                    </div>
                  </div>
                </article>
              `;
            }).join('')}
          </div>
        </div>
      `;
      return;
    }

    // ===== VIEW 4: WRITING TASK 2 BANK (57 REAL PROMPTS · UPGRADED WITH BAND + QUICK OUTLINE) =====
    const q = normStr(state.pracQuery);
    const filtered = t2Prompts.filter((p) => {
      if (state.pracSubtopic !== 'all' && p.subtopic !== state.pracSubtopic) return false;
      if (state.pracType !== 'all' && classifyPromptType(p.type) !== state.pracType) return false;
      if (q) {
        const hay = normStr(`${p.prompt || ''} ${p.review || ''} ${p.type || ''} ${subMap[p.subtopic] || ''}`);
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const typeFilters = [
      { key: 'all', label: 'Tất cả dạng đề' },
      { key: 'opinion', label: 'Opinion / Agree' },
      { key: 'discuss', label: 'Discussion' },
      { key: 'advantage', label: 'Advantages / Disadv.' },
      { key: 'cause', label: 'Causes & Solutions' },
      { key: 'twopart', label: 'Two-part Question' }
    ];

    const activeSearchFocused = document.activeElement?.id === 'ws-prac-search-input';
    const selStart = activeSearchFocused ? document.activeElement.selectionStart : null;

    root.innerHTML = `
      <div class="tot-section-shell ink-brackets">
        <div class="tot-shell-head">
          <div>
            <h2 class="tot-shell-title">Luyện Đề IELTS Writing Task 2</h2>
            <p class="tot-shell-sub">Ngân hàng ${t2Prompts.length} đề thi thật giai đoạn 2020–2026 liên kết trực tiếp với ${(DATA().MODULES || []).length} Module Flow Idea.</p>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn" style="padding:6px 12px;font-size:12px;display:inline-flex;align-items:center;gap:6px;" onclick="WritingStudio.openRandomWritingPrompt('task2')" title="Bốc ngẫu nhiên 1 đề Task 2 chưa luyện">${randIcoSvg}<span>Bốc đề ngẫu nhiên</span></button>
            <span class="ws-pill tabular">${t2Done} / ${t2Prompts.length} đề đã luyện</span>
          </div>
        </div>

        ${topNavHtml}

        <div class="ws-prac-toolbar">
          <div class="ws-prac-toolbar-top">
            <div class="ws-prac-subtabs" role="tablist" aria-label="Lọc theo Subtopic">
              <button type="button" class="ws-prac-subtab ${state.pracSubtopic === 'all' ? 'active' : ''}" onclick="WritingStudio.setPracSubtopic('all')">Tất cả</button>
              ${subtopics.map((st) => {
                return `<button type="button" class="ws-prac-subtab ${state.pracSubtopic === st.key ? 'active' : ''}" onclick="WritingStudio.setPracSubtopic('${esc(st.key)}')">${esc(st.shortTitle)}</button>`;
              }).join('')}
            </div>

            <div class="ws-prac-search-wrap">
              <svg class="ws-prac-search-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
              <input type="search" id="ws-prac-search-input" class="ws-prac-search" placeholder="Tìm đề Writing..." value="${esc(state.pracQuery)}" oninput="WritingStudio.setPracQuery(this.value)" />
            </div>
          </div>

          <div class="ws-prac-typebar">
            <div class="ws-prac-type-pills">
              ${typeFilters.map((tf) => `
                <button type="button" class="ws-type-filter-btn ${state.pracType === tf.key ? 'active' : ''}" onclick="WritingStudio.setPracType('${tf.key}')">${tf.label}</button>
              `).join('')}
            </div>
            <span class="ws-prac-count">Hiển thị ${filtered.length} / ${t2Prompts.length} đề</span>
          </div>
        </div>

        <div class="ws-prac-grid">
          ${filtered.length ? filtered.map((p) => {
            const tCat = classifyPromptType(p.type);
            const tCls = tCat === 'opinion' ? 'is-opinion' : (tCat === 'discuss' ? 'is-discuss' : (tCat === 'advantage' ? 'is-adv' : (tCat === 'twopart' ? 'is-twopart' : 'is-cause')));
            const isDone = doneSet.has(p.id);
            const bestB = bestBandMap[p.id];
            const guideLen = (p.bodyGuide || []).length;
            const outlineOpen = Boolean(state.pracOutlineOpen[p.id]);
            return `
              <article class="ws-prac-card ${isDone ? 'is-done' : ''}">
                <div style="display:flex;flex-direction:column;gap:9px;">
                  <div class="ws-prac-head">
                    <span class="ws-type-pill ${tCls}">${esc(p.type)}</span>
                    ${bestB ? `<span class="ws-pill ok tabular">Band ${bestB.toFixed(1)} ✓</span>` : (isDone ? '<span class="ws-pill ok">Đã luyện ✓</span>' : `<span class="ws-prac-sub-tag">${esc(subMap[p.subtopic] || '')}</span>`)}
                  </div>
                  <p class="ws-prac-prompt">${esc(p.prompt)}</p>
                  ${p.review ? `<p class="ws-prac-review">${esc(p.review)}</p>` : ''}
                  ${guideLen ? `
                    <div class="wp-quick-guide-wrap">
                      <button type="button" class="wp-quick-guide-btn" onclick="WritingStudio.togglePracOutline('${esc(p.id)}')">
                        ${outlineOpen ? '▾ Ẩn khung Body gợi ý' : `▸ Xem nhanh khung Body (${guideLen} ý)`}
                      </button>
                      ${outlineOpen ? `<ul class="wp-quick-guide-list">${p.bodyGuide.slice(0, 3).map((g) => `<li>${esc(g)}</li>`).join('')}</ul>` : ''}
                    </div>
                  ` : ''}
                </div>
                <div class="ws-prac-foot">
                  <div class="ws-prac-meta-row">
                    <span>Task 2 · 40 phút · 250+ từ</span>
                    <span>${esc(subMap[p.subtopic] || '')}</span>
                  </div>
                  <div class="ws-prac-btns">
                    <button type="button" class="btn" style="padding:8px 10px;font-size:12.5px;" onclick="WritingStudio.startPracticePrompt('${esc(p.id)}', 'practice')">Luyện tập</button>
                    <button type="button" class="btn btn-primary" style="padding:8px 10px;font-size:12.5px;" onclick="WritingStudio.startPracticePrompt('${esc(p.id)}', 'exam')">Thi thật</button>
                    ${isDone ? `<button type="button" class="btn" style="grid-column:1 / -1;padding:7px 10px;font-size:12px;background:var(--accent-soft);color:var(--accent);border-color:var(--accent);" onclick="WritingStudio.openHistoryReviewByPrompt('${esc(p.id)}')">Xem lại bài đã nộp &amp; Nhận xét →</button>` : ''}
                    ${isTeacherBypass() ? `<button type="button" class="rp-btn-assign" style="grid-column:1 / -1;padding:6px 10px;font-size:12px;" onclick="event.stopPropagation(); window.TeacherStudio?.openPracticeAssignModal?.({ skill: 'writing', itemId: '${esc(p.id)}', isFull: false, title: '${esc(String(p.prompt || '').slice(0, 80)).replace(/'/g, "\\'")}', subtitle: '${esc(p.type || 'Task 2').replace(/'/g, "\\'")}' })" title="Tạo link giao đề Writing này cho học sinh">🔗 Giao link đề này</button>` : ''}
                  </div>
                </div>
              </article>
            `;
          }).join('') : `
            <div class="ws-prac-empty">
              <div style="font-size:14.5px;font-weight:750;color:var(--ink);">Không tìm thấy đề phù hợp</div>
              <div style="font-size:12.5px;">Hãy thử từ khóa khác hoặc đặt lại bộ lọc dạng đề.</div>
              <button type="button" class="btn btn-primary" style="padding:7px 14px;font-size:12.5px;" onclick="WritingStudio.resetPracFilters()">Xóa bộ lọc</button>
            </div>
          `}
        </div>
      </div>
    `;

    if (activeSearchFocused) {
      const inp = document.getElementById('ws-prac-search-input');
      if (inp) {
        inp.focus();
        if (typeof selStart === 'number') inp.setSelectionRange(selStart, selStart);
      }
    }
  }

  let _wsRoomAutoRestoreDone = false;
  function getSavedActiveWsRoom() {
    try {
      const s = JSON.parse(sessionStorage.getItem('totoro_ws_nav_v1') || '{}');
      if (s && s.activeRoom && s.activeRoom.id && (!s.activeRoom.uid || s.activeRoom.uid === getUid())) {
        return s.activeRoom;
      }
    } catch (_) {}
    return null;
  }
  function persistWsNav(explicitActiveRoom) {
    try {
      const curRoom = explicitActiveRoom !== undefined
        ? explicitActiveRoom
        : (pracState
            ? {
                id: pracState.isFull ? pracState.fullMeta?.id : pracState.prompt?.id,
                mode: pracState.mode || 'practice',
                isFull: Boolean(pracState.isFull),
                uid: getUid()
              }
            : null);
      sessionStorage.setItem('totoro_ws_nav_v1', JSON.stringify({
        taskHubSubtopic: state.taskHubSubtopic,
        pracView: state.pracView,
        pracT1Type: state.pracT1Type,
        pracSubtopic: state.pracSubtopic,
        pracType: state.pracType,
        activeRoom: curRoom && curRoom.id ? curRoom : null
      }));
    } catch (_) {}
  }
  function setPracView(v) { state.pracView = ['portal', 'task1', 'task2', 'full'].includes(v) ? v : 'portal'; persistWsNav(); renderPracticeHub(); }
  function setPracT1Type(v) { state.pracT1Type = v || 'all'; persistWsNav(); renderPracticeHub(); }
  function togglePracOutline(id) { state.pracOutlineOpen[id] = !state.pracOutlineOpen[id]; renderPracticeHub(); }
  function setPracSubtopic(v) { state.pracSubtopic = v; persistWsNav(); renderPracticeHub(); }
  function setPracType(v) { state.pracType = v; persistWsNav(); renderPracticeHub(); }
  function setPracQuery(v) { state.pracQuery = String(v || ''); renderPracticeHub(); }
  function resetPracFilters() { state.pracSubtopic = 'all'; state.pracType = 'all'; state.pracQuery = ''; renderPracticeHub(); }

  function openRandomWritingPrompt(kind) {
    const doneSet = new Set(getPracticeHist().map((h) => h.promptId));
    const pick = (arr) => {
      if (!arr.length) return null;
      const pool = arr.filter((x) => !doneSet.has(x.id));
      const list = pool.length ? pool : arr;
      return list[Math.floor(Math.random() * list.length)];
    };
    if (kind === 'full') {
      const ft = pick(DATA_T1().FULL_TESTS || []);
      if (ft) startFullWritingTest(ft.id, 'practice');
      return;
    }
    const items = kind === 'task1' ? (DATA_T1().TASK1_PROMPTS || []) : (DATA().PRACTICE_PROMPTS || []);
    const p = pick(items);
    if (p) startPracticePrompt(p.id, 'practice');
  }

  function launchPracticeFromTask(promptId, mode) {
    if (!promptId) return;
    if (examState) closeTaskExamModal(true);
    startPracticePrompt(promptId, mode || 'practice');
  }

  function getPlanTemplateForPart(isTask1) {
    return isTask1
      ? [
          '1. Intro (Paraphrase đề bài + đơn vị/mốc thời gian):',
          '- ',
          '',
          '2. Overview (2 xu hướng / đặc điểm nổi bật nhất — KHÔNG số liệu chi tiết):',
          '- ',
          '',
          '3. Body 1 (Nhóm đối tượng / giai đoạn 1 + số liệu so sánh):',
          '- ',
          '',
          '4. Body 2 (Nhóm còn lại + điểm đối lập / cực trị):',
          '- '
        ].join('\n')
      : [
          '1. Intro (Paraphrase + Thesis):',
          '- ',
          '',
          '2. Body 1 (Ý chính → Cơ chế → Hệ quả):',
          '- ',
          '',
          '3. Body 2 (Ý chính → Cơ chế → Ví dụ):',
          '- ',
          '',
          '4. Conclusion (Tóm tắt & chốt lập trường):',
          '- '
        ].join('\n');
  }

  function startFullWritingTest(fullId, mode) {
    ensureOverlays();
    const lock = getLockout(PRAC_LOCK_KEY_BASE);
    if (lock) {
      showAntiCheatModal(
        'TẠM KHÓA PHÒNG THI WRITING',
        `Phòng viết đang bị tạm khóa do vi phạm chống gian lận. Mở lại sau ${fmtMmSs(lock.remainingMs / 1000)}.`,
        true
      );
      return;
    }
    const ft = (DATA_T1().FULL_TESTS || []).find((x) => x.id === fullId);
    if (!ft) return;
    const t1 = (DATA_T1().TASK1_PROMPTS || []).find((x) => x.id === ft.task1Id);
    const t2 = (DATA().PRACTICE_PROMPTS || []).find((x) => x.id === ft.task2Id) || (DATA().PRACTICE_PROMPTS || [])[0];
    if (!t1 || !t2) return;

    window.TotoroUI?.recordLastSession?.({
      skill: 'Writing',
      view: 'practice',
      label: `Writing · ${ft.title}`,
      action: `window.TotoroUI?.enterSkillMode('Writing', 'practice'); window.WritingStudio?.setPracView('full');`
    });

    pracState = {
      isFull: true,
      fullMeta: ft,
      part1: t1,
      part2: t2,
      activePart: 1,
      drafts: { 1: '', 2: '' },
      plans: { 1: getPlanTemplateForPart(true), 2: getPlanTemplateForPart(false) },
      prompt: t1,
      mode: mode || 'practice',
      secsLeft: 60 * 60,
      startedAt: Date.now(),
      strikes: 0,
      submitted: false,
      timerId: null,
      contrast: mode === 'exam' ? 'cd' : 'totoro',
      textSize: 'regular',
      showExactSec: false,
      paused: false,
      showTimer: true,
      activePen: 'yellow',
      drawerTab: 'plan',
      optionsOpen: false,
      planningOpen: false,
      splitRatio: 46,
      promptHighlights: { 1: null, 2: null }
    };
    const saved = loadSavedPracDraft(ft.id);
    if (saved && ((saved.drafts?.[1] || '').trim() || (saved.drafts?.[2] || '').trim())) {
      pracState.drafts = { 1: saved.drafts[1] || '', 2: saved.drafts[2] || '' };
      if (saved.plans) pracState.plans = { 1: saved.plans[1] || pracState.plans[1], 2: saved.plans[2] || pracState.plans[2] };
      if (Number(saved.secsLeft) > 10) pracState.secsLeft = Number(saved.secsLeft);
      if (saved.activePart === 1 || saved.activePart === 2) pracState.activePart = saved.activePart;
      toast('Đã khôi phục bài viết Full Test đang làm dở.');
    }
    persistWsNav();
    renderActivePracticeRoom();
    startPracRoomTimer();
  }

  function startPracticePrompt(promptId, mode, fallbackPromptObj) {
    if (promptId && (DATA_T1().FULL_TESTS || []).some((x) => x.id === promptId)) {
      startFullWritingTest(promptId, mode);
      return;
    }
    ensureOverlays();
    const lock = getLockout(PRAC_LOCK_KEY_BASE);
    if (lock) {
      showAntiCheatModal(
        mode === 'exam' ? 'TẠM KHÓA PHÒNG THI WRITING' : 'TẠM KHÓA PHÒNG LUYỆN WRITING',
        `Phòng viết đang bị tạm khóa do vi phạm chống gian lận. Mở lại sau ${fmtMmSs(lock.remainingMs / 1000)}.`,
        true
      );
      return;
    }
    const t1 = promptId ? (DATA_T1().TASK1_PROMPTS || []).find((x) => x.id === promptId) : null;
    const t2 = (!t1 && promptId) ? (DATA().PRACTICE_PROMPTS || []).find((x) => x.id === promptId) : null;
    const customP = (!t1 && !t2 && promptId) ? findCustomPromptById(promptId) : null;
    const p = t1 || t2 || customP || (fallbackPromptObj && (fallbackPromptObj.prompt || fallbackPromptObj.title) ? fallbackPromptObj : null);
    if (!p) {
      toast('Không tìm thấy dữ liệu đề bài này để mở lại.');
      return;
    }
    const isTask1 = Boolean(t1 || customP?.isTask1 || (!t2 && p.isTask1));

    window.TotoroUI?.recordLastSession?.({
      skill: 'Writing',
      view: 'practice',
      label: isTask1 ? `Writing Task 1 · ${p.type}` : `Writing Task 2 · ${p.type}`,
      action: `window.TotoroUI?.enterSkillMode('Writing', 'practice'); window.WritingStudio?.setPracView('${isTask1 ? 'task1' : 'task2'}');`
    });

    pracState = {
      isFull: false,
      isTask1,
      activePart: isTask1 ? 1 : 2,
      drafts: { 1: '', 2: '' },
      plans: { 1: getPlanTemplateForPart(true), 2: getPlanTemplateForPart(false) },
      prompt: p,
      mode: mode || 'practice',
      secsLeft: (isTask1 ? 20 : 40) * 60,
      startedAt: Date.now(),
      strikes: 0,
      submitted: false,
      timerId: null,
      contrast: mode === 'exam' ? 'cd' : 'totoro',
      textSize: 'regular',
      showExactSec: false,
      paused: false,
      showTimer: true,
      activePen: 'yellow',
      drawerTab: 'plan',
      optionsOpen: false,
      planningOpen: false,
      promptCollapsed: false,
      splitRatio: getSavedSplitRatio(isTask1),
      promptHighlights: { 1: null, 2: null }
    };
    const saved = loadSavedPracDraft(p.id);
    const partKey = isTask1 ? 1 : 2;
    if (saved && (saved.drafts?.[partKey] || '').trim()) {
      pracState.drafts[partKey] = saved.drafts[partKey];
      if (saved.plans?.[partKey]) pracState.plans[partKey] = saved.plans[partKey];
      if (Number(saved.secsLeft) > 10) pracState.secsLeft = Number(saved.secsLeft);
      toast('Đã khôi phục bài viết đang làm dở của đề này.');
    }
    persistWsNav();
    renderActivePracticeRoom();
    startPracRoomTimer();
  }

  const WS_PASTEL_PENS = [
    { id: 'yellow',   name: 'Vàng nắng',  role: 'Từ khóa chính',       swatch: '#fde68a' },
    { id: 'sage',     name: 'Xanh sage',  role: 'Yêu cầu đề bài',      swatch: '#bbf7d0' },
    { id: 'peach',    name: 'Hồng đào',   role: 'Từ giới hạn / bẫy',   swatch: '#fecdd3' },
    { id: 'sky',      name: 'Xanh trời',  role: 'Số liệu / Thời gian', swatch: '#bae6fd' },
    { id: 'lavender', name: 'Tím nhạt',   role: 'Ý phụ / Đối tượng',   swatch: '#ddd6fe' }
  ];

  function getWsDraftStorageKey(id) {
    return `totoro_ws_draft_v1_${getUid()}_${id || 'default'}`;
  }

  function loadSavedPracDraft(id) {
    try {
      const raw = localStorage.getItem(getWsDraftStorageKey(id));
      return raw ? JSON.parse(raw) : null;
    } catch (_) { return null; }
  }

  function savePracDraftToStorage(forceAllModes = false) {
    if (!pracState || pracState.submitted) return;
    if (!forceAllModes && pracState.mode !== 'practice') return;
    const editorEl = document.getElementById('ws-prac-editor');
    if (editorEl && pracState.drafts) {
      pracState.drafts[pracState.activePart] = editorEl.value;
    }
    const keyId = pracState.isFull ? pracState.fullMeta?.id : pracState.prompt?.id;
    if (!keyId) return;
    try {
      localStorage.setItem(getWsDraftStorageKey(keyId), JSON.stringify({
        drafts: pracState.drafts || { 1: '', 2: '' },
        plans: pracState.plans || { 1: '', 2: '' },
        secsLeft: Number(pracState.secsLeft || 0),
        activePart: Number(pracState.activePart || 1),
        updatedAt: Date.now()
      }));
      const el = document.getElementById('ws-prac-autosave');
      if (el) {
        const d = new Date();
        const hh = String(d.getHours()).padStart(2, '0');
        const mm = String(d.getMinutes()).padStart(2, '0');
        el.textContent = `✓ Đã lưu nháp ${hh}:${mm}`;
        el.classList.add('is-saved');
      }
    } catch (_) {}
  }

  function clearSavedPracDraft() {
    if (!pracState) return;
    const keyId = pracState.isFull ? pracState.fullMeta?.id : pracState.prompt?.id;
    if (!keyId) return;
    try { localStorage.removeItem(getWsDraftStorageKey(keyId)); } catch (_) {}
  }

  function startPracRoomTimer() {
    if (!pracState) return;
    if (pracState.timerId) clearInterval(pracState.timerId);
    pracState.timerId = setInterval(() => {
      if (!pracState || pracState.submitted || pracState.paused) return;
      pracState.secsLeft--;
      updatePracTimerDisplay();
      if (pracState.secsLeft <= 0) submitPracticeEssay(true);
    }, 1000);
  }

  function saveCurrentPromptHighlightHtml() {
    if (!pracState) return;
    const box = document.getElementById('ws-ins-prompt-text');
    if (!box) return;
    if (!pracState.promptHighlights) pracState.promptHighlights = { 1: null, 2: null };
    const part = pracState.activePart || 2;
    pracState.promptHighlights[part] = box.querySelector('mark.ws-cd-hl') ? box.innerHTML : null;
  }

  function syncPromptHighlightBadge() {
    const box = document.getElementById('ws-ins-prompt-text');
    const clr = document.getElementById('ws-hl-clear-btn');
    const optClr = document.getElementById('ws-opt-hl-clear');
    const cnt = box ? box.querySelectorAll('mark.ws-cd-hl').length : 0;
    if (clr) {
      clr.style.display = cnt > 0 ? 'inline-flex' : 'none';
      clr.textContent = pracState?.mode === 'exam' ? 'Xoá highlight' : `Xóa ${cnt} màu`;
    }
    if (optClr) {
      optClr.style.display = cnt > 0 ? 'block' : 'none';
      optClr.textContent = `Xóa toàn bộ ${cnt} highlight`;
    }
  }

  function hidePromptHighlightBar() {
    const bar = document.getElementById('ws-hl-float-bar');
    if (bar) bar.classList.remove('open');
  }

  function onPromptSelectionChange() {
    const box = document.getElementById('ws-ins-prompt-text');
    const bar = document.getElementById('ws-hl-float-bar');
    if (!box || !bar) return;
    const sel = window.getSelection?.();
    if (!sel || sel.isCollapsed || !sel.rangeCount) {
      bar.classList.remove('open');
      return;
    }
    const range = sel.getRangeAt(0);
    if (!box.contains(range.commonAncestorContainer) || !sel.toString().trim()) {
      bar.classList.remove('open');
      return;
    }
    const rect = range.getBoundingClientRect();
    const top = Math.max(12, rect.top - 46);
    const barW = pracState?.mode === 'exam' ? 190 : 230;
    const left = Math.max(12, Math.min(window.innerWidth - barW, rect.left + rect.width / 2 - barW / 2));
    bar.style.top = `${top}px`;
    bar.style.left = `${left}px`;
    bar.classList.add('open');
  }

  function applyPromptHighlight(colorId) {
    const box = document.getElementById('ws-ins-prompt-text');
    const sel = window.getSelection?.();
    if (!box || !sel || sel.isCollapsed || !sel.rangeCount) {
      hidePromptHighlightBar();
      return;
    }
    const range = sel.getRangeAt(0);
    if (!box.contains(range.commonAncestorContainer)) {
      hidePromptHighlightBar();
      return;
    }
    const chosenColor = pracState?.mode === 'exam' ? 'yellow' : (colorId || pracState?.activePen || 'yellow');
    if (pracState && colorId) pracState.activePen = colorId;
    const mark = document.createElement('mark');
    mark.className = 'ws-cd-hl';
    mark.setAttribute('data-hl-color', chosenColor);
    mark.title = 'Nhấn để gỡ highlight';
    try {
      const frag = range.extractContents();
      mark.appendChild(frag);
      range.insertNode(mark);
    } catch (_) {
      hidePromptHighlightBar();
      return;
    }
    sel.removeAllRanges();
    hidePromptHighlightBar();
    saveCurrentPromptHighlightHtml();
    syncPromptHighlightBadge();
    document.querySelectorAll('#ws-hl-float-bar .prac-pop-dot, #ws-prac-opt-pop .prac-pop-dot').forEach((d) => {
      d.classList.toggle('is-active', d.getAttribute('data-pen') === chosenColor);
    });
  }

  function clearPromptHighlights() {
    const box = document.getElementById('ws-ins-prompt-text');
    if (!box) return;
    box.querySelectorAll('mark.ws-cd-hl').forEach((m) => {
      const parent = m.parentNode;
      while (m.firstChild) parent.insertBefore(m.firstChild, m);
      parent.removeChild(m);
    });
    box.normalize();
    hidePromptHighlightBar();
    saveCurrentPromptHighlightHtml();
    syncPromptHighlightBadge();
  }

  function switchFullPart(partNum) {
    if (!pracState || !pracState.isFull || pracState.activePart === partNum) return;
    saveCurrentPromptHighlightHtml();
    const curEd = document.getElementById('ws-prac-editor');
    const curPlan = document.getElementById('ws-plan-notes');
    if (curEd) pracState.drafts[pracState.activePart] = curEd.value;
    if (curPlan) pracState.plans[pracState.activePart] = curPlan.value;
    pracState.activePart = partNum;
    pracState.prompt = partNum === 1 ? pracState.part1 : pracState.part2;
    renderActivePracticeRoom();
  }

  function copyVocabChip(btn, text) {
    if (!text) return;
    try { navigator.clipboard?.writeText(text); } catch (_) {}
    if (btn) {
      btn.classList.add('is-copied');
      setTimeout(() => btn.classList.remove('is-copied'), 900);
    }
    toast(`Đã sao chép cụm từ: "${text}"`);
  }

  function buildPracStudyGuideHtml(p, isTask1) {
    if (!p || isTask1) return '';
    const paras = cleanPromptParaphrases(p);
    return `
      <div class="ws-stu-guide">
        ${p.review ? `<div class="ws-stu-sec"><div class="ws-stu-sec-lbl">Phân tích hướng đi đề bài</div><p class="ws-stu-p">${esc(p.review)}</p></div>` : ''}
        ${p.bodyGuide?.length ? `
          <div class="ws-stu-sec">
            <div class="ws-stu-sec-lbl">Gợi ý triển khai 2 đoạn Body</div>
            <ul class="ws-stu-list">${p.bodyGuide.map((g) => `<li>${esc(g)}</li>`).join('')}</ul>
          </div>` : ''}
        ${paras.length ? `
          <div class="ws-stu-sec">
            <div class="ws-stu-sec-lbl">Gợi ý Paraphrase đề thi</div>
            <div class="ws-stu-chips">${paras.slice(0, 6).map((v) => `<button type="button" class="ws-stu-chip" onclick="WritingStudio.copyVocabChip(this, '${esc(v).replace(/'/g, "\\'")}')">${esc(v)}</button>`).join('')}</div>
          </div>` : ''}
      </div>
    `;
  }

  function computePracLiveChecksHtml(rawText, isTask1) {
    const v = String(rawText || '').trim();
    const wc = v ? v.split(/\s+/).length : 0;
    const paras = v ? v.split(/\n+/).map((x) => x.trim()).filter(Boolean) : [];
    const sents = v ? v.split(/[.!?]+/).map((x) => x.trim()).filter(Boolean) : [];
    const avgLen = sents.length ? Math.round(wc / sents.length) : 0;
    const minW = isTask1 ? 150 : 250;
    const hasLinkers = /\b(overall|however|furthermore|moreover|in contrast|whereas|meanwhile|consequently|therefore|nevertheless|in addition|on the other hand|while|although|specifically|for instance|for example)\b/i.test(v);
    const checks = [
      { ok: wc >= minW, lbl: `Độ dài chuẩn Cambridge (≥ ${minW} từ)`, val: `${wc}/${minW} từ` },
      { ok: paras.length >= 4, lbl: isTask1 ? 'Bố cục 4 đoạn (Intro · Overview · Body 1 · Body 2)' : 'Bố cục 4 đoạn (Intro · Body 1 · Body 2 · Conclusion)', val: `${paras.length}/4 đoạn` },
      { ok: sents.length >= 4 && avgLen >= 13 && avgLen <= 27, lbl: 'Độ dài câu cân đối (13–27 từ/câu)', val: sents.length ? `~${avgLen} từ/câu` : 'Chưa có câu' },
      { ok: hasLinkers, lbl: isTask1 ? 'Có từ tín hiệu Overview & So sánh (overall, whereas...)' : 'Có từ nối học thuật (however, furthermore, consequently...)', val: hasLinkers ? 'Đã dùng' : 'Nên bổ sung' }
    ];
    return checks.map((c) => `
      <div class="ws-stu-check-row ${c.ok ? 'is-pass' : ''}">
        <span class="ws-stu-check-dot" aria-hidden="true">${c.ok ? '✓' : '○'}</span>
        <span class="ws-stu-check-lbl">${c.lbl}</span>
        <span class="ws-stu-check-val tabular">${c.val}</span>
      </div>
    `).join('');
  }

  function renderActivePracticeRoom() {
    if (!pracState) return;
    const isExam = pracState.mode === 'exam';
    const isPractice = !isExam;
    const isFull = Boolean(pracState.isFull);
    const activePart = pracState.activePart || 2;
    const isTask1 = activePart === 1;
    const p = pracState.prompt;
    const minWords = isTask1 ? 150 : 250;
    const initContrast = pracState.contrast;
    const currentDraft = pracState.drafts?.[activePart] || '';
    const currentPlan = pracState.plans?.[activePart] ?? getPlanTemplateForPart(isTask1);
    const savedHighlightHtml = pracState.promptHighlights?.[activePart] || null;
    const hlMatches = savedHighlightHtml ? (savedHighlightHtml.match(/ws-cd-hl/g) || []).length : 0;
    const hasHighlights = hlMatches > 0;
    const activeTab = pracState.drawerTab || 'plan';

    const wcOf = (s) => { const v = String(s || '').trim(); return v ? v.split(/\s+/).length : 0; };
    const curWc = wcOf(currentDraft);
    const progPct = Math.min(100, Math.round((curWc / minWords) * 100));

    const activeDrawerTab = activeTab === 'check' ? 'check' : 'plan';
    const icoOutline = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="M9 12h6"/><path d="M9 16h4"/></svg>';
    const icoCheck = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="m9 11 3 3L22 4"/></svg>';
    const studyDrawerHtml = isPractice ? `
      <div class="ws-prac-studio-drawer" id="ws-ins-plan-card">
        <div class="ws-stu-head">
          <div class="ws-stu-tabs" role="tablist" aria-label="Công cụ trợ học Writing">
            <button type="button" role="tab" class="ws-stu-tab ${activeDrawerTab === 'plan' && pracState.planningOpen ? 'active' : ''}" data-drawer-tab="plan" onclick="WritingStudio.setPracDrawerTab('plan')">${icoOutline}<span>Dàn ý</span></button>
            <button type="button" role="tab" class="ws-stu-tab ${activeDrawerTab === 'check' && pracState.planningOpen ? 'active' : ''}" data-drawer-tab="check" onclick="WritingStudio.setPracDrawerTab('check')">${icoCheck}<span>Tự kiểm tra</span></button>
          </div>
          <button type="button" class="ws-stu-toggle" id="ws-ins-plan-toggle" onclick="WritingStudio.togglePracPlan()">${pracState.planningOpen ? 'Thu gọn ▴' : 'Mở trợ học ▾'}</button>
        </div>
        <div class="ws-stu-body ${pracState.planningOpen ? '' : 'is-collapsed'}" id="ws-ins-plan-body">
          <div class="ws-stu-pane ${activeDrawerTab === 'plan' ? 'active' : ''}" data-drawer-pane="plan">
            <div class="ws-stu-plan-bar">
              <span>Khung dàn ý nhanh (${isTask1 ? 'Task 1 · 150+ từ' : 'Task 2 · 250+ từ'})</span>
              <button type="button" class="ws-ins-plan-btn" onclick="WritingStudio.clearPracPlan()">Đặt lại khung</button>
            </div>
            <textarea class="ws-ins-plan-ta ws-plan-single-ta" id="ws-plan-notes" spellcheck="false" oninput="WritingStudio.savePracPlanDraft(this.value)">${esc(currentPlan)}</textarea>
          </div>
          <div class="ws-stu-pane ${activeDrawerTab === 'check' ? 'active' : ''}" data-drawer-pane="check">
            <div class="ws-stu-checks" id="ws-prac-live-checks">${computePracLiveChecksHtml(currentDraft, isTask1)}</div>
          </div>
        </div>
      </div>
    ` : '';

    const task1ChartBlockHtml = (isTask1 && (p.imageUrl || p.chartData)) ? `
      <div class="wt1-room-chart-card">
        <div class="wt1-room-chart-head">
          <strong>${p.source ? `${esc(p.source)} · ` : ''}${esc(p.type)} · ${esc(p.title)}</strong>
          <button type="button" class="ws-ins-plan-btn" onclick="WritingStudio.openTask1ChartZoom('${esc(p.id)}')">${WS_UI_SVG.zoomIn}<span>Phóng to biểu đồ</span></button>
        </div>
        ${renderTask1VisualHtml(p, false)}
      </div>
    ` : '';

    const headerBrandHtml = isExam
      ? `<span class="ins-brand-mark">IELTS</span>`
      : `
        <button type="button" class="prac-back-btn" onclick="WritingStudio.requestExitPractice()" title="Quay về kho đề Writing" aria-label="Quay về kho đề">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>
          <span>Kho đề</span>
        </button>
        <span class="prac-totoro-ico" aria-hidden="true">
          <svg viewBox="0 0 36 36" fill="none">
            <path d="M12.5 13L10 6.5C9.7 5.7 10.6 5.2 11.2 5.7L15.4 9.2" fill="#637067" stroke="#2F3B34" stroke-width="1.4" stroke-linejoin="round"/>
            <path d="M23.5 13L26 6.5C26.3 5.7 25.4 5.2 24.8 5.7L20.6 9.2" fill="#637067" stroke="#2F3B34" stroke-width="1.4" stroke-linejoin="round"/>
            <path d="M18 8.6C18 6.4 19.9 5.3 21.8 5.8C21.3 7.8 19.7 9 18 8.6Z" fill="#4E724D" stroke="#2F4D31" stroke-width="1" stroke-linejoin="round"/>
            <path d="M9.5 23.5C9.5 15.2 13 10.2 18 10.2C23 10.2 26.5 15.2 26.5 23.5C26.5 28.4 23 30.8 18 30.8C13 30.8 9.5 28.4 9.5 23.5Z" fill="#6B756D" stroke="#2F3B34" stroke-width="1.4"/>
            <ellipse cx="18" cy="24.5" rx="6.4" ry="4.6" fill="#EFE6D8"/>
            <path d="M14.4 23.6L15.6 22.3L16.8 23.6M17.2 23.2L18.2 22L19.2 23.2M19.6 23.6L20.8 22.3L22 23.6" stroke="#5D645E" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
            <circle cx="14.6" cy="16.2" r="1.65" fill="#FFFDF8"/><circle cx="14.8" cy="16.2" r="0.85" fill="#232B26"/>
            <circle cx="21.4" cy="16.2" r="1.65" fill="#FFFDF8"/><circle cx="21.2" cy="16.2" r="0.85" fill="#232B26"/>
            <ellipse cx="18" cy="17.1" rx="1.25" ry="0.65" fill="#232B26"/>
          </svg>
        </span>
      `;

    const headerAcChipHtml = `
      <span class="rp-ac-shield" id="ws-prac-ac-pill" title="Chống gian lận đang bật: theo dõi rời tab (tối đa 2 lần) · Cho phép Copy/Paste chuẩn CD-IELTS">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
        <span id="ws-prac-ac-text">Anti-Cheat</span>
      </span>
    `;

    const practiceTimerHtml = `
      <div class="prac-timer-pill" id="ws-prac-timer-pill">
        <span class="prac-live-dot ${pracState.paused ? 'is-paused' : ''}" id="ws-prac-live-dot" aria-hidden="true"></span>
        ${pracState.showTimer !== false ? `
          <button type="button" class="ins-hdr-timer" id="ws-prac-timer" onclick="event.stopPropagation(); WritingStudio.togglePracPause()" title="Bấm để tạm dừng / tiếp tục đồng hồ">
            <span class="tabular">${fmtMmSs(pracState.secsLeft)}</span>
            ${pracState.paused ? '<span class="ins-paused-tag">PAUSED</span>' : ''}
          </button>
        ` : `<span class="prac-timer-hidden-lbl" id="ws-prac-timer">Tự do</span>`}
        <button type="button" class="prac-timer-eye" onclick="event.stopPropagation(); WritingStudio.togglePracTimerVisibility()" title="${pracState.showTimer !== false ? 'Ẩn đồng hồ (luyện tự do)' : 'Hiện đồng hồ đếm ngược'}" aria-label="Ẩn/Hiện đồng hồ">
          ${pracState.showTimer !== false
            ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>'
            : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c6.5 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3.5 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/></svg>'}
        </button>
      </div>
    `;

    const practiceOptionsHtml = `
      <div class="prac-pop-wrap" onclick="event.stopPropagation()">
        <button type="button" class="prac-hdr-btn ${pracState.optionsOpen ? 'active' : ''}" id="ws-prac-opt-btn" onclick="WritingStudio.togglePracOptions()" title="Tùy chỉnh nền giấy, cỡ chữ &amp; màu Highlight Pastel" aria-label="Giao diện">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85.997 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
          <span>Giao diện</span>
        </button>
        <div class="prac-popover ${pracState.optionsOpen ? 'open' : ''}" id="ws-prac-opt-pop" role="dialog" aria-label="Tùy chỉnh phòng luyện viết">
          <div class="prac-pop-lbl">Nền giấy làm bài</div>
          <div class="prac-pop-seg ws-pop-seg-4" style="margin-bottom:12px;">
            <button type="button" class="prac-seg-btn ${initContrast === 'totoro' ? 'active' : ''}" data-contrast="totoro" onclick="WritingStudio.setPracContrast('totoro')">Washi</button>
            <button type="button" class="prac-seg-btn ${initContrast === 'cd' ? 'active' : ''}" data-contrast="cd" onclick="WritingStudio.setPracContrast('cd')">Trắng</button>
            <button type="button" class="prac-seg-btn ${initContrast === 'sepia' ? 'active' : ''}" data-contrast="sepia" onclick="WritingStudio.setPracContrast('sepia')">Sương</button>
            <button type="button" class="prac-seg-btn ${initContrast === 'dark' ? 'active' : ''}" data-contrast="dark" onclick="WritingStudio.setPracContrast('dark')">Tối</button>
          </div>
          <div class="prac-pop-lbl">Cỡ chữ viết bài</div>
          <div class="prac-pop-seg" style="margin-bottom:12px;">
            <button type="button" class="prac-seg-btn ${pracState.textSize === 'regular' ? 'active' : ''}" data-size="regular" onclick="WritingStudio.setPracTextSize('regular')">Vừa</button>
            <button type="button" class="prac-seg-btn ${pracState.textSize === 'large' ? 'active' : ''}" data-size="large" onclick="WritingStudio.setPracTextSize('large')">Lớn</button>
            <button type="button" class="prac-seg-btn ${pracState.textSize === 'xlarge' ? 'active' : ''}" data-size="xlarge" onclick="WritingStudio.setPracTextSize('xlarge')">Rất lớn</button>
          </div>
          <div class="prac-pop-lbl">Bút Highlight Pastel (bôi đen trên đề)</div>
          <div class="ws-opt-pen-row">
            ${WS_PASTEL_PENS.map((pen) => `
              <button type="button" class="prac-pop-dot ${(pracState.activePen || 'yellow') === pen.id ? 'is-active' : ''}"
                data-pen="${pen.id}" style="--swatch:${pen.swatch};" title="${esc(pen.name)} — ${esc(pen.role)}"
                onclick="WritingStudio.applyPromptHighlight('${pen.id}')"></button>
            `).join('')}
          </div>
          <button type="button" class="prac-pop-danger-btn" id="ws-opt-hl-clear" style="margin-top:10px;display:${hasHighlights ? 'block' : 'none'};"
            onclick="WritingStudio.clearPromptHighlights(); WritingStudio.togglePracOptions(false);">Xóa toàn bộ ${hlMatches} highlight</button>
        </div>
      </div>
    `;

    const examOptionsHtml = `
      <div class="ws-ins-opt-wrap" onclick="event.stopPropagation()">
        <button type="button" class="ins-hdr-ico" id="ws-prac-opt-btn" onclick="WritingStudio.togglePracOptions()" title="Màu sắc &amp; Cỡ chữ" aria-label="Options">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
        </button>
        <div class="ws-ins-opt-pop" id="ws-prac-opt-pop">
          <div class="ws-ins-opt-group">
            <div class="ws-ins-opt-lbl">Contrast</div>
            <div class="ws-ins-opt-grid">
              <button type="button" class="ws-ins-opt-choice ${initContrast === 'cd' ? 'active' : ''}" data-contrast="cd" onclick="WritingStudio.setPracContrast('cd')">Black on White</button>
              <button type="button" class="ws-ins-opt-choice ${initContrast === 'totoro' ? 'active' : ''}" data-contrast="totoro" onclick="WritingStudio.setPracContrast('totoro')">Totoro Washi</button>
              <button type="button" class="ws-ins-opt-choice ${initContrast === 'dark' ? 'active' : ''}" data-contrast="dark" onclick="WritingStudio.setPracContrast('dark')">White on Black</button>
              <button type="button" class="ws-ins-opt-choice ${initContrast === 'yellow' ? 'active' : ''}" data-contrast="yellow" onclick="WritingStudio.setPracContrast('yellow')">Yellow on Black</button>
            </div>
          </div>
          <div class="ws-ins-opt-group">
            <div class="ws-ins-opt-lbl">Text size</div>
            <div class="ws-ins-opt-row">
              <button type="button" class="ws-ins-opt-choice ${pracState.textSize === 'regular' ? 'active' : ''}" data-size="regular" onclick="WritingStudio.setPracTextSize('regular')">Regular</button>
              <button type="button" class="ws-ins-opt-choice ${pracState.textSize === 'large' ? 'active' : ''}" data-size="large" onclick="WritingStudio.setPracTextSize('large')">Large</button>
              <button type="button" class="ws-ins-opt-choice ${pracState.textSize === 'xlarge' ? 'active' : ''}" data-size="xlarge" onclick="WritingStudio.setPracTextSize('xlarge')">Extra large</button>
            </div>
          </div>
        </div>
      </div>
      <button type="button" class="ins-hdr-exit" onclick="WritingStudio.requestExitPractice()">Thoát</button>
    `;

    const hideEditorAfterGrade = Boolean(pracState.submitted && pracState.lastResultHtml && !pracState.showSubmittedEditor);
    const rightEditorHtml = `
      <div class="ws-ins-editor-wrap" id="ws-ins-editor-wrap" style="${hideEditorAfterGrade ? 'display:none;' : ''}">
        <textarea class="ws-ins-editor" id="ws-prac-editor" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off"
          aria-label="IELTS Writing Task ${activePart} response"
          ${pracState.submitted ? 'readonly' : ''}
          placeholder="${isExam ? '' : (isTask1 ? 'Bắt đầu viết bài mô tả biểu đồ Task 1 (Intro → Overview → Body 1 → Body 2)...' : 'Bắt đầu viết bài luận Task 2 tại đây...')}"
          oninput="WritingStudio.updatePracWC()">${esc(currentDraft)}</textarea>
        <div class="ws-ins-wc-row">
          <div class="ws-wc-left-grp">
            <span class="ws-ins-wc-val tabular" id="ws-prac-wc">${isExam ? 'Words: 0' : `Words: 0 / ${minWords}`}</span>
            ${isPractice ? `<span class="ws-ins-wc-meta tabular" id="ws-prac-wc-meta">0 đoạn</span>` : ''}
          </div>
          ${isPractice ? `
            <div class="ws-wc-right-grp">
              <span class="ws-prac-autosave" id="ws-prac-autosave">Tự động lưu nháp</span>
              <span class="ws-ins-wc-sub tabular" id="ws-prac-wc-note">Thiếu ${minWords} từ</span>
            </div>` : ''}
        </div>
      </div>
    `;

    const p1Wc = wcOf(pracState.drafts?.[1]);
    const p2Wc = wcOf(pracState.drafts?.[2]);

    const footerPartsHtml = isFull
      ? `
        <button type="button" class="ws-ins-part-tab ${activePart === 1 ? 'is-active' : ''}" onclick="WritingStudio.switchFullPart(1)">
          <span class="ws-ins-part-bar ${p1Wc >= 150 ? 'is-ready' : ''}" id="ws-ins-part-bar-1"></span>
          <span class="ins-part-lbl">Part 1</span>
          <span class="ws-ins-footer-wc tabular" id="ws-prac-footer-wc-1">${p1Wc} / 150w</span>
        </button>
        <button type="button" class="ws-ins-part-tab ${activePart === 2 ? 'is-active' : ''}" onclick="WritingStudio.switchFullPart(2)">
          <span class="ws-ins-part-bar ${p2Wc >= 250 ? 'is-ready' : ''}" id="ws-ins-part-bar-2"></span>
          <span class="ins-part-lbl">Part 2</span>
          <span class="ws-ins-footer-wc tabular" id="ws-prac-footer-wc-2">${p2Wc} / 250w</span>
        </button>
      `
      : `
        <div class="ws-ins-part-tab is-active" id="ws-ins-part-tab">
          <span class="ws-ins-part-bar" id="ws-ins-part-bar"></span>
          <span class="ins-part-lbl">Part ${activePart}</span>
          <span class="ws-ins-footer-wc tabular" id="ws-prac-footer-wc">0 words</span>
        </div>
      `;

    const hdrTitle = isFull
      ? (isExam ? `Test taker · Full Academic Writing (Part ${activePart})` : `Writing Studio · Full Test 60p (Part ${activePart})`)
      : (isExam ? `Test taker · Academic Writing Task ${activePart}` : `Writing Studio · Luyện tập Task ${activePart}`);

    const practicePartMetaHtml = isPractice
      ? `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;padding-bottom:7px;border-bottom:1px dashed var(--border);">
          <span style="display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--ink-2);">
            <strong style="padding:2px 8px;border-radius:6px;background:rgba(47,107,74,0.11);color:var(--accent);font-size:11.5px;letter-spacing:0.02em;">Part ${activePart}</strong>
            <span>${isTask1 ? 'Spend ~20 mins · Write at least 150 words' : 'Spend ~40 mins · Write at least 250 words'}</span>
          </span>
          ${isFull ? `
            <div style="display:inline-flex;gap:4px;">
              <button type="button" class="btn" style="padding:3px 9px;font-size:11.5px;${activePart === 1 ? 'background:var(--accent);color:#fff;border-color:var(--accent);' : ''}" onclick="WritingStudio.switchFullPart(1)">Part 1 · <span id="ws-prac-footer-wc-1">${p1Wc}/150w</span></button>
              <button type="button" class="btn" style="padding:3px 9px;font-size:11.5px;${activePart === 2 ? 'background:var(--accent);color:#fff;border-color:var(--accent);' : ''}" onclick="WritingStudio.switchFullPart(2)">Part 2 · <span id="ws-prac-footer-wc-2">${p2Wc}/250w</span></button>
            </div>
          ` : ''}
        </div>
      `
      : '';

    const leftInnerHtml = `
      ${practicePartMetaHtml}
      <div class="ws-ins-lead-row">
        <p class="ws-ins-lead">${isTask1 ? 'Summarise the visual information below:' : 'Write about the following topic:'}</p>
        <button type="button" class="${isPractice ? 'prac-eyebrow-clear' : 'ws-hl-clear-btn'}" id="ws-hl-clear-btn" style="display:${hasHighlights ? 'inline-flex' : 'none'};" onclick="WritingStudio.clearPromptHighlights()" title="Xoá toàn bộ vùng highlight trên đề">${isPractice ? `Xóa ${hlMatches} màu` : 'Xoá highlight'}</button>
      </div>
      <div class="ws-ins-prompt-text" id="ws-ins-prompt-text" title="Bôi đen từ khóa trên đề để Highlight như thi máy CD-IELTS" onmouseup="WritingStudio.onPromptSelectionChange()">${savedHighlightHtml || esc(p.prompt)}</div>
      ${task1ChartBlockHtml}
      <p class="ws-ins-inst">${esc(p.instruction || (isTask1 ? 'Summarise the information by selecting and reporting the main features, and make comparisons where relevant. Write at least 150 words.' : 'Give reasons for your answer and include any relevant examples from your own knowledge or experience. Write at least 250 words.'))}</p>
      ${studyDrawerHtml}
    `;

    const pracBounds = getSplitBounds(isTask1);
    const splitBodyHtml = isPractice
      ? `
        <div class="prac-sheet-shell" id="ws-ins-left" style="flex: 0 0 ${pracState.splitRatio}%;">
          <section class="ins-pane ins-pane-left ws-ins-left">${leftInnerHtml}</section>
        </div>
        <div class="ins-resizer" id="ws-ins-resizer" role="separator" aria-orientation="vertical" aria-label="Kéo để chỉnh tỉ lệ khung đề và khung viết" aria-valuemin="${pracBounds.min}" aria-valuemax="${pracBounds.max}" aria-valuenow="${Math.round(pracState.splitRatio)}" tabindex="0" title="Kéo qua lại · Nhấp đúp để đặt lại tỉ lệ chuẩn" onpointerdown="WritingStudio.startPracResize(event)" ondblclick="WritingStudio.resetPracSplit()" onkeydown="WritingStudio.onPracResizerKey(event)">
          <span class="ins-resizer-box" aria-hidden="true"></span>
        </div>
        <div class="prac-sheet-shell prac-sheet-right">
          <section class="ins-pane ins-pane-right ws-ins-right" id="ws-ins-right">
            ${rightEditorHtml}
            <div id="ws-prac-result" class="ws-ins-result-card" style="${pracState.lastResultHtml ? 'display:block;' : ''}">${pracState.lastResultHtml || ''}</div>
          </section>
        </div>
      `
      : `
        <section class="ins-pane ins-pane-left ws-ins-left" id="ws-ins-left" style="flex: 0 0 ${pracState.splitRatio}%;">${leftInnerHtml}</section>
        <div class="ins-resizer" id="ws-ins-resizer" role="separator" aria-orientation="vertical" aria-label="Resize prompt and editor" aria-valuemin="${pracBounds.min}" aria-valuemax="${pracBounds.max}" aria-valuenow="${Math.round(pracState.splitRatio)}" tabindex="0" title="Kéo để chia lại khung đề và khung viết" onpointerdown="WritingStudio.startPracResize(event)" ondblclick="WritingStudio.resetPracSplit()" onkeydown="WritingStudio.onPracResizerKey(event)">
          <span class="ins-resizer-box" aria-hidden="true">↔</span>
        </div>
        <section class="ins-pane ins-pane-right ws-ins-right" id="ws-ins-right">
          ${rightEditorHtml}
          <div id="ws-prac-result" class="ws-ins-result-card" style="${pracState.lastResultHtml ? 'display:block;' : ''}">${pracState.lastResultHtml || ''}</div>
        </section>
      `;

    const hlFloatBarHtml = isPractice
      ? `
        <div class="ws-hl-float-bar ins-sel-popover is-practice" id="ws-hl-float-bar" role="toolbar" aria-label="Highlight màu pastel">
          <div class="prac-pop-swatches">
            ${WS_PASTEL_PENS.map((pen) => `
              <button type="button" class="prac-pop-dot ${(pracState.activePen || 'yellow') === pen.id ? 'is-active' : ''}"
                data-pen="${pen.id}" style="--swatch:${pen.swatch};" title="${esc(pen.name)} — ${esc(pen.role)}"
                onmousedown="event.preventDefault()" onclick="WritingStudio.applyPromptHighlight('${pen.id}')"></button>
            `).join('')}
          </div>
          <div class="prac-pop-divider" aria-hidden="true"></div>
          <button type="button" class="prac-pop-clear" onmousedown="event.preventDefault()" onclick="WritingStudio.clearPromptHighlights()">Xóa</button>
        </div>
      `
      : `
        <div class="ws-hl-float-bar" id="ws-hl-float-bar" role="toolbar" aria-label="Prompt Highlight">
          <button type="button" onmousedown="event.preventDefault()" onclick="WritingStudio.applyPromptHighlight('yellow')">🖍 Highlight</button>
          <button type="button" onmousedown="event.preventDefault()" onclick="WritingStudio.clearPromptHighlights()">✕ Gỡ tất cả</button>
        </div>
      `;

    const room = document.getElementById('ws-practice-room');
    if (!room) return;
    const isCoachReview = Boolean(pracState.submitted && pracState.lastResultHtml && !pracState.showSubmittedEditor);
    const hideRoomHeaderForUnifiedBar = Boolean(isCoachReview && !isFull);
    room.className = `ws-exam-room open ins-shell ${isPractice ? 'ins-mode-practice is-practice' : 'is-exam'}${pracState.submitted ? ' is-submitted' : ''}${isCoachReview ? ' is-coach-review' : ''} ins-contrast-${initContrast} ins-size-${pracState.textSize || 'regular'}`;
    room.innerHTML = `
      <div class="ins-main-col" onclick="WritingStudio.togglePracOptions(false)">
        <header class="ins-header ${isExam ? '' : 'ws-prac-custom-hdr'}"${hideRoomHeaderForUnifiedBar ? ' style="display:none;"' : ''}>
          <div class="ins-hdr-left">
            ${headerBrandHtml}
            <div class="ins-hdr-meta">
              <div class="ins-hdr-title">${hdrTitle}</div>
              ${isExam ? `
                <button type="button" class="ins-hdr-timer" id="ws-prac-timer" onclick="event.stopPropagation(); WritingStudio.togglePracTimerExact()" title="Nhấn để hiện / ẩn số giây">
                  <span>${Math.ceil(pracState.secsLeft / 60)} minutes remaining</span>
                </button>` : ''}
            </div>
          </div>
          <div class="ins-hdr-right">
            ${isPractice ? `<button type="button" class="prac-hdr-btn ${pracState.promptCollapsed ? 'active' : ''}" id="ws-prac-toggle-prompt" onclick="WritingStudio.togglePracPromptCollapse()" title="${pracState.promptCollapsed ? 'Hiện khung đề bài' : 'Thu gọn khung đề bài để xem bài rộng hơn'}" aria-pressed="${pracState.promptCollapsed ? 'true' : 'false'}">${WS_UI_SVG.panelLeft}<span>${pracState.promptCollapsed ? 'Hiện đề' : 'Ẩn đề'}</span></button>` : ''}
            ${isPractice ? practiceTimerHtml : ''}
            ${headerAcChipHtml}
            ${isPractice ? practiceOptionsHtml : examOptionsHtml}
            ${isPractice ? `<button type="button" class="ins-submit-check-btn is-totoro-submit prac-submit-pill" id="ws-prac-submit" style="padding:6px 14px;font-size:12.5px;min-height:32px;" onclick="${pracState.submitted ? 'WritingStudio.retryCurrentPracticePrompt()' : 'WritingStudio.submitPracticeEssay(false)'}" title="${pracState.submitted ? 'Viết lại đề này từ đầu' : 'Nộp bài &amp; Chấm điểm'}" aria-label="Submit">${pracState.submitted ? '↻ Viết lại' : (isFull ? 'Nộp 2 Part →' : 'Nộp bài →')}</button>` : ''}
          </div>
        </header>

        ${isExam ? `
          <div class="ins-part-banner">
            <strong>Part ${activePart}</strong>
            <span>${isTask1 ? 'You should spend about 20 minutes on this task. Write at least 150 words.' : 'You should spend about 40 minutes on this task. Write at least 250 words.'}</span>
          </div>
        ` : ''}

        <div class="ins-split-body${pracState.promptCollapsed ? ' is-prompt-collapsed' : ''}" id="ws-ins-split" style="${isPractice ? 'padding:6px;gap:0;' : ''}">${splitBodyHtml}</div>

        ${isExam ? `
          <footer class="ins-footer">
            <div class="ins-footer-parts">${footerPartsHtml}</div>
            <button type="button" class="ins-submit-check-btn" id="ws-prac-submit" onclick="${pracState.submitted ? 'WritingStudio.closePracticeRoom()' : 'WritingStudio.submitPracticeEssay(false)'}" title="${pracState.submitted ? 'Quay về kho đề' : 'Nộp bài / Submit'}" aria-label="Submit">${pracState.submitted ? '←' : '✓'}</button>
          </footer>
        ` : ''}

        ${hlFloatBarHtml}
      </div>
    `;

    const promptBoxEl = document.getElementById('ws-ins-prompt-text');
    if (promptBoxEl) {
      promptBoxEl.addEventListener('click', (ev) => {
        const mk = ev.target.closest?.('mark.ws-cd-hl');
        if (!mk) return;
        const parent = mk.parentNode;
        while (mk.firstChild) parent.insertBefore(mk.firstChild, mk);
        parent.removeChild(mk);
        promptBoxEl.normalize();
        saveCurrentPromptHighlightHtml();
        syncPromptHighlightBadge();
      });
    }

    document.body.classList.add('rp-exam-fullscreen');
    updatePracTimerDisplay();
    updatePracWC();
    if (!pracState.submitted) setTimeout(() => document.getElementById('ws-prac-editor')?.focus(), 40);
  }

  function savePracPlanDraft(val) {
    if (!pracState) return;
    pracState.plans[pracState.activePart || 2] = String(val || '');
    savePracDraftToStorage();
  }

  function updatePracTimerDisplay() {
    if (!pracState) return;
    const el = document.getElementById('ws-prac-timer');
    if (!el) return;
    const secs = Math.max(0, pracState.secsLeft);
    if (pracState.mode === 'practice') {
      if (pracState.showTimer === false) {
        el.textContent = 'Tự do';
      } else {
        el.innerHTML = `<span class="tabular">${fmtMmSs(secs)}</span>${pracState.paused ? ' <span class="ins-paused-tag">PAUSED</span>' : ''}`;
      }
      document.getElementById('ws-prac-live-dot')?.classList.toggle('is-paused', Boolean(pracState.paused));
      el.classList.toggle('is-warn', secs <= 600 && secs > 300);
      el.classList.toggle('is-critical', secs <= 300);
      return;
    }
    const mins = Math.ceil(secs / 60);
    const mainTxt = mins === 1 ? '1 minute remaining' : `${mins} minutes remaining`;
    el.innerHTML = pracState.showExactSec
      ? `<span>${mainTxt}</span> <span class="ins-timer-exact">(${fmtMmSs(secs)})</span>`
      : `<span>${mainTxt}</span>`;
    el.classList.toggle('is-warn', secs <= 600 && secs > 300);
    el.classList.toggle('is-critical', secs <= 300);
  }

  function togglePracTimerExact() {
    if (!pracState) return;
    pracState.showExactSec = !pracState.showExactSec;
    updatePracTimerDisplay();
  }

  function togglePracPause() {
    if (!pracState || pracState.mode !== 'practice' || pracState.submitted) return;
    pracState.paused = !pracState.paused;
    updatePracTimerDisplay();
  }

  function togglePracTimerVisibility() {
    if (!pracState || pracState.mode !== 'practice') return;
    pracState.showTimer = pracState.showTimer === false ? true : false;
    renderActivePracticeRoom();
  }

  function togglePracOptions(forceVal) {
    if (!pracState) return;
    pracState.optionsOpen = typeof forceVal === 'boolean' ? forceVal : !pracState.optionsOpen;
    document.getElementById('ws-prac-opt-pop')?.classList.toggle('open', pracState.optionsOpen);
    document.getElementById('ws-prac-opt-btn')?.classList.toggle('active', pracState.optionsOpen);
  }

  function setPracContrast(c) {
    if (!pracState) return;
    pracState.contrast = c;
    const room = document.getElementById('ws-practice-room');
    if (room) {
      room.classList.remove('ins-contrast-cd', 'ins-contrast-totoro', 'ins-contrast-sepia', 'ins-contrast-dark', 'ins-contrast-yellow');
      room.classList.add(`ins-contrast-${c}`);
    }
    document.querySelectorAll('#ws-prac-opt-pop [data-contrast]').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-contrast') === c);
    });
  }

  function setPracTextSize(sz) {
    if (!pracState) return;
    pracState.textSize = sz;
    const room = document.getElementById('ws-practice-room');
    if (room) {
      room.classList.remove('ins-size-regular', 'ins-size-large', 'ins-size-xlarge');
      room.classList.add(`ins-size-${sz}`);
    }
    document.querySelectorAll('#ws-prac-opt-pop [data-size]').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-size') === sz);
    });
  }

  function syncPracDrawerDom() {
    if (!pracState) return;
    const body = document.getElementById('ws-ins-plan-body');
    const btn = document.getElementById('ws-ins-plan-toggle');
    const tab = pracState.drawerTab || 'plan';
    if (body) body.classList.toggle('is-collapsed', !pracState.planningOpen);
    if (btn) btn.textContent = pracState.planningOpen ? 'Thu gọn ▴' : 'Mở trợ học ▾';
    document.querySelectorAll('#ws-ins-plan-card [data-drawer-tab]').forEach((t) => {
      t.classList.toggle('active', Boolean(pracState.planningOpen && t.getAttribute('data-drawer-tab') === tab));
    });
    document.querySelectorAll('#ws-ins-plan-card [data-drawer-pane]').forEach((p) => {
      p.classList.toggle('active', p.getAttribute('data-drawer-pane') === tab);
    });
  }

  function setPracDrawerTab(tab) {
    if (!pracState) return;
    if (pracState.planningOpen && pracState.drawerTab === tab) {
      pracState.planningOpen = false;
    } else {
      pracState.drawerTab = tab;
      pracState.planningOpen = true;
    }
    syncPracDrawerDom();
  }

  function togglePracPlan() {
    if (!pracState) return;
    pracState.planningOpen = !pracState.planningOpen;
    syncPracDrawerDom();
  }

  function toggleSubmittedEditor(forceShow) {
    if (!pracState || !pracState.submitted) return;
    pracState.showSubmittedEditor = typeof forceShow === 'boolean' ? forceShow : !pracState.showSubmittedEditor;
    const wrap = document.getElementById('ws-ins-editor-wrap');
    if (wrap) wrap.style.display = pracState.showSubmittedEditor ? '' : 'none';
    const btn = document.getElementById('ws-toggle-raw-ed-btn');
    if (btn) btn.textContent = pracState.showSubmittedEditor ? 'Ẩn khung gõ gốc' : 'Hiện khung gõ gốc';
  }

  function clearPracPlan() {
    const isTask1 = (pracState?.activePart || 2) === 1;
    const tpl = getPlanTemplateForPart(isTask1);
    const single = document.getElementById('ws-plan-notes');
    if (single) single.value = tpl;
    if (pracState) {
      pracState.plans[pracState.activePart || 2] = tpl;
      savePracDraftToStorage();
    }
  }

  function attachSplitPointerResize({ e, splitEl, leftEl, resizerEl, isTask1, onRatio }) {
    if (!splitEl || !leftEl) return;
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    const b = getSplitBounds(isTask1);
    const pid = e && e.pointerId != null ? e.pointerId : null;
    if (resizerEl) resizerEl.classList.add('is-dragging');
    try { if (pid != null && resizerEl?.setPointerCapture) resizerEl.setPointerCapture(pid); } catch (_) {}

    const applyClientX = (clientX) => {
      const rect = splitEl.getBoundingClientRect();
      const rawPct = ((clientX - rect.left) / Math.max(1, rect.width)) * 100;
      const pct = Math.max(b.min, Math.min(b.max, rawPct));
      leftEl.style.flex = `0 0 ${pct.toFixed(1)}%`;
      if (resizerEl) resizerEl.setAttribute('aria-valuenow', String(Math.round(pct)));
      if (onRatio) onRatio(pct);
    };

    const onMove = (ev) => {
      if (pid != null && ev.pointerId != null && ev.pointerId !== pid) return;
      applyClientX(ev.clientX);
    };
    const cleanup = (ev) => {
      if (pid != null && ev && ev.pointerId != null && ev.pointerId !== pid) return;
      if (resizerEl) resizerEl.classList.remove('is-dragging');
      try { if (pid != null && resizerEl?.releasePointerCapture) resizerEl.releasePointerCapture(pid); } catch (_) {}
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      const cur = parseFloat(String(leftEl.style.flex || '').split('0 0 ')[1]) || b.def;
      saveSplitRatio(isTask1, cur);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  }

  function startPracResize(e) {
    const isT1 = Boolean(pracState && ((pracState.activePart || 2) === 1 || pracState.isTask1));
    attachSplitPointerResize({
      e,
      splitEl: document.getElementById('ws-ins-split'),
      leftEl: document.getElementById('ws-ins-left'),
      resizerEl: document.getElementById('ws-ins-resizer'),
      isTask1: isT1,
      onRatio: (pct) => { if (pracState) pracState.splitRatio = pct; },
    });
  }

  function resetPracSplit() {
    if (!pracState) return;
    const isT1 = Boolean((pracState.activePart || 2) === 1 || pracState.isTask1);
    const def = getSplitBounds(isT1).def;
    pracState.splitRatio = saveSplitRatio(isT1, def);
    const left = document.getElementById('ws-ins-left');
    const resizer = document.getElementById('ws-ins-resizer');
    if (left) left.style.flex = `0 0 ${def}%`;
    if (resizer) resizer.setAttribute('aria-valuenow', String(def));
  }

  function onPracResizerKey(e) {
    if (!e || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home')) return;
    e.preventDefault();
    if (e.key === 'Home') { resetPracSplit(); return; }
    const isT1 = Boolean(pracState && ((pracState.activePart || 2) === 1 || pracState.isTask1));
    const b = getSplitBounds(isT1);
    const delta = e.key === 'ArrowRight' ? 3 : -3;
    const next = saveSplitRatio(isT1, (pracState?.splitRatio || b.def) + delta);
    if (pracState) pracState.splitRatio = next;
    const left = document.getElementById('ws-ins-left');
    const resizer = document.getElementById('ws-ins-resizer');
    if (left) left.style.flex = `0 0 ${next.toFixed(1)}%`;
    if (resizer) resizer.setAttribute('aria-valuenow', String(Math.round(next)));
  }

  function togglePracPromptCollapse() {
    if (!pracState) return;
    pracState.promptCollapsed = !pracState.promptCollapsed;
    const split = document.getElementById('ws-ins-split');
    const btn = document.getElementById('ws-prac-toggle-prompt');
    if (split) split.classList.toggle('is-prompt-collapsed', pracState.promptCollapsed);
    if (btn) {
      btn.classList.toggle('active', pracState.promptCollapsed);
      btn.setAttribute('aria-pressed', pracState.promptCollapsed ? 'true' : 'false');
      btn.title = pracState.promptCollapsed ? 'Hiện khung đề bài' : 'Thu gọn khung đề bài để xem bài rộng hơn';
      const sp = btn.querySelector('span');
      if (sp) sp.textContent = pracState.promptCollapsed ? 'Hiện đề' : 'Ẩn đề';
    }
  }

  function startRevResize(e, isTask1) {
    attachSplitPointerResize({
      e,
      splitEl: document.getElementById('ws-rev-split'),
      leftEl: document.getElementById('ws-rev-left'),
      resizerEl: document.getElementById('ws-rev-resizer'),
      isTask1: Boolean(isTask1),
    });
  }

  function resetRevSplit(isTask1) {
    const def = getSplitBounds(Boolean(isTask1)).def;
    saveSplitRatio(Boolean(isTask1), def);
    const left = document.getElementById('ws-rev-left');
    const resizer = document.getElementById('ws-rev-resizer');
    if (left) left.style.flex = `0 0 ${def}%`;
    if (resizer) resizer.setAttribute('aria-valuenow', String(def));
  }

  function onRevResizerKey(e, isTask1) {
    if (!e || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home')) return;
    e.preventDefault();
    if (e.key === 'Home') { resetRevSplit(isTask1); return; }
    const b = getSplitBounds(Boolean(isTask1));
    const left = document.getElementById('ws-rev-left');
    const resizer = document.getElementById('ws-rev-resizer');
    const cur = parseFloat(String(left?.style.flex || '').split('0 0 ')[1]) || getSavedSplitRatio(Boolean(isTask1));
    const next = saveSplitRatio(Boolean(isTask1), cur + (e.key === 'ArrowRight' ? 3 : -3));
    if (left) left.style.flex = `0 0 ${next.toFixed(1)}%`;
    if (resizer) resizer.setAttribute('aria-valuenow', String(Math.round(next)));
  }

  function toggleRevPrompt() {
    const split = document.getElementById('ws-rev-split');
    const btn = document.getElementById('ws-rev-toggle-prompt');
    if (!split) return;
    const collapsed = split.classList.toggle('is-prompt-collapsed');
    if (btn) {
      btn.classList.toggle('is-active', collapsed);
      btn.setAttribute('aria-pressed', collapsed ? 'true' : 'false');
      const sp = btn.querySelector('span');
      if (sp) sp.textContent = collapsed ? 'Hiện đề' : 'Ẩn đề';
    }
  }

  function updatePracWC() {
    if (!pracState) return;
    const raw = document.getElementById('ws-prac-editor')?.value || '';
    const activePart = pracState.activePart || 2;
    if (pracState.drafts) pracState.drafts[activePart] = raw;
    const isTask1 = activePart === 1;
    const minWords = isTask1 ? 150 : 250;
    const midWords = isTask1 ? 100 : 160;
    const v = raw.trim();
    const wc = v ? v.split(/\s+/).length : 0;
    const normLines = v ? v.replace(/\r\n/g, '\n').split('\n').map((x) => x.trim()).filter(Boolean) : [];
    const midLineWraps = normLines.length > 1
      ? normLines.slice(0, -1).filter((l) => !/[.!?]["')\]”’]*$/.test(l)).length
      : 0;
    const paras = !v ? 0 : (
      midLineWraps >= 1 && (midLineWraps / Math.max(1, normLines.length - 1)) >= 0.35
        ? v.replace(/\r\n/g, '\n').split(/\n\s*\n+/).map((x) => x.trim()).filter(Boolean).length
        : normLines.length
    );
    const sents = v ? v.split(/[.!?]+/).map((x) => x.trim()).filter(Boolean).length : 0;
    const avgLen = sents ? Math.round(wc / sents) : 0;
    const pct = Math.min(100, Math.round((wc / minWords) * 100));
    const isExam = pracState?.mode === 'exam';

    const el = document.getElementById('ws-prac-wc');
    const metaEl = document.getElementById('ws-prac-wc-meta');
    const noteEl = document.getElementById('ws-prac-wc-note');
    const progNumEl = document.getElementById('ws-prac-prog-num');
    const progFillEl = document.getElementById('ws-prac-prog-fill');
    const checksEl = document.getElementById('ws-prac-live-checks');
    const footEl = document.getElementById(pracState.isFull ? `ws-prac-footer-wc-${activePart}` : 'ws-prac-footer-wc');
    const barEl = document.getElementById(pracState.isFull ? `ws-ins-part-bar-${activePart}` : 'ws-ins-part-bar');

    if (el) {
      el.textContent = isExam ? `Words: ${wc}` : `Words: ${wc} / ${minWords}`;
      el.classList.toggle('is-ok', wc >= minWords);
      el.classList.toggle('is-mid', wc >= midWords && wc < minWords);
    }
    if (metaEl) {
      metaEl.textContent = sents ? `· ${paras} đoạn · ~${avgLen} từ/câu` : `· ${paras} đoạn`;
    }
    if (noteEl) {
      noteEl.textContent = wc >= minWords
        ? `✓ Đạt mốc chuẩn ${minWords}+ từ`
        : `Thiếu ${minWords - wc} từ`;
      noteEl.classList.toggle('is-ok', wc >= minWords);
    }
    if (progNumEl) progNumEl.textContent = String(wc);
    if (progFillEl) {
      progFillEl.style.width = `${pct}%`;
      progFillEl.classList.toggle('is-done', wc >= minWords);
    }
    if (checksEl) checksEl.innerHTML = computePracLiveChecksHtml(raw, isTask1);
    if (footEl) footEl.textContent = pracState.isFull ? `${wc} / ${minWords}w` : `${wc} ${wc === 1 ? 'word' : 'words'}`;
    if (barEl) barEl.classList.toggle('is-ready', wc >= minWords);
    if (!isExam && wc > 0) savePracDraftToStorage();
  }

  function renderTask1GuideHtml() {
    // Removed per teacher instruction: no Band 8.0+ sample essay or checklist spoilers in grading report
    return '';
  }

  function safeRenderExaminerReportHtml(report, opts) {
    if (!report || !window.IeltsGrader?.renderExaminerReportHtml) return '';
    try {
      return window.IeltsGrader.renderExaminerReportHtml(report, opts) || '';
    } catch (err) {
      console.error('[WritingStudio] renderExaminerReportHtml failed:', err);
      return '';
    }
  }

  async function submitPracticeEssay(forced) {
    if (!pracState || pracState.submitted) return;
    const curEd = document.getElementById('ws-prac-editor');
    if (curEd && pracState.drafts) pracState.drafts[pracState.activePart || 2] = curEd.value;

    const wcOf = (s) => { const v = String(s || '').trim(); return v ? v.split(/\s+/).length : 0; };
    const activePart = pracState.activePart || 2;
    const essay1 = String(pracState.drafts?.[1] || '').trim();
    const essay2 = String(pracState.drafts?.[2] || '').trim();
    const wc1 = wcOf(essay1);
    const wc2 = wcOf(essay2);
    const totalWc = pracState.isFull ? (wc1 + wc2) : (activePart === 1 ? wc1 : wc2);

    if (!forced && !isTeacherBypass() && totalWc < 30) {
      toast('Hãy viết ít nhất 30 từ trước khi nộp bài.');
      return;
    }
    pracState.submitted = true;
    clearSavedPracDraft();
    clearInterval(pracState.timerId);
    if (curEd) curEd.readOnly = true;
    document.getElementById('ws-practice-room')?.classList.add('is-submitted');

    const submitBtn = document.getElementById('ws-prac-submit');
    if (submitBtn) {
      if (pracState.mode === 'exam') {
        submitBtn.textContent = '←';
        submitBtn.title = 'Quay về kho đề';
        submitBtn.onclick = () => closePracticeRoom();
      } else {
        submitBtn.textContent = '↻ Viết lại';
        submitBtn.title = 'Viết lại đề này từ đầu';
        submitBtn.onclick = () => retryCurrentPracticePrompt();
      }
    }
    const paperSubmitBtn = document.getElementById('ws-prac-paper-submit');
    if (paperSubmitBtn) {
      paperSubmitBtn.textContent = '↻ Viết lại';
      paperSubmitBtn.onclick = () => retryCurrentPracticePrompt();
    }

    const activePracRef = pracState;
    const box = document.getElementById('ws-prac-result');

    if (pracState.isFull) {
      const fullLbl = 'Đang chấm Full Writing Test (Part 1 TA · 1/3 + Part 2 TR · 2/3)...';
      window.IeltsCoachUI?.showGradingModal?.(fullLbl, { force: true, mode: 'full' });
      if (box) {
        box.style.display = 'block';
        box.innerHTML = (window.IeltsGrader?.renderLoadingHtml(fullLbl) || '<div>Đang chấm Full Writing Test...</div>');
        box.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
      }
      let r1 = null, r2 = null;
      try {
        if (wc1 > 0 && window.IeltsGrader?.gradeWriting) {
          try {
            r1 = await window.IeltsGrader.gradeWriting({
              mode: 'task1', essayType: pracState.part1.type, prompt: pracState.part1.prompt,
              imageUrl: pracState.part1.imageUrl || '',
              curriculumContext: [
                pracState.part1.modelOverview ? `GROUND-TRUTH OVERVIEW: ${pracState.part1.modelOverview}` : '',
                (pracState.part1.overviewChecklist || []).length ? `KEY FEATURES: ${(pracState.part1.overviewChecklist || []).join(' | ')}` : ''
              ].filter(Boolean).join('\n'),
              curriculumKeywords: (pracState.part1.keyVocab || []).join(' '), text: essay1
            });
          } catch (_) {}
        }
        if (wc2 > 0 && window.IeltsGrader?.gradeWriting) {
          try {
            r2 = await window.IeltsGrader.gradeWriting({
              mode: 'essay', essayType: pracState.part2.type, prompt: pracState.part2.prompt,
              curriculumContext: (pracState.part2.bodyGuide || []).join(' | '), text: essay2
            });
          } catch (_) {}
        }
      } finally {
        window.IeltsCoachUI?.hideGradingModal?.();
      }
      const b1 = r1 ? r1.overall : (wc1 >= 150 ? 6.0 : (wc1 >= 80 ? 5.0 : 4.0));
      const b2 = r2 ? r2.overall : (wc2 >= 250 ? 6.0 : (wc2 >= 140 ? 5.0 : 4.0));
      const weighted = Math.round(((b1 + b2 * 2) / 3) * 2) / 2;

      if (!(isTeacherBypass() && totalWc === 0)) {
        const hist = getPracticeHist();
        hist.unshift({
          promptId: pracState.fullMeta.id,
          isFull: true,
          type: 'Full Test 60p',
          prompt: pracState.fullMeta.title,
          part1Title: pracState.part1?.title || '',
          part2Prompt: pracState.part2?.prompt || '',
          mode: activePracRef.mode,
          wordCount: totalWc,
          wc1,
          wc2,
          b1,
          b2,
          band: weighted,
          essay1,
          essay2,
          report1: r1 || null,
          report2: r2 || null,
          completedAt: Date.now()
        });
        savePracticeHist(hist);
      }

      const fullHtml = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
          <div>
            <div class="ws-ins-res-title" style="margin:0;">Kết quả Full IELTS Writing Test · Overall Band ${weighted.toFixed(1)} (Part 1: ${b1.toFixed(1)} · Part 2: ${b2.toFixed(1)})</div>
            <div style="font-size:12.5px;color:var(--ink-2);margin-top:2px;">Trọng số chuẩn Cambridge: Part 1 (1/3 · ${wc1} từ) + Part 2 (2/3 · ${wc2} từ)</div>
          </div>
          <button type="button" class="btn btn-primary" style="padding:7px 12px;font-size:12.5px;" onclick="WritingStudio.openHistoryReview(0)">Xem toàn văn bài đã nộp</button>
        </div>
        ${safeRenderExaminerReportHtml(r1, {
          title: 'Part 1 · Academic Task 1',
          promptText: pracState.part1?.prompt || pracState.part1?.title || '',
          task1Id: pracState.part1?.id || '',
          task1ChartHtml: (pracState.part1?.imageUrl || pracState.part1?.chartData) ? renderTask1VisualHtml(pracState.part1, false) : '',
        })}
        ${renderTask1GuideHtml(pracState.part1)}
        <div style="margin-top:14px;">${safeRenderExaminerReportHtml(r2, {
          title: 'Part 2 · Academic Task 2',
          promptText: pracState.part2?.prompt || '',
        })}</div>
      `;
      activePracRef.lastResultHtml = fullHtml;
      if (pracState === activePracRef && document.getElementById('ws-prac-result')) {
        const hasFullInteractive = Boolean((r1 || r2) && window.IeltsGrader?.renderExaminerReportHtml);
        const edWrap = document.getElementById('ws-ins-editor-wrap');
        if (edWrap && !pracState.showSubmittedEditor) edWrap.style.display = 'none';
        if (hasFullInteractive) {
          document.getElementById('ws-practice-room')?.classList.add('is-coach-review');
          const splitEl = document.getElementById('ws-ins-split');
          if (splitEl) { splitEl.classList.add('is-prompt-collapsed'); splitEl.style.padding = '0'; }
          const rightPane = document.getElementById('ws-ins-right');
          if (rightPane) { rightPane.style.padding = '0'; rightPane.style.border = 'none'; rightPane.style.borderRadius = '0'; }
        }
        const curBox = document.getElementById('ws-prac-result');
        curBox.style.display = 'block';
        curBox.innerHTML = fullHtml;
        curBox.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      }
      renderPracticeHub();
      return;
    }

    const p = pracState.prompt;
    const isTask1 = Boolean(pracState.isTask1);
    const essay = isTask1 ? essay1 : essay2;
    const wc = isTask1 ? wc1 : wc2;
    const paras = isTask1 ? [] : cleanPromptParaphrases(p);
    const guideHtml = '';

    const pracLbl = isTask1
      ? 'Đang xem bài Task 1 & đối chiếu 4 tiêu chí TA / CC / LR / GRA...'
      : 'Đang xem bài Task 2 & đối chiếu 4 tiêu chí TR / CC / LR / GRA...';
    if (wc > 0) {
      window.IeltsCoachUI?.showGradingModal?.(pracLbl, { force: true, mode: isTask1 ? 'task1' : 'task2' });
    }
    if (box) {
      box.style.display = 'block';
      box.innerHTML = (window.IeltsGrader?.renderLoadingHtml(pracLbl) || '<div>Đang chấm điểm chuẩn IELTS...</div>') + guideHtml;
      box.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    }

    let report = null;
    try {
      if (wc > 0 && window.IeltsGrader?.gradeWriting) {
        const isInlineDataImg = isTask1 && /^data:image\//i.test(String(p.imageUrl || ''));
        try {
          report = await window.IeltsGrader.gradeWriting({
            mode: isTask1 ? 'task1' : 'essay',
            essayType: p.type || (isTask1 ? 'Task 1' : 'Task 2'),
            prompt: p.prompt || '',
            imageUrl: (isTask1 && !isInlineDataImg) ? (p.imageUrl || '') : '',
            imageBase64: isInlineDataImg ? p.imageUrl : '',
            imageMime: isInlineDataImg ? (p.imageMime || 'image/jpeg') : '',
            curriculumContext: isTask1
              ? [
                  p.modelOverview ? `GROUND-TRUTH OVERVIEW: ${p.modelOverview}` : '',
                  (p.overviewChecklist || []).length ? `KEY FEATURES: ${(p.overviewChecklist || []).join(' | ')}` : ''
                ].filter(Boolean).join('\n')
              : (p.bodyGuide || []).join(' | '),
            curriculumKeywords: isTask1 ? (p.keyVocab || []).join(' ') : [...(p.bodyGuide || []), ...paras].join(' '),
            text: essay,
          });
        } catch (err) {
          console.warn('[WritingStudio] Practice IELTS grader error:', err);
        }
      }
    } finally {
      window.IeltsCoachUI?.hideGradingModal?.();
    }

    const finalBand = report ? report.overall : (wc >= (isTask1 ? 150 : 250) ? 6.0 : (wc >= (isTask1 ? 100 : 160) ? 5.0 : 4.0));
    if (!(isTeacherBypass() && wc === 0)) {
      const hist = getPracticeHist();
      hist.unshift({
        promptId: p.id,
        isTask1,
        type: isTask1 ? `Task 1 · ${p.type}` : p.type,
        prompt: isTask1 ? p.title : p.prompt,
        mode: activePracRef.mode,
        wordCount: wc,
        band: finalBand,
        engine: report?.engine || 'local',
        essay,
        criteria: report ? {
          tr: report.criteria.tr.band,
          cc: report.criteria.cc.band,
          lr: report.criteria.lr.band,
          gra: report.criteria.gra.band,
        } : null,
        report: report || null,
        completedAt: Date.now()
      });
      savePracticeHist(hist);
    }

    const promptTextVal = isTask1 ? (p.prompt || p.title || '') : (p.prompt || '');
    const task1ChartHtmlVal = isTask1 && (p.imageUrl || p.chartData) ? renderTask1VisualHtml(p, false) : '';
    const unifiedTopLeftHtml = `<button type="button" class="ig-bar-act" onclick="WritingStudio.closePracticeRoom()">← Quay lại</button>`;
    const unifiedTopRightHtml = activePracRef.mode === 'exam'
      ? ''
      : `<button type="button" class="ig-bar-act ig-bar-act-primary" onclick="WritingStudio.retryCurrentPracticePrompt()">Viết lại đề này →</button>`;
    const renderedCoachHtml = safeRenderExaminerReportHtml(report, {
      title: isTask1 ? 'Kết quả chấm IELTS Writing Task 1' : 'Kết quả chấm IELTS Writing Task 2',
      promptText: promptTextVal,
      task1Id: isTask1 ? (p.id || '') : '',
      task1ChartHtml: task1ChartHtmlVal,
      topBarLeftHtml: unifiedTopLeftHtml,
      topBarRightHtml: unifiedTopRightHtml,
      hideStickyBand: true,
    });
    const hasInteractiveReport = Boolean(renderedCoachHtml);
    const submittedEssayBannerHtml = hasInteractiveReport
      ? ''
      : `
        <div style="margin-bottom:12px;padding:12px 14px;border-radius:11px;border:1px solid var(--border);background:var(--surface);">
          <div style="margin-bottom:8px;">
            <strong style="font-size:12.5px;color:var(--accent);text-transform:uppercase;letter-spacing:0.04em;">Bài viết của bạn (${wc} words · Band ${finalBand.toFixed(1)})</strong>
          </div>
          <div style="white-space:pre-wrap;font-size:13.6px;line-height:1.72;color:var(--ink);">${esc(essay)}</div>
        </div>
      `;
    const reportHtml = hasInteractiveReport
      ? renderedCoachHtml
      : `<div class="ws-ins-res-title">Đã nộp bài (${wc} words · Band ${finalBand.toFixed(1)})</div>`;
    activePracRef.lastResultHtml = submittedEssayBannerHtml + reportHtml + guideHtml;

    if (pracState === activePracRef) {
      const edWrap = document.getElementById('ws-ins-editor-wrap');
      if (edWrap && hasInteractiveReport) {
        edWrap.style.display = 'none';
      }
      if (hasInteractiveReport) {
        const roomEl = document.getElementById('ws-practice-room');
        roomEl?.classList.add('is-coach-review');
        const roomHdr = roomEl?.querySelector('.ins-header');
        if (roomHdr) roomHdr.style.display = 'none';
        const splitEl = document.getElementById('ws-ins-split');
        if (splitEl) {
          splitEl.classList.add('is-prompt-collapsed');
          splitEl.style.padding = '0';
        }
        const tBtn = document.getElementById('ws-prac-toggle-prompt');
        if (tBtn) tBtn.style.display = 'none';
        const rightPane = document.getElementById('ws-ins-right');
        if (rightPane) {
          rightPane.style.padding = '0';
          rightPane.style.border = 'none';
          rightPane.style.borderRadius = '0';
          rightPane.style.background = 'var(--bg, #f3f1ea)';
        }
      }
      const curBox = document.getElementById('ws-prac-result');
      if (curBox) {
        curBox.style.display = 'block';
        if (hasInteractiveReport) {
          curBox.style.marginTop = '0';
          curBox.style.paddingTop = '0';
          curBox.style.borderTop = 'none';
        }
        curBox.innerHTML = activePracRef.lastResultHtml;
        curBox.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      }
    }
    renderPracticeHub();
  }

  function retryCurrentPracticePrompt() {
    if (!pracState) return;
    const isFull = Boolean(pracState.isFull);
    const mode = pracState.mode || 'practice';
    const prevPrompt = pracState.prompt ? { ...pracState.prompt } : null;
    const promptId = isFull ? pracState.fullMeta?.id : (pracState.prompt?.id || `retry_${Date.now().toString(36)}`);
    if (pracState.timerId) clearInterval(pracState.timerId);
    clearSavedPracDraft();
    pracState = null;
    if (isFull) startFullWritingTest(promptId, mode);
    else startPracticePrompt(promptId, mode, prevPrompt);
  }

  function requestExitPractice() {
    if (!pracState) return;
    if (!pracState.submitted) {
      savePracDraftToStorage(true);
      toast('Đã lưu bài viết đang làm dở — vào lại đề này để viết tiếp bất cứ lúc nào!');
    }
    closePracticeRoom();
  }

  function closePracticeRoom() {
    if (pracState && !pracState.submitted) savePracDraftToStorage(true);
    if (pracState?.timerId) clearInterval(pracState.timerId);
    pracState = null;
    persistWsNav(null);
    document.body.classList.remove('rp-exam-fullscreen');
    const room = document.getElementById('ws-practice-room');
    if (room) room.className = 'ws-exam-room';
  }

  /* ================= ANTI-CHEAT HANDLER ================= */
  function handleGlobalAntiCheatLeave(reason) {
    if (isTeacherBypass()) return;

    if (recallState && !recallState.done) {
      failRecall(`Rời màn hình khi đang Kiểm tra nhớ từ (${reason})`);
      return;
    }
    if (examState && !examState.t3Finalized) {
      examState.strikes++;
      saveWsTaskExamDraft();
      if (examState.strikes >= 3) {
        setLockout(TASK_LOCK_KEY_BASE, `Vi phạm 3/3 (${reason})`);
        closeTaskExamModal(true);
        showAntiCheatModal('VI PHẠM 3/3 · TẠM KHÓA 30 PHÚT', `Hệ thống ghi nhận vi phạm 3/3 (${reason}). Task tạm khóa 30 phút — toàn bộ tiến trình bài làm của bạn vẫn được giữ nguyên để làm tiếp sau khi hết khóa hoặc được giáo viên mở khóa.`, true);
      } else {
        showAntiCheatModal(`CẢNH CÁO ${examState.strikes}/3`, `Không rời khỏi màn hình khi đang làm Test (${reason}). Vi phạm lần 3/3 sẽ tạm khóa 30 phút (tiến trình bài làm vẫn được giữ nguyên).`, false);
      }
      return;
    }
    if (pracState && !pracState.submitted) {
      pracState.strikes++;
      savePracDraftToStorage(true);
      const acPill = document.getElementById('ws-prac-ac-pill');
      const acText = document.getElementById('ws-prac-ac-text');
      if (acText) acText.textContent = `Cảnh báo ${Math.min(2, pracState.strikes)}/2`;
      if (acPill) acPill.classList.add('is-warn');
      const modeLbl = pracState.mode === 'exam' ? 'thi thật' : 'luyện viết';
      if (pracState.strikes >= 2) {
        // Preserve full essay & outline so student continues seamlessly after unlock/cooldown!
        setLockout(PRAC_LOCK_KEY_BASE, `Vi phạm 2/2 (${reason})`);
        closePracticeRoom();
        showAntiCheatModal('VI PHẠM 2/2 · TẠM KHÓA 30 PHÚT', `Hệ thống ghi nhận vi phạm 2/2 (${reason}). Phòng ${modeLbl} tạm khóa 30 phút — toàn bộ bài viết & dàn ý của bạn đã được lưu nguyên vẹn để vào viết tiếp sau khi hết khóa hoặc được giáo viên mở khóa.`, true);
      } else {
        showAntiCheatModal('CẢNH CÁO 1/2', `Không rời màn hình khi đang ${modeLbl} (${reason}). Vi phạm thêm 1 lần nữa phòng viết sẽ tạm khóa 30 phút (bài viết vẫn được giữ nguyên).`, false);
      }
    }
  }

  function showAntiCheatModal(title, desc, modeOrIsLock, onConfirmAction) {
    ensureOverlays();
    const card = document.getElementById('ws-ac-card');
    if (!card) return;
    const isExpired = modeOrIsLock === 'expired';
    const isLock = modeOrIsLock === true;
    const titleColor = isExpired ? '#b45309' : (isLock ? 'var(--danger)' : 'var(--streak)');
    window._wsAcConfirmCb = onConfirmAction || null;
    card.innerHTML = `
      <div class="ws-modal-head">
        <div class="ws-modal-title" style="color:${titleColor};">${esc(title)}</div>
      </div>
      <p style="font-size:14px;line-height:1.6;color:var(--ink);text-align:left;">${esc(desc)}</p>
      <div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;">
        ${onConfirmAction
          ? `<button type="button" class="btn" onclick="WritingStudio.closeAcModal()">Quay lại làm bài</button>
             <button type="button" class="btn btn-primary" style="background:var(--danger);border-color:var(--danger);" onclick="WritingStudio.confirmAcModal()">Xác nhận thoát</button>`
          : `${isLock ? `<button type="button" class="btn" id="ws-ac-check-unlock-btn" onclick="WritingStudio.checkCloudUnlock()">Kiểm tra mở khóa</button>` : ''}${isExpired ? `<button type="button" class="btn" id="ws-ac-check-unlock-btn" onclick="WritingStudio.checkCloudDeadline()">Kiểm tra gia hạn</button>` : ''}
             <button type="button" class="btn btn-primary" onclick="WritingStudio.closeAcModal()">Đã hiểu</button>`}
      </div>
    `;
    document.getElementById('ws-ac-modal').classList.add('open');
  }
  async function checkCloudDeadline() {
    const btn = document.getElementById('ws-ac-check-unlock-btn');
    if (btn) { btn.disabled = true; btn.textContent = 'Đang kiểm tra...'; }
    try {
      await window.__VOCAB_BRIDGE__?.syncPullClassData?.();
      closeAcModal();
      toast('Đã cập nhật hạn nộp mới nhất — em bấm mở lại bài nhé!');
    } catch (_) {
      toast('Không kiểm tra được kết nối — hãy tải lại trang để thử lại.');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Kiểm tra gia hạn'; }
    }
  }
  async function checkCloudUnlock() {
    const btn = document.getElementById('ws-ac-check-unlock-btn');
    if (btn) { btn.disabled = true; btn.textContent = 'Đang kiểm tra...'; }
    const prevTaskLock = getLockout(TASK_LOCK_KEY_BASE);
    const resumeModId = prevTaskLock?.modId || state.activeTaskModId || state.selectedModId || '';
    try {
      await window.__VOCAB_BRIDGE__?.syncPullClassData?.();
      const tLock = getLockout(TASK_LOCK_KEY_BASE);
      const pLock = getLockout(PRAC_LOCK_KEY_BASE);
      if (!tLock && !pLock) {
        closeAcModal();
        const savedDraft = resumeModId ? loadWsTaskExamDraft(resumeModId) : null;
        if (prevTaskLock && resumeModId && savedDraft) {
          toast('Giáo viên đã mở khóa! Đang đưa em trở lại đúng chỗ đang làm dở...');
          openTask(resumeModId);
          return;
        }
        toast('Đã mở khóa Writing! Em có thể vào làm tiếp bài (toàn bộ tiến trình vẫn được giữ nguyên).');
        const tabsEl = document.getElementById('inline-task-suites');
        const gridEl = document.getElementById('inline-tasks-grid');
        if (document.documentElement.getAttribute('data-skill') === 'writing' && gridEl) {
          renderTaskHub(tabsEl, gridEl);
        }
        return;
      }
      toast('Chưa thấy lệnh mở khóa từ giáo viên — vui lòng báo giáo viên mở rồi bấm lại nhé.');
    } catch (_) {
      toast('Không kiểm tra được kết nối — hãy tải lại trang để thử lại.');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Kiểm tra mở khóa'; }
    }
  }
  function closeAcModal() {
    window._wsAcConfirmCb = null;
    document.getElementById('ws-ac-modal')?.classList.remove('open');
  }
  function confirmAcModal() {
    const cb = window._wsAcConfirmCb;
    closeAcModal();
    if (typeof cb === 'function') cb();
  }

  /* ================= WRITING HOME PANEL ================= */
  function getOverallStats() {
    const mods = DATA().MODULES || [];
    const mmap = getMasteryMap();
    const tprog = getTaskProgMap();
    const phist = getPracticeHist();
    let totalCards = 0;
    let masteredCards = 0;
    mods.forEach((m) => {
      const cs = getLearnableCards(m);
      totalCards += cs.length;
      masteredCards += cs.filter((c) => mmap[c.id]?.level === 3).length;
    });
    const tasksDone = mods.filter((m) => tprog[m.id]?.status === 'completed').length;
    return {
      masteredCards,
      totalCards,
      cardPct: Math.round((masteredCards / Math.max(1, totalCards)) * 100),
      tasksDone,
      tasksTotal: mods.length,
      taskPct: Math.round((tasksDone / Math.max(1, mods.length)) * 100),
      practiceDone: phist.length,
      practiceTotal: (DATA().PRACTICE_PROMPTS || []).length
    };
  }

  function closeHistoryReview() {
    const el = document.getElementById('ws-hist-review-modal');
    if (el) el.remove();
  }

  function openHistoryReviewInNewTab(idx) {
    const hist = getPracticeHist();
    const h = hist[Number(idx) || 0];
    if (!h) return;
    const win = window.open('', '_blank');
    if (!win) {
      toast('Trình duyệt đang chặn mở tab mới — thầy bấm Cho phép Pop-up rồi thử lại nhé.');
      return;
    }
    const baseHref = `${window.location.origin}${window.location.pathname.replace(/[^/]*$/, '')}`;
    const dt = h.completedAt ? new Date(h.completedAt).toLocaleString('vi-VN') : '';
    const modeLbl = h.mode === 'exam' ? 'Thi thật' : 'Luyện tập';
    const t1Obj = (!h.isFull && (h.isTask1 || /^Task 1/i.test(String(h.type || ''))))
      ? ((DATA_T1().TASK1_PROMPTS || []).find((x) => x.id === h.promptId) || findCustomPromptById(h.promptId))
      : null;
    const isRevT1 = Boolean(t1Obj);
    const revBounds = getSplitBounds(isRevT1);
    const revRatio = getSavedSplitRatio(isRevT1);
    const useV8FullScreen = Boolean(!h.isFull && h.report);
    const hasLeftPrompt = Boolean(!useV8FullScreen && (t1Obj || (!h.isFull && h.prompt)));
    const revPromptText = t1Obj ? (t1Obj.prompt || h.prompt || '') : (h.prompt || '');
    const revChartHtml = t1Obj && (t1Obj.imageUrl || t1Obj.chartData) ? renderTask1VisualHtml(t1Obj, false) : '';
    const promptBlockHtml = !hasLeftPrompt
      ? ''
      : (t1Obj
        ? `
          <aside id="rev-left" class="rev-left" style="flex:0 0 ${revRatio}%;">
            <div class="rev-lbl">Part 1 · ${esc(t1Obj.source || h.type || 'Academic Task 1')}</div>
            <p class="rev-prompt">${esc(t1Obj.prompt || h.prompt || '')}</p>
            <div class="rev-visual">${revChartHtml}</div>
          </aside>`
        : `<aside id="rev-left" class="rev-left" style="flex:0 0 ${revRatio}%;"><div class="rev-lbl">Part 2 · ${esc(h.type || 'Academic Task 2')}</div><p class="rev-prompt">${esc(h.prompt)}</p></aside>`);

    const payloadJson = JSON.stringify({
      isFull: Boolean(h.isFull),
      isTask1: Boolean(h.isTask1),
      promptText: revPromptText,
      task1ChartHtml: revChartHtml,
      essay: h.essay || '',
      essay1: h.essay1 || '',
      essay2: h.essay2 || '',
      part1Title: h.part1Title || '',
      part2Prompt: h.part2Prompt || '',
      report: h.report || null,
      report1: h.report1 || null,
      report2: h.report2 || null,
    }).replace(/<\/script/gi, '<\\/script');

    win.document.open();
    win.document.write(`<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <base href="${esc(baseHref)}" />
  <title>${esc(h.prompt || 'Xem lại bài viết IELTS')} · Totoro IELTS Master</title>
  <style>
    :root{--bg:#F8F6F1;--surface:#FFFDF8;--sub:#F6F3EC;--border:#E4DFD3;--bd2:rgba(30,29,26,.22);--ink:#1E1D1A;--ink2:#555147;--acc:#386140;--acc-bg:#E6F0E8;}
    *{box-sizing:border-box;}
    html,body{height:100%;margin:0;background:var(--bg);color:var(--ink);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;}
    body{display:flex;flex-direction:column;overflow:hidden;}
    .rev-hdr{z-index:20;background:var(--surface);border-bottom:1px solid var(--border);padding:8px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:nowrap;flex-shrink:0;}
    .rev-hdr-left{display:flex;align-items:center;gap:8px;min-width:0;flex:1;overflow:hidden;}
    .rev-hdr-actions{display:flex;align-items:center;gap:7px;flex-shrink:0;}
    .rev-pill{font-size:12px;font-weight:700;padding:3px 10px;border-radius:99px;background:var(--acc-bg);color:var(--acc);flex-shrink:0;}
    .rev-pill.warm{background:#FBF3E4;color:#9A6218;}
    .rev-title{font-size:14.5px;font-weight:800;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
    .rev-meta{font-size:12px;color:var(--ink2);white-space:nowrap;flex-shrink:0;}
    .rev-main{flex:1;min-height:0;padding:6px;display:flex;}
    .rev-split{display:flex;width:100%;height:100%;gap:0;min-height:0;align-items:stretch;}
    .rev-left{min-width:0;height:100%;overflow-y:auto;scrollbar-gutter:stable;overscroll-behavior:contain;background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:16px 18px;}
    .rev-lbl{font-size:11.5px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:var(--acc);margin-bottom:8px;}
    .rev-prompt{margin:0 0 14px;font-size:15px;line-height:1.68;color:var(--ink);font-weight:700;padding:12px 14px;border-radius:10px;border:1px solid color-mix(in srgb,var(--acc) 22%,var(--border));background:var(--sub);}
    .rev-visual img{width:100%;max-width:100%;height:auto;border-radius:10px;border:1px solid var(--border);display:block;margin:0 auto;}
    .rev-resizer{flex:0 0 8px;width:8px;cursor:col-resize;touch-action:none;user-select:none;display:flex;align-items:center;justify-content:center;outline:none;}
    .rev-resizer-bar{width:3px;height:34px;border-radius:999px;background:var(--bd2);opacity:.55;transition:opacity 150ms cubic-bezier(.23,1,.32,1),height 160ms cubic-bezier(.23,1,.32,1),background-color 150ms ease;}
    .rev-resizer:hover .rev-resizer-bar,.rev-resizer.is-dragging .rev-resizer-bar,.rev-resizer:focus-visible .rev-resizer-bar{opacity:1;height:54px;background:var(--acc);}
    .rev-right{flex:1 1 0%;min-width:0;height:100%;overflow-y:auto;scrollbar-gutter:stable;overscroll-behavior:contain;background:var(--surface);border:1px solid var(--border);border-radius:12px;display:flex;flex-direction:column;}
    .rev-right > .ig-report{border:none!important;border-radius:0!important;box-shadow:none!important;background:transparent!important;}
    .rev-plain{padding:20px 24px;font-family:Georgia,serif;font-size:16px;line-height:1.9;white-space:pre-wrap;}
    .rev-btn{display:inline-flex;align-items:center;gap:5px;padding:6px 12px;border-radius:9px;border:1px solid var(--border);background:var(--surface);color:var(--ink);font-size:12.5px;font-weight:600;cursor:pointer;transition:transform 150ms cubic-bezier(.23,1,.32,1),background-color 140ms ease,border-color 140ms ease,color 140ms ease;}
    .rev-btn:hover{background:#F2EFE8;}
    .rev-btn:active{transform:scale(.97);}
    .rev-btn.is-active{background:var(--acc-bg);color:var(--acc);border-color:color-mix(in srgb,var(--acc) 40%,transparent);}
    .rev-btn svg{width:13.5px;height:13.5px;flex-shrink:0;}
    .rev-split.is-prompt-collapsed .rev-left,.rev-split.is-prompt-collapsed .rev-resizer{display:none!important;}
    @media(max-width:900px){body{overflow:auto;}.rev-main{display:block;height:auto;}.rev-split{flex-direction:column;height:auto;gap:8px;}.rev-left{flex:0 0 auto!important;height:auto;}.rev-right{height:auto;overflow:visible;}.rev-resizer{display:none!important;}}
  </style>
</head>
<body>
  ${useV8FullScreen ? '' : `<header class="rev-hdr">
    <div class="rev-hdr-left">
      <span class="rev-pill warm">${esc(h.type || 'Writing')}</span>
      ${!(h.report && !h.isFull) ? `<span class="rev-pill">${h.band ? `Band ${Number(h.band).toFixed(1)}` : `${h.wordCount || 0}w`}</span>` : ''}
      <span class="rev-title" title="${esc(h.prompt || '')}">${esc(h.prompt || 'Bài viết IELTS Writing')}</span>
      <span class="rev-meta">${modeLbl} · ${h.wordCount || 0} từ${dt ? ` · ${dt}` : ''}</span>
    </div>
    <div class="rev-hdr-actions">
      ${hasLeftPrompt ? `<button type="button" class="rev-btn" id="rev-toggle-prompt" aria-pressed="false" title="Thu gọn hoặc hiện lại khung đề bài">${WS_UI_SVG.panelLeft}<span>Ẩn đề</span></button>` : ''}
      <button type="button" class="rev-btn" onclick="window.close()">${WS_UI_SVG.close}<span>Đóng tab</span></button>
    </div>
  </header>`}
  <main class="rev-main" style="${useV8FullScreen ? 'padding:0;' : ''}">
    <div class="rev-split" id="rev-split">
      ${promptBlockHtml}
      ${hasLeftPrompt ? `<div class="rev-resizer" id="rev-resizer" role="separator" aria-orientation="vertical" aria-label="Kéo để chỉnh tỉ lệ khung đề và bài chấm" aria-valuemin="${revBounds.min}" aria-valuemax="${revBounds.max}" aria-valuenow="${Math.round(revRatio)}" tabindex="0" title="Kéo qua lại · Nhấp đúp để đặt lại tỉ lệ chuẩn"><span class="rev-resizer-bar" aria-hidden="true"></span></div>` : ''}
      <section class="rev-right" id="rev-mount" style="${useV8FullScreen ? 'border:none;border-radius:0;background:var(--bg);' : ''}"></section>
    </div>
  </main>
  <script src="js/ielts_coach_ui.js?v=20261205v39"><\/script>
  <script src="js/ielts_grader.js?v=20261205v24"><\/script>
  <script>
    (function(){
      var data = ${payloadJson};
      var mount = document.getElementById('rev-mount');
      if (mount) {
        var escHtml = function(s){ return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); };
        var render = window.IeltsGrader && window.IeltsGrader.renderExaminerReportHtml;
        if (data.isFull) {
          var html = '';
          if (data.report1 && render) html += render(data.report1, { title: 'Nhận xét AI · Part 1' });
          else if (data.essay1) html += '<div class="rev-plain">' + escHtml(data.essay1) + '</div>';
          if (data.report2 && render) html += render(data.report2, { title: 'Nhận xét AI · Part 2' });
          else if (data.essay2) html += '<div class="rev-plain">' + escHtml(data.essay2) + '</div>';
          mount.innerHTML = html;
        } else if (data.report && render) {
          mount.innerHTML = render(data.report, {
            title: data.isTask1 ? 'Kết quả chấm IELTS Writing Task 1' : 'Kết quả chấm IELTS Writing Task 2',
            promptText: data.promptText || '',
            task1ChartHtml: data.task1ChartHtml || '',
            topBarRightHtml: '<button type="button" class="ig-bar-act" onclick="window.close()">Đóng tab</button>',
            hideStickyBand: true
          });
        } else {
          mount.innerHTML = '<div class="rev-plain">' + escHtml(data.essay || 'Chưa có nội dung bài viết.') + '</div>';
        }
      }
      var split = document.getElementById('rev-split');
      var left = document.getElementById('rev-left');
      var resizer = document.getElementById('rev-resizer');
      var tBtn = document.getElementById('rev-toggle-prompt');
      var BOUNDS = { key: '${revBounds.key}', def: ${revBounds.def}, min: ${revBounds.min}, max: ${revBounds.max} };
      var saveRatio = function(p){
        var c = Math.max(BOUNDS.min, Math.min(BOUNDS.max, Number(p) || BOUNDS.def));
        try { localStorage.setItem(BOUNDS.key, c.toFixed(1)); } catch(_){}
        if (left) left.style.flex = '0 0 ' + c.toFixed(1) + '%';
        if (resizer) resizer.setAttribute('aria-valuenow', String(Math.round(c)));
      };
      if (resizer && split && left) {
        resizer.addEventListener('pointerdown', function(e){
          e.preventDefault();
          var pid = e.pointerId;
          resizer.classList.add('is-dragging');
          try { if (pid != null && resizer.setPointerCapture) resizer.setPointerCapture(pid); } catch(_){}
          var onMove = function(ev){
            if (pid != null && ev.pointerId !== pid) return;
            var r = split.getBoundingClientRect();
            saveRatio(((ev.clientX - r.left) / Math.max(1, r.width)) * 100);
          };
          var onUp = function(ev){
            if (pid != null && ev.pointerId !== pid) return;
            resizer.classList.remove('is-dragging');
            try { if (pid != null && resizer.releasePointerCapture) resizer.releasePointerCapture(pid); } catch(_){}
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
          };
          window.addEventListener('pointermove', onMove);
          window.addEventListener('pointerup', onUp);
          window.addEventListener('pointercancel', onUp);
        });
        resizer.addEventListener('dblclick', function(){ saveRatio(BOUNDS.def); });
        resizer.addEventListener('keydown', function(e){
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home') return;
          e.preventDefault();
          if (e.key === 'Home') { saveRatio(BOUNDS.def); return; }
          var cur = parseFloat(String(left.style.flex || '').split('0 0 ')[1]) || BOUNDS.def;
          saveRatio(cur + (e.key === 'ArrowRight' ? 3 : -3));
        });
      }
      if (tBtn && split) {
        tBtn.addEventListener('click', function(){
          var collapsed = split.classList.toggle('is-prompt-collapsed');
          tBtn.classList.toggle('is-active', collapsed);
          tBtn.setAttribute('aria-pressed', collapsed ? 'true' : 'false');
          var sp = tBtn.querySelector('span');
          if (sp) sp.textContent = collapsed ? 'Hiện đề' : 'Ẩn đề';
        });
      }
    })();
  <\/script>
</body>
</html>`);
    win.document.close();
  }

  function openHistoryReview(idx) {
    const hist = getPracticeHist();
    const h = hist[Number(idx) || 0];
    if (!h) return;
    closeHistoryReview();
    const dt = h.completedAt ? new Date(h.completedAt).toLocaleString('vi-VN') : '';
    const modeLbl = h.mode === 'exam' ? 'Thi thật' : 'Luyện tập';
    const hasRender = Boolean(window.IeltsGrader?.renderExaminerReportHtml);
    const t1Obj = (!h.isFull && (h.isTask1 || /^Task 1/i.test(String(h.type || ''))))
      ? ((DATA_T1().TASK1_PROMPTS || []).find((x) => x.id === h.promptId) || findCustomPromptById(h.promptId))
      : null;
    const isRevT1 = Boolean(t1Obj);
    const revBounds = getSplitBounds(isRevT1);
    const revRatio = getSavedSplitRatio(isRevT1);
    const useV8FullScreen = Boolean(!h.isFull && h.report && hasRender);
    const hasLeftPrompt = Boolean(!useV8FullScreen && !h.isFull && (t1Obj || h.prompt));
    const revPromptText = t1Obj ? (t1Obj.prompt || h.prompt || '') : (h.prompt || '');
    const revChartHtml = t1Obj && (t1Obj.imageUrl || t1Obj.chartData) ? renderTask1VisualHtml(t1Obj, false) : '';

    const retryCall = `WritingStudio.retryHistoryItem(${Number(idx) || 0})`;
    const unifiedTopLeftHtml = `<button type="button" class="ig-bar-act" onclick="WritingStudio.closeHistoryReview()">← Quay lại</button>`;
    const unifiedTopRightHtml = `
      <button type="button" class="ig-bar-act" onclick="WritingStudio.openHistoryReviewInNewTab(${Number(idx) || 0})" title="Mở toàn màn hình ở một tab trình duyệt mới">${WS_UI_SVG.externalLink}<span>Mở tab mới</span></button>
      <button type="button" class="ig-bar-act ig-bar-act-primary" onclick="${retryCall}">Viết lại đề này →</button>
    `;

    let bodyHtml = '';
    let hasInteractiveReport = false;
    if (h.isFull) {
      hasInteractiveReport = Boolean((h.report1 || h.report2) && hasRender);
      bodyHtml = `
        <div style="max-width:1180px;margin:0 auto;display:flex;flex-direction:column;gap:18px;">
          <div style="padding:16px 18px;border-radius:14px;border:1px solid var(--border);background:var(--surface);">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
              <strong>Part 1 · Academic Task 1 ${h.part1Title ? `— ${esc(h.part1Title)}` : ''}</strong>
              <span class="ws-pill ok tabular">${h.b1 ? `Band ${Number(h.b1).toFixed(1)} · ` : ''}${h.wc1 || 0} words</span>
            </div>
            ${safeRenderExaminerReportHtml(h.report1, { title: 'Nhận xét AI · Part 1', promptText: h.part1Title || '' })
              || `<div style="white-space:pre-wrap;font-family:Georgia,serif;font-size:15.5px;line-height:1.85;color:var(--ink);">${h.essay1 ? esc(h.essay1) : '<em style="color:var(--ink-3);">Chưa lưu nội dung bài viết (lượt nộp cũ).</em>'}</div>`}
          </div>
          <div style="padding:16px 18px;border-radius:14px;border:1px solid var(--border);background:var(--surface);">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
              <strong>Part 2 · Academic Task 2</strong>
              <span class="ws-pill ok tabular">${h.b2 ? `Band ${Number(h.b2).toFixed(1)} · ` : ''}${h.wc2 || 0} words</span>
            </div>
            ${safeRenderExaminerReportHtml(h.report2, { title: 'Nhận xét AI · Part 2', promptText: h.part2Prompt || '' })
              || `<div style="white-space:pre-wrap;font-family:Georgia,serif;font-size:15.5px;line-height:1.85;color:var(--ink);">${h.essay2 ? esc(h.essay2) : '<em style="color:var(--ink-3);">Chưa lưu nội dung bài viết (lượt nộp cũ).</em>'}</div>`}
          </div>
        </div>`;
    } else {
      const reportRendered = safeRenderExaminerReportHtml(h.report, {
        title: h.isTask1 ? 'Kết quả chấm IELTS Writing Task 1' : 'Kết quả chấm IELTS Writing Task 2',
        promptText: revPromptText,
        task1Id: t1Obj ? (t1Obj.id || '') : '',
        task1ChartHtml: revChartHtml,
        topBarLeftHtml: useV8FullScreen ? unifiedTopLeftHtml : '',
        topBarRightHtml: useV8FullScreen ? unifiedTopRightHtml : '',
        hideStickyBand: useV8FullScreen,
      });
      hasInteractiveReport = Boolean(reportRendered);
      const savedCritHtml = h.criteria
        ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px;">${['tr', 'cc', 'lr', 'gra'].map((k) => {
            const lbl = k === 'tr' ? (h.isTask1 ? 'TA' : 'TR') : k.toUpperCase();
            const val = h.criteria[k];
            return val != null ? `<span class="ws-pill tabular" style="font-weight:750;">${lbl} ${Number(val).toFixed(1)}</span>` : '';
          }).join('')}</div>`
        : '';
      const fallbackPlainEssay = !reportRendered
        ? `
          <div style="padding:20px 24px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
              <div style="font-size:11.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.04em;color:var(--accent);">Bài viết của bạn (${h.wordCount || 0} words)</div>
              ${h.essay && window.IeltsGrader?.gradeWriting ? `<button type="button" class="btn btn-primary" style="padding:7px 14px;font-size:12.5px;border-radius:99px;" onclick="WritingStudio.regradeHistoryItem(${Number(idx) || 0})">Chấm chi tiết &amp; Mở Coach UI →</button>` : ''}
            </div>
            ${savedCritHtml}
            <div style="white-space:pre-wrap;font-family:Georgia,serif;font-size:16px;line-height:1.88;color:var(--ink);">${h.essay ? esc(h.essay) : '<em style="color:var(--ink-3);">Lượt nộp cũ trước khi nâng cấp lưu bài viết chi tiết.</em>'}</div>
          </div>`
        : '';

      if (useV8FullScreen) {
        bodyHtml = `<div id="ws-rev-v8-full" style="height:100%;overflow-y:auto;scrollbar-gutter:stable;overscroll-behavior:contain;">${reportRendered}</div>`;
      } else {
        const leftPaneHtml = t1Obj
          ? `
            <aside id="ws-rev-left" class="ws-ins-left ws-rev-left" style="flex:0 0 ${revRatio}%;">
              <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px;padding-bottom:7px;border-bottom:1px dashed var(--border);font-size:12px;color:var(--ink-2);">
                <strong style="padding:2px 8px;border-radius:6px;background:rgba(47,107,74,0.11);color:var(--accent);font-size:11.5px;">Part 1</strong>
                <span>${esc(t1Obj.source || h.type || 'Academic Task 1')}</span>
              </div>
              <p class="ws-ins-lead" style="margin-bottom:8px;">Summarise the visual information below:</p>
              <div class="ws-ins-prompt-text" style="margin-bottom:12px;">${esc(t1Obj.prompt || h.prompt || '')}</div>
              ${(t1Obj.imageUrl || t1Obj.chartData) ? `
                <div class="wt1-room-chart-card">
                  <div class="wt1-room-chart-head">
                    <strong>${t1Obj.source ? `${esc(t1Obj.source)} · ` : ''}${esc(t1Obj.type || 'Task 1')} · ${esc(t1Obj.title || '')}</strong>
                    <button type="button" class="ws-ins-plan-btn" onclick="WritingStudio.openTask1ChartZoom('${esc(t1Obj.id)}')">${WS_UI_SVG.zoomIn}<span>Phóng to biểu đồ</span></button>
                  </div>
                  ${revChartHtml}
                </div>
              ` : ''}
            </aside>
          `
          : (h.prompt ? `
            <aside id="ws-rev-left" class="ws-ins-left ws-rev-left" style="flex:0 0 ${revRatio}%;">
              <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px;padding-bottom:7px;border-bottom:1px dashed var(--border);font-size:12px;color:var(--ink-2);">
                <strong style="padding:2px 8px;border-radius:6px;background:rgba(47,107,74,0.11);color:var(--accent);font-size:11.5px;">Part 2</strong>
                <span>${esc(h.type || 'Academic Task 2')}</span>
              </div>
              <p class="ws-ins-lead" style="margin-bottom:8px;">Write about the following topic:</p>
              <div class="ws-ins-prompt-text">${esc(h.prompt)}</div>
            </aside>
          ` : '');

        const resizerHtml = hasLeftPrompt ? `
          <div id="ws-rev-resizer" class="ws-split-resizer" role="separator" aria-orientation="vertical" aria-label="Kéo để chỉnh tỉ lệ khung đề và bài chấm" aria-valuemin="${revBounds.min}" aria-valuemax="${revBounds.max}" aria-valuenow="${Math.round(revRatio)}" tabindex="0" title="Kéo qua lại · Nhấp đúp để đặt lại tỉ lệ chuẩn" onpointerdown="WritingStudio.startRevResize(event, ${isRevT1 ? 'true' : 'false'})" ondblclick="WritingStudio.resetRevSplit(${isRevT1 ? 'true' : 'false'})" onkeydown="WritingStudio.onRevResizerKey(event, ${isRevT1 ? 'true' : 'false'})">
            <span class="ws-split-resizer-bar" aria-hidden="true"></span>
          </div>
        ` : '';

        bodyHtml = `
          <div id="ws-rev-split" class="ws-rev-split">
            ${leftPaneHtml}
            ${resizerHtml}
            <section class="ws-rev-right">
              ${reportRendered || fallbackPlainEssay}
            </section>
          </div>`;
      }
    }

    const useUnifiedSingleBar = Boolean(useV8FullScreen && hasInteractiveReport);

    const overlay = document.createElement('div');
    overlay.id = 'ws-hist-review-modal';
    overlay.className = 'ws-rev-modal';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:10050;background:var(--bg, #F3F1EA);display:flex;flex-direction:column;overflow:hidden;';
    overlay.innerHTML = useUnifiedSingleBar
      ? `<div style="padding:0;overflow:hidden;flex:1;min-height:0;">${bodyHtml}</div>`
      : `
      <header style="padding:8px 14px;background:var(--surface);border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:nowrap;flex-shrink:0;">
        <div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1;overflow:hidden;">
          <button type="button" class="btn ws-hdr-ico-btn" style="flex-shrink:0;" onclick="WritingStudio.closeHistoryReview()">← Quay lại</button>
          <span class="ws-pill warm" style="flex-shrink:0;">${esc(h.type || 'Writing')}</span>
          ${!hasInteractiveReport ? `<span class="ws-pill ok tabular" style="flex-shrink:0;">${h.band ? `Band ${Number(h.band).toFixed(1)}` : `${h.wordCount || 0}w`}</span>` : ''}
          <strong style="font-size:14px;font-weight:800;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="${esc(h.prompt || '')}">${esc(h.prompt || 'Bài viết IELTS Writing')}</strong>
          <span style="font-size:12px;color:var(--ink-3);white-space:nowrap;flex-shrink:0;">${modeLbl} · ${h.wordCount || 0} từ${dt ? ` · ${dt}` : ''}</span>
        </div>
        <div style="display:flex;align-items:center;gap:7px;flex-shrink:0;">
          ${hasLeftPrompt ? `<button type="button" class="btn ws-hdr-ico-btn" id="ws-rev-toggle-prompt" aria-pressed="false" onclick="WritingStudio.toggleRevPrompt()" title="Thu gọn hoặc hiện lại khung đề bài">${WS_UI_SVG.panelLeft}<span>Ẩn đề</span></button>` : ''}
          <button type="button" class="btn ws-hdr-ico-btn" onclick="WritingStudio.openHistoryReviewInNewTab(${Number(idx) || 0})" title="Mở toàn màn hình ở một tab trình duyệt mới">${WS_UI_SVG.externalLink}<span>Mở tab mới</span></button>
          <button type="button" class="btn btn-primary ws-hdr-ico-btn" style="padding:5px 13px;" onclick="${retryCall}">Viết lại đề này →</button>
        </div>
      </header>
      <div style="padding:${useV8FullScreen ? '0' : '6px'};overflow:${h.isFull ? 'auto' : 'hidden'};flex:1;min-height:0;">${bodyHtml}</div>`;
    document.body.appendChild(overlay);
  }

  async function retryHistoryItem(idx) {
    const hist = getPracticeHist();
    const h = hist[Number(idx) || 0];
    if (!h) return;
    closeHistoryReview();
    if (pracState?.timerId) clearInterval(pracState.timerId);
    pracState = null;
    try {
      await window.AppLazyData?.loadBundle?.('writing');
    } catch (_) {}
    try {
      await window.TotoroUI?.enterSkillMode?.('Writing', 'practice');
    } catch (_) {}
    const mode = h.mode === 'exam' ? 'exam' : 'practice';
    if (h.isFull) {
      if (h.promptId && (DATA_T1().FULL_TESTS || []).some((x) => x.id === h.promptId)) {
        startFullWritingTest(h.promptId, mode);
      } else {
        toast('Không tìm thấy bộ Full Test này trong kho đề.');
      }
      return;
    }
    const isTask1 = Boolean(h.isTask1 || /^Task 1/i.test(String(h.type || '')));
    const fallbackPrompt = h.prompt ? {
      id: h.promptId || `hist_${Date.now().toString(36)}`,
      isCustom: true,
      isTask1,
      type: String(h.type || (isTask1 ? 'Task 1' : 'Task 2')).replace(/^Task 1\s*·\s*/i, ''),
      title: isTask1 ? h.prompt : undefined,
      prompt: h.prompt,
      source: 'Viết lại từ Lịch sử',
    } : null;
    startPracticePrompt(h.promptId || fallbackPrompt?.id || '', mode, fallbackPrompt);
  }

  async function regradeHistoryItem(idx) {
    const hist = getPracticeHist();
    const i = Number(idx) || 0;
    const h = hist[i];
    if (!h || !h.essay || !window.IeltsGrader?.gradeWriting) {
      toast('Chưa có nội dung bài viết để chấm chi tiết.');
      return;
    }
    const isTask1 = Boolean(h.isTask1 || /^Task 1/i.test(String(h.type || '')));
    const t1Obj = isTask1
      ? ((DATA_T1().TASK1_PROMPTS || []).find((x) => x.id === h.promptId) || findCustomPromptById(h.promptId))
      : null;
    const isInlineDataImg = Boolean(t1Obj && /^data:image\//i.test(String(t1Obj.imageUrl || '')));
    const lbl = isTask1
      ? 'Đang chấm chi tiết lại bài Task 1 theo 4 tiêu chí TA / CC / LR / GRA...'
      : 'Đang chấm chi tiết lại bài Task 2 theo 4 tiêu chí TR / CC / LR / GRA...';
    window.IeltsCoachUI?.showGradingModal?.(lbl, { force: true, mode: isTask1 ? 'task1' : 'task2' });
    try {
      const report = await window.IeltsGrader.gradeWriting({
        mode: isTask1 ? 'task1' : 'essay',
        essayType: t1Obj?.type || h.type || (isTask1 ? 'Task 1' : 'Task 2'),
        prompt: t1Obj?.prompt || h.prompt || '',
        imageUrl: (t1Obj && !isInlineDataImg) ? (t1Obj.imageUrl || '') : '',
        imageBase64: isInlineDataImg ? t1Obj.imageUrl : '',
        imageMime: isInlineDataImg ? (t1Obj.imageMime || 'image/jpeg') : '',
        text: h.essay,
      });
      if (report) {
        h.report = report;
        h.band = report.overall;
        h.engine = report.engine || h.engine || 'ai-examiner';
        h.criteria = {
          tr: report.criteria.tr.band,
          cc: report.criteria.cc.band,
          lr: report.criteria.lr.band,
          gra: report.criteria.gra.band,
        };
        savePracticeHist(hist);
        openHistoryReview(i);
        toast(`Đã mở bảng chấm chi tiết · Band ${Number(report.overall).toFixed(1)}!`);
      }
    } catch (err) {
      toast('Không chấm chi tiết được lúc này — thử lại sau vài giây nhé.');
    } finally {
      window.IeltsCoachUI?.hideGradingModal?.();
    }
  }

  function openHistoryReviewByPrompt(promptId) {
    const hist = getPracticeHist();
    const idx = hist.findIndex((h) => h && h.promptId === promptId);
    if (idx >= 0) openHistoryReview(idx);
    else toast('Chưa có bài nộp nào cho đề này.');
  }

  function renderWritingHomePanel(el) {
    if (!el) return;
    const hasFlowAccess = !window.AccessPolicy || window.AccessPolicy.can('writing.flow_mindmap');
    const st = getOverallStats();
    const subtopics = hasFlowAccess ? (DATA().SUBTOPICS || []) : [];
    const tprog = hasFlowAccess ? getTaskProgMap() : {};
    const hist = getPracticeHist();
    const t1List = DATA_T1().TASK1_PROMPTS || [];
    const t1Count = t1List.length;
    const t2List = DATA().PRACTICE_PROMPTS || [];
    const t2Count = t2List.length;
    const fullList = DATA_T1().FULL_TESTS || [];
    const fullCount = fullList.length;

    const doneIds = new Set(hist.map((h) => h.promptId));
    const t1Done = t1List.filter((p) => doneIds.has(p.id)).length;
    const t2Done = t2List.filter((p) => doneIds.has(p.id)).length;
    const fullDone = fullList.filter((f) => doneIds.has(f.id)).length;
    const totalPublicPrompts = t1Count + t2Count + fullCount;
    const donePublicPrompts = t1Done + t2Done + fullDone;
    const pracPct = Math.round((donePublicPrompts / Math.max(1, totalPublicPrompts)) * 100);
    const OV = window.TotoroUI?.OverviewVisual;
    const scoredHist = hist.filter((x) => Number(x.band) > 0);
    const avgBand = scoredHist.length
      ? (scoredHist.reduce((a, b) => a + Number(b.band), 0) / scoredHist.length)
      : 0;
    const bandSeries = scoredHist.slice(0, 6).reverse().map((x) => Number(x.band));

    const barsHtml = hasFlowAccess
      ? subtopics.map((s, idx) => {
          const sMods = (DATA().MODULES || []).filter((m) => m.subtopic === s.key);
          const done = sMods.filter((m) => tprog[m.id]?.status === 'completed').length;
          const pct = Math.round((done / Math.max(1, sMods.length)) * 100);
          const tones = ['is-warm', 'is-sage', 'is-teal', 'is-indigo'];
          return `
            <button type="button" class="ov-prog-tile" onclick="WritingStudio.openSubtopicFromHome('${esc(s.key)}')">
              <div class="ov-prog-tile-top">
                <span class="ov-prog-tile-ico ${tones[idx % 4]}">${OV?.ICONS?.pen || ''}</span>
                <strong class="ov-prog-tile-val tabular">${done}/${sMods.length}</strong>
              </div>
              <span class="ov-prog-tile-lbl">${esc(s.shortTitle)}</span>
              <div class="tot-mastery-bar"><div class="tot-seg-ok" style="width:${pct}%"></div></div>
            </button>
          `;
        }).join('')
      : [
          { label: 'Task 1 · Biểu đồ', done: t1Done, total: t1Count, view: 'task1', tone: 'is-teal', ico: OV?.ICONS?.chart || '' },
          { label: 'Task 2 · Đề thật', done: t2Done, total: t2Count, view: 'task2', tone: 'is-sage', ico: OV?.ICONS?.pen || '' },
          { label: 'Full Test · 60p', done: fullDone, total: fullCount, view: 'full', tone: 'is-warm', ico: OV?.ICONS?.clock || '' }
        ].map((g) => {
          const pct = Math.round((g.done / Math.max(1, g.total)) * 100);
          return `
            <button type="button" class="ov-prog-tile" onclick="window.TotoroUI.enterSkillMode('Writing', 'practice'); window.WritingStudio?.setPracView?.('${g.view}')">
              <div class="ov-prog-tile-top">
                <span class="ov-prog-tile-ico ${g.tone}">${g.ico}</span>
                <strong class="ov-prog-tile-val tabular">${g.done}/${g.total}</strong>
              </div>
              <span class="ov-prog-tile-lbl">${esc(g.label)}</span>
              <div class="tot-mastery-bar"><div class="tot-seg-ok" style="width:${pct}%"></div></div>
            </button>
          `;
        }).join('');

    const stRowsHtml = hasFlowAccess ? subtopics.map((s, idx) => {
      const sMods = (DATA().MODULES || []).filter((m) => m.subtopic === s.key);
      const done = sMods.filter((m) => tprog[m.id]?.status === 'completed').length;
      const pct = Math.round((done / Math.max(1, sMods.length)) * 100);
      return `
        <div class="ws-home-st-row" onclick="WritingStudio.openSubtopicFromHome('${esc(s.key)}')">
          <span class="ws-home-st-idx">0${idx + 1}</span>
          <div class="ws-home-st-main">
            <div class="ws-home-st-title">${esc(s.title)}</div>
            <div class="ws-home-st-desc">${esc(s.desc)}</div>
          </div>
          <div class="ws-home-st-right">
            <div class="ws-home-st-prog">
              <span class="ws-pill tabular">${done} / ${sMods.length}</span>
              <div class="ws-home-st-bar"><span style="width:${pct}%"></span></div>
            </div>
            <button type="button" class="tot-foot-btn">Học ngay →</button>
          </div>
        </div>
      `;
    }).join('') : '';

    const emptyHistHtml = `<div class="tot-empty-illustrated is-compact">
           <img class="tot-empty-mascot" src="assets/images/totoro_sitting_branch.webp" alt="" loading="lazy" decoding="async" draggable="false">
           <div class="tot-empty-copy">
             <strong>Chưa có bài Writing nào</strong>
             <span>Chọn Task 1, Task 2 hoặc Full Test 60p phía trên để chấm AI.</span>
           </div>
         </div>`;
    const fullHistHtml = OV?.paginatedHistory
      ? OV.paginatedHistory({
          key: 'writing_hist',
          pageSize: 5,
          placeholder: 'Tìm đề Writing, Task 1/2...',
          emptyHtml: emptyHistHtml,
          items: hist.map((h, idx) => {
            const dt = h.completedAt ? new Date(h.completedAt).toLocaleDateString('vi-VN') : '';
            const bandNum = Number(h.band || 0);
            return {
              badgeVal: bandNum ? bandNum.toFixed(1) : `${h.wordCount || 0}w`,
              badgeSub: bandNum ? 'Band' : 'Từ',
              tone: bandNum ? OV.bandTone(bandNum) : '',
              title: h.prompt || 'Writing Practice',
              searchText: `${h.prompt || ''} ${h.type || ''} ${dt} ${bandNum || ''}`,
              chips: [
                { ico: 'pen', text: h.type || 'Writing' },
                { ico: 'book', text: `${h.wordCount || 0}w` },
                { ico: 'clock', text: h.mode === 'exam' ? 'Thi thật' : 'Luyện tập' },
                dt ? { ico: 'cal', text: dt } : null,
              ],
              btnText: 'Xem bài',
              onClick: `WritingStudio.openHistoryReview(${idx})`,
            };
          }),
        })
      : (hist.length
          ? hist.slice(0, 5).map((h, idx) => {
              const dt = h.completedAt ? new Date(h.completedAt).toLocaleDateString('vi-VN') : '';
              const bandNum = Number(h.band || 0);
              return `
                <div class="rh-hist-row lh-flat-row" onclick="WritingStudio.openHistoryReview(${idx})" role="button" tabindex="0">
                  <div style="flex:1;min-width:0;">
                    <div class="rh-hist-title" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(h.prompt)}</div>
                    <div class="rh-hist-meta">${esc(h.type)} · ${h.wordCount || 0} words · ${h.mode === 'exam' ? 'Thi thật' : 'Luyện tập'}${dt ? ` · ${dt}` : ''}</div>
                  </div>
                  <div class="rh-hist-right">
                    <span class="tot-hist-badge tabular">${bandNum ? `B${bandNum.toFixed(1)}` : `${h.wordCount || 0}w`}</span>
                    <button type="button" class="tot-foot-btn" onclick="event.stopPropagation(); WritingStudio.openHistoryReview(${idx})">Xem bài</button>
                  </div>
                </div>
              `;
            }).join('')
          : emptyHistHtml);

    const wQuickTiles = [
      { name: `Task 1 · Biểu đồ`, meta: `${t1Count} đề Cam 14–20`, tag: '20p · TA', tone: 'is-teal', stroke: 'var(--ov-teal)', glyph: 'bars', ico: OV?.ICONS?.chart || '', act: "window.TotoroUI.enterSkillMode('Writing', 'practice'); window.WritingStudio?.setPracView?.('task1')" },
      { name: `Task 2 · Bài luận`, meta: `${t2Count} đề 2020–2026`, tag: '40p · TR', tone: 'is-sage', stroke: 'var(--ov-sage)', glyph: 'essay', ico: OV?.ICONS?.pen || '', act: "window.TotoroUI.enterSkillMode('Writing', 'practice'); window.WritingStudio?.setPracView?.('task2')" },
      { name: `Full Writing Test`, meta: `${fullCount} bộ P1 + P2`, tag: '60p · Thi thật', tone: 'is-warm', stroke: 'var(--ov-amber)', glyph: 'full', ico: OV?.ICONS?.clock || '', act: "window.TotoroUI.enterSkillMode('Writing', 'practice'); window.WritingStudio?.setPracView?.('full')" }
    ];
    if (hasFlowAccess) {
      wQuickTiles.push({ name: `Flow Idea Studio`, meta: `${st.tasksTotal} Module 3-Step`, tag: 'Tư duy', tone: 'is-indigo', stroke: 'var(--ov-indigo)', glyph: 'flow', ico: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="6" r="3"/><circle cx="18" cy="6" r="3"/><circle cx="12" cy="18" r="3"/><path d="M8.5 7.5 11 15.5M15.5 7.5 13 15.5"/></svg>', act: "window.TotoroUI.enterSkillMode('Writing', 'task')" });
    }
    const wQuickHtml = wQuickTiles.map((q) => `
      <button type="button" class="ov-quick-card" onclick="${q.act}">
        <div class="ov-quick-top">
          <span class="ov-quick-ico ${q.tone}">${q.ico}</span>
          <div class="ov-quick-glyph">
            ${OV ? OV.microGlyph(q.glyph, q.stroke) : ''}
            <span class="ov-quick-tag">${esc(q.tag)}</span>
          </div>
        </div>
        <div class="ov-quick-title">${esc(q.name)}</div>
        <div class="ov-quick-foot">
          <span class="ov-quick-meta tabular">${esc(q.meta)}</span>
          <span class="ov-quick-arr">${OV?.ICONS?.arrow || '→'}</span>
        </div>
      </button>
    `).join('');

    const wGaugePct = avgBand > 0
      ? Math.min(100, Math.round((avgBand / 9) * 100))
      : (hasFlowAccess ? (st.cardPct || 0) : pracPct);
    const progColsCls = (hasFlowAccess ? subtopics.length : 3) === 3 ? 'ov-cols-3' : '';

    el.innerHTML = `
      <div class="rh-layout rh-clean ov-pro">
        <div class="rh-top-asym">
          <div class="tot-hero-card rh-main-hero has-mascot is-writing">
            <div class="rh-hero-copy">
              <div class="rh-head-row">
                <span class="tot-icon-tile" aria-hidden="true" style="width:40px;height:40px;">
                  ${OV?.ICONS?.pen || '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>'}
                </span>
                <div>
                  <h2 class="tot-shell-title" style="margin:0;">IELTS Writing</h2>
                  <div class="ov-stat-pills tabular">
                    ${hasFlowAccess ? `
                      <span class="ov-stat-pill">${OV?.ICONS?.cards || ''}<strong>${st.masteredCards}</strong>/${st.totalCards} thẻ</span>
                      <span class="ov-stat-pill">${OV?.ICONS?.check || ''}<strong>${st.tasksDone}</strong>/${st.tasksTotal} Tasks</span>
                      <span class="ov-stat-pill">${OV?.ICONS?.pen || ''}<strong>${hist.length}</strong> bài nộp</span>
                    ` : `
                      <span class="ov-stat-pill">${OV?.ICONS?.chart || ''}<strong>${t1Count}</strong> Task 1</span>
                      <span class="ov-stat-pill">${OV?.ICONS?.pen || ''}<strong>${t2Count}</strong> Task 2</span>
                      <span class="ov-stat-pill">${OV?.ICONS?.clock || ''}<strong>${fullCount}</strong> Full 60p</span>
                    `}
                  </div>
                </div>
              </div>
              <div class="ov-prog-grid ${progColsCls}">${barsHtml}</div>
              <div class="rh-hero-actions">
                <button type="button" class="btn btn-primary tot-demo-btn" onclick="window.TotoroUI.enterSkillMode('Writing', 'practice')">${OV?.ICONS?.pen || ''}<span>Kho đề Writing</span>${OV?.ICONS?.arrow || ''}</button>
                ${hasFlowAccess ? `
                  <button type="button" class="tot-demo-btn" onclick="window.TotoroUI.enterSkillMode('Writing', 'flashcard')">${OV?.ICONS?.cards || ''}<span>Flashcard</span></button>
                  <button type="button" class="tot-demo-btn" onclick="window.TotoroUI.enterSkillMode('Writing', 'task')">${OV?.ICONS?.check || ''}<span>${st.tasksTotal} Tasks</span></button>
                ` : `
                  <button type="button" class="tot-demo-btn" onclick="window.TotoroUI.enterSkillMode('Writing', 'practice'); window.WritingStudio?.setPracView?.('task1')">${OV?.ICONS?.chart || ''}<span>Task 1</span></button>
                  <button type="button" class="tot-demo-btn" onclick="window.TotoroUI.enterSkillMode('Writing', 'practice'); window.WritingStudio?.setPracView?.('full')">${OV?.ICONS?.clock || ''}<span>Full 60p</span></button>
                `}
              </div>
            </div>
            <div class="rh-hero-mascot-stage" aria-hidden="true">
              <img class="rh-hero-mascot-img" src="assets/images/totoro_professor.webp" alt="" decoding="async" draggable="false">
            </div>
          </div>

          <div class="tot-home-panel rh-band-panel ov-score-panel">
            <div class="tot-panel-head" style="margin-bottom:0;">
              <div>
                <div class="tot-panel-title">Bảng điểm Writing</div>
              </div>
              <span class="ov-quick-tag tabular">${hist.length} bài</span>
            </div>
            <div class="ov-score-visual-row">
              ${OV ? OV.semicircleGauge({
                pct: wGaugePct,
                valueText: avgBand > 0 ? avgBand.toFixed(1) : `${wGaugePct}%`,
                labelText: avgBand > 0 ? 'Band TB' : 'Tiến độ',
                stroke: 'var(--ov-amber)',
                ariaLabel: 'Điểm trung bình Writing'
              }) : ''}
              ${OV ? OV.sparkline({
                values: bandSeries,
                stroke: 'var(--ov-amber)',
                title: 'Chuỗi Band viết',
                emptyHint: 'Nộp 1 bài để chấm & vẽ biểu đồ'
              }) : ''}
            </div>
            <div class="ov-kpi-strip tabular">
              ${hasFlowAccess ? `
                <div class="ov-kpi-cell"><span class="ov-kpi-ico">${OV?.ICONS?.cards || ''}</span><span class="ov-kpi-num">${st.masteredCards}/${st.totalCards}</span><span class="ov-kpi-lbl">Thẻ thuộc</span></div>
                <div class="ov-kpi-cell"><span class="ov-kpi-ico">${OV?.ICONS?.check || ''}</span><span class="ov-kpi-num">${st.tasksDone}/${st.tasksTotal}</span><span class="ov-kpi-lbl">Tasks</span></div>
                <div class="ov-kpi-cell"><span class="ov-kpi-ico">${OV?.ICONS?.pen || ''}</span><span class="ov-kpi-num">${hist.length}</span><span class="ov-kpi-lbl">Bài nộp</span></div>
              ` : `
                <div class="ov-kpi-cell"><span class="ov-kpi-ico">${OV?.ICONS?.chart || ''}</span><span class="ov-kpi-num">${t1Done}/${t1Count}</span><span class="ov-kpi-lbl">Task 1</span></div>
                <div class="ov-kpi-cell"><span class="ov-kpi-ico">${OV?.ICONS?.pen || ''}</span><span class="ov-kpi-num">${t2Done}/${t2Count}</span><span class="ov-kpi-lbl">Task 2</span></div>
                <div class="ov-kpi-cell"><span class="ov-kpi-ico">${OV?.ICONS?.clock || ''}</span><span class="ov-kpi-num">${fullDone}/${fullCount}</span><span class="ov-kpi-lbl">Full 60p</span></div>
              `}
            </div>
          </div>
        </div>

        <section class="rh-quick-section" aria-label="Mở nhanh Writing Studio">
          <div class="rh-quick-head">
            <h3 class="rh-section-lbl">Kho đề Writing</h3>
            <button type="button" class="rh-text-link" onclick="window.TotoroUI.enterSkillMode('Writing', 'practice')">Tất cả kho đề →</button>
          </div>
          <div class="rh-quick-grid ov-cards-grid ${!hasFlowAccess ? 'ov-cols-3' : ''}">${wQuickHtml}</div>
        </section>

        <div class="tot-home-panel">
          <div class="tot-panel-head">
            <div>
              <div class="tot-panel-title">Lịch sử làm bài Writing</div>
            </div>
            <span class="ov-quick-tag tabular">${hist.length} bài</span>
          </div>
          <div class="rh-hist-list is-flat">${fullHistHtml}</div>
        </div>

        ${hasFlowAccess ? `
          <div class="tot-home-panel">
            <div class="tot-panel-head">
              <div>
                <div class="tot-panel-title">Lộ trình Subtopic · Work &amp; Employment</div>
              </div>
              <button type="button" class="tot-foot-btn" onclick="window.TotoroUI.enterSkillMode('Writing', 'task')">Tất cả Task →</button>
            </div>
            <div class="ws-home-st-list">${stRowsHtml}</div>
          </div>
        ` : ''}
      </div>`;
  }

  function openSubtopicFromHome(stKey) {
    const first = (DATA().MODULES || []).find((m) => m.subtopic === stKey);
    if (first) state.selectedModId = first.id;
    state.taskHubSubtopic = stKey;
    window.TotoroUI?.enterSkillMode?.('Writing', 'flashcard');
  }

  function openSummaryModal() {
    const st = getOverallStats();
    showAntiCheatModal(
      'THỐNG KÊ TIẾN ĐỘ WRITING',
      `Đã thuộc ${st.masteredCards} / ${st.totalCards} thẻ Writing (${st.cardPct}%). Hoàn thành ${st.tasksDone} / ${st.tasksTotal} Task Idea và đã nộp ${st.practiceDone} bài luyện đề Task 2.`,
      false
    );
  }

  /* Check ?wtask=... assignment link on boot (fallback only if TeacherStudio is unavailable) */
  function checkIncomingWritingTaskParam() {
    try {
      if (window.TeacherStudio?.handleIncomingUrlIfMultiSkill) return;
      if (!B()?.getCurrentUser?.()) return;
      const sp = new URLSearchParams(window.location.search || '');
      const wtid = sp.get('wtask');
      if (wtid && getModById(wtid)) {
        setTimeout(() => openTask(wtid), 450);
      }
    } catch (_) {}
  }

  window.addEventListener('beforeunload', () => {
    if (examState && !examState.t3Finalized) saveWsTaskExamDraft();
    if (pracState && !pracState.submitted) savePracDraftToStorage(true);
  });

  function tryRestoreActiveWsRoom() {
    if (_wsRoomAutoRestoreDone || pracState) return;
    const savedRoom = getSavedActiveWsRoom();
    if (!savedRoom || !savedRoom.id) {
      _wsRoomAutoRestoreDone = true;
      return;
    }
    const activeView = window.TotoroUI?.getActiveView?.() || '';
    if (activeView && activeView !== 'practice') return;
    _wsRoomAutoRestoreDone = true;
    setTimeout(() => {
      if (pracState) return;
      if (savedRoom.isFull) startFullWritingTest(savedRoom.id, savedRoom.mode || 'practice');
      else startPracticePrompt(savedRoom.id, savedRoom.mode || 'practice');
    }, 60);
  }

  document.addEventListener('totoro:skill-changed', (e) => {
    const sk = String(e?.detail?.skill || '').toLowerCase();
    if (sk === 'writing') {
      renderFlashcardWorkspace();
      renderPracticeHub();
      tryRestoreActiveWsRoom();
    }
  });

  window.WritingStudio = {
    getShortFlowTitle: (modId) => SHORT_FLOW_TITLES[modId] || '',
    renderFlashcardWorkspace,
    renderTaskHub,
    renderPracticeHub,
    renderWritingHomePanel,
    openHistoryReview,
    retryHistoryItem,
    regradeHistoryItem,
    openHistoryReviewByPrompt,
    closeHistoryReview,
    getOverallStats,
    selectModule,
    toggleModDropdown,
    closeModDropdown,
    shuffleDeck,
    openCardListModal,
    syncLiveWidgets,
    toggleChunksOnly,
    toggleUnmastered,
    flipCard,
    stepCard,
    jumpCard,
    speakCurrent,
    assessCard,
    toggleFlowMask,
    revealFlowNode,
    submitRecallTyping,
    updateRecallSentenceDraft,
    submitRecallSentence,
    finishRecallPass,
    abortRecall,
    switchTaskHubSubtopic,
    copyTaskLink,
    openTask,
    exitTaskStudyMode,
    startTaskExam,
    teacherJumpExam,
    saveT1NodeDraft,
    checkTaskTest1,
    saveT2Paragraph,
    checkTaskTest2,
    selectT3Prompt,
    stepT3Prompt,
    saveT3Body,
    submitTaskTest3,
    requestExitTaskExam,
    closeTaskExamModal,
    answerSq,
    finishSqAndOpenTask,
    retrySq,
    closeSq,
    setPracView,
    setPracT1Type,
    togglePracOutline,
    setPracSubtopic,
    setPracType,
    setPracQuery,
    resetPracFilters,
    openRandomWritingPrompt,
    openCustomPromptModal,
    closeCustomPromptModal,
    setCustomPromptTask,
    setCustomPromptType,
    updateCustomPromptField,
    handleCustomChartFile,
    clearCustomChartImage,
    deleteCustomPrompt,
    launchCustomPrompt,
    launchPracticeFromTask,
    startPracticePrompt,
    startFullWritingTest,
    switchFullPart,
    savePracPlanDraft,
    openTask1ChartZoom,
    closeTask1ChartZoom,
    onPromptSelectionChange,
    applyPromptHighlight,
    clearPromptHighlights,
    getPracticeHistory: getPracticeHist,
    openHistoryReviewInNewTab,
    closePracticeRoom,
    togglePracTimerExact,
    togglePracPause,
    togglePracTimerVisibility,
    togglePracOptions,
    setPracContrast,
    setPracTextSize,
    setPracDrawerTab,
    copyVocabChip,
    togglePracPlan,
    toggleSubmittedEditor,
    clearPracPlan,
    startPracResize,
    resetPracSplit,
    onPracResizerKey,
    togglePracPromptCollapse,
    startRevResize,
    resetRevSplit,
    onRevResizerKey,
    toggleRevPrompt,
    updatePracWC,
    submitPracticeEssay,
    retryCurrentPracticePrompt,
    requestExitPractice,
    closeAcModal,
    confirmAcModal,
    checkCloudUnlock,
    checkCloudDeadline,
    openSubtopicFromHome,
    openSummaryModal,
    toastMsg: toast,
    checkIncomingWritingTaskParam
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', checkIncomingWritingTaskParam);
  } else {
    checkIncomingWritingTaskParam();
  }
})();
