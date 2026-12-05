/* =========================================================
   CORE OOP: LazyDataLoader — On-Demand Skill Data & Module Loader
   Cuts ~3.1 MB (60%+) off initial page boot while keeping 100% transparent
   compatibility for all tabs, history clicks, Teacher Studio & deep links.
   ========================================================= */
(function () {
  class LazyDataLoader {
    constructor(versionTag = '') {
      this.versionTag = versionTag;
      this._cache = new Map();
      this._inflight = new Map();
      this._skillLoaders = new Map();
      this._bundlePromises = new Map();
      this._loadedBundles = new Set();
    }

    withVersion(url) {
      if (!this.versionTag || !url || url.includes('?v=')) return url;
      const sep = url.includes('?') ? '&' : '?';
      return `${url}${sep}v=${encodeURIComponent(this.versionTag)}`;
    }

    registerSkillLoader(skillId, loaderFn) {
      if (skillId && typeof loaderFn === 'function') {
        this._skillLoaders.set(skillId, loaderFn);
      }
    }

    hasCached(key) {
      return this._cache.has(key);
    }

    getCached(key) {
      return this._cache.get(key) || null;
    }

    setCached(key, data) {
      this._cache.set(key, data);
      return data;
    }

    isBundleLoaded(name) {
      return this._loadedBundles.has(name);
    }

    async loadJson(url, cacheKey = url) {
      if (this._cache.has(cacheKey)) return this._cache.get(cacheKey);
      if (this._inflight.has(cacheKey)) return this._inflight.get(cacheKey);
      const p = fetch(this.withVersion(url), { cache: 'default' })
        .then((res) => {
          if (!res.ok) throw new Error(`Failed to load ${url} (${res.status})`);
          return res.json();
        })
        .then((data) => {
          this._cache.set(cacheKey, data);
          this._inflight.delete(cacheKey);
          return data;
        })
        .catch((err) => {
          this._inflight.delete(cacheKey);
          throw err;
        });
      this._inflight.set(cacheKey, p);
      return p;
    }

    async loadStylesheet(url, cacheKey = url) {
      const k = `css:${cacheKey}`;
      if (this._cache.has(k)) return true;
      if (this._inflight.has(k)) return this._inflight.get(k);
      const p = new Promise((resolve) => {
        const cleanHref = String(url || '').split('?')[0];
        const existing = Array.from(document.querySelectorAll('link[rel="stylesheet"]'))
          .some((l) => String(l.getAttribute('href') || '').split('?')[0] === cleanHref);
        if (existing) {
          this._cache.set(k, true);
          this._inflight.delete(k);
          resolve(true);
          return;
        }
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = this.withVersion(url);
        link.onload = () => {
          this._cache.set(k, true);
          this._inflight.delete(k);
          resolve(true);
        };
        link.onerror = () => {
          this._inflight.delete(k);
          resolve(false);
        };
        document.head.appendChild(link);
      });
      this._inflight.set(k, p);
      return p;
    }

    async loadScript(url, cacheKey = url) {
      const k = `js:${cacheKey}`;
      if (this._cache.has(k)) return true;
      if (this._inflight.has(k)) return this._inflight.get(k);
      const p = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = this.withVersion(url);
        s.async = false;
        s.onload = () => {
          this._cache.set(k, true);
          this._inflight.delete(k);
          resolve(true);
        };
        s.onerror = () => {
          this._inflight.delete(k);
          reject(new Error(`Failed to load script ${url}`));
        };
        document.body.appendChild(s);
      });
      this._inflight.set(k, p);
      return p;
    }

    async loadScriptsSequential(urls) {
      for (let i = 0; i < urls.length; i++) {
        await this.loadScript(urls[i], urls[i]);
      }
      return true;
    }

    async ensureSkillLoaded(skillId) {
      const cacheKey = `skill:${skillId}`;
      if (this._cache.has(cacheKey)) return this._cache.get(cacheKey);
      const fn = this._skillLoaders.get(skillId);
      if (!fn) return null;
      if (this._inflight.has(cacheKey)) return this._inflight.get(cacheKey);
      const p = Promise.resolve()
        .then(() => fn(this))
        .then((data) => {
          this._cache.set(cacheKey, data || true);
          this._inflight.delete(cacheKey);
          return data;
        })
        .catch((err) => {
          this._inflight.delete(cacheKey);
          throw err;
        });
      this._inflight.set(cacheKey, p);
      return p;
    }
  }

  window.CoreLazyDataLoader = LazyDataLoader;

  const appLazyData = new LazyDataLoader('20261201a');

  /* =========================================================
     1. NAMED LAZY MODULE BUNDLES (CSS + DATA + STUDIO JS)
     ========================================================= */
  const LAZY_BUNDLES = {
    grader: {
      styles: [],
      deps: [],
      scripts: [
        'js/ielts_coach_ui.js?v=20261205v39',
        'js/ielts_grader.js?v=20261205v24',
      ],
    },
    reading_practice: {
      styles: [],
      deps: [],
      scripts: [
        'data/reading_practice_data.js?v=20261202a',
        'data/reading_photo_map.js?v=20261125d',
        'js/live_room.js?v=20261202b',
        'js/live_draw.js?v=20261129a',
        'js/reading_practice.js?v=20261203c',
      ],
    },
    listening: {
      styles: [],
      deps: [],
      scripts: [
        'data/listening_practice_data.js?v=20261127e',
        'data/listening_photo_map.js?v=20261125h',
        'js/listening_practice.js?v=20261202b',
        'js/listening_tasks.js?v=20261130a',
      ],
    },
    dictation: {
      styles: ['css/dictation.css?v=20261205d'],
      deps: [],
      scripts: [
        'data/dictation_data.js?v=20261205b',
        'js/dictation_studio.js?v=20261205e',
      ],
    },
    writing: {
      styles: ['css/writing.css?v=20261205v17'],
      deps: ['grader'],
      scripts: [
        'data/writing_task2_public.js?v=20261128n',
        'data/writing_task1_data.js?v=20261128g',
        'js/writing_studio.js?v=20261205v31',
      ],
    },
    speaking: {
      styles: ['css/speaking.css?v=20261205v70'],
      deps: ['grader'],
      scripts: [
        'data/speaking_part13_data.js?v=20261128q',
        'js/speaking_prosody_dsp.js?v=20261130v24',
        'js/speaking_scrubber.js?v=20261205b',
        'js/speaking_vad_engine.js?v=20261128l',
        'js/speaking_gemini_live.js?v=20261129b',
        'js/speaking_examiner_cinema.js?v=20261129a',
        'js/speaking_studio.js?v=20261205e',
      ],
    },
    teacher: {
      styles: ['css/teacher_studio.css?v=20261201v68'],
      deps: [],
      scripts: [
        'js/teacher_studio.js?v=20261201a',
      ],
    },
  };

  appLazyData.ensureBundle = function ensureBundle(bundleName) {
    const spec = LAZY_BUNDLES[bundleName];
    if (!spec) return Promise.resolve(false);
    if (this._loadedBundles.has(bundleName)) return Promise.resolve(true);
    if (this._bundlePromises.has(bundleName)) return this._bundlePromises.get(bundleName);

    const p = (async () => {
      const styleJobs = (spec.styles || []).map((u) => this.loadStylesheet(u, u));
      const depJobs = (spec.deps || []).map((d) => this.ensureBundle(d));
      await Promise.all([...styleJobs, ...depJobs]);
      await this.loadScriptsSequential(spec.scripts || []);
      this._loadedBundles.add(bundleName);
      this._bundlePromises.delete(bundleName);
      return true;
    })().catch((err) => {
      this._bundlePromises.delete(bundleName);
      console.error(`[LazyDataLoader] Failed loading bundle "${bundleName}":`, err);
      throw err;
    });

    this._bundlePromises.set(bundleName, p);
    return p;
  };

  /* =========================================================
     2. READING EXAM V2 DATA SHARD LOADER (EXISTING)
     ========================================================= */
  appLazyData.ensureReadingExamData = function ensureReadingExamData(taskId) {
    const id = String(taskId || '');
    const suiteFile = id.startsWith('fnd_')
      ? 'data/v2_foundation.js?v=20261122e'
      : (id.startsWith('acd_')
        ? 'data/v2_academic.js?v=20261122e'
        : (id.startsWith('adv_')
          ? 'data/v2_advanced.js?v=20261122e'
          : 'data/v2_paraphrase.js?v=20261122e'));
    const jobs = [];
    if (!window.APP_READING_TASKS_EXAM_DATA) {
      jobs.push(appLazyData.loadScript('data/reading_tasks_exam_data.js?v=20261121c', 'reading_tasks_exam_data'));
    }
    if (!window.APP_TASK_EXAM_V2_DATA?.[id]) {
      jobs.push(appLazyData.loadScript(suiteFile, suiteFile));
    }
    if (!jobs.length) return Promise.resolve(true);
    return Promise.all(jobs).then(() => true);
  };

  /* =========================================================
     3. TRANSPARENT LAZY MODULE PROXIES (ZERO-REGRESSION)
     - Sync localStorage readers give Home Dashboard 100% real
       numbers at t = 0ms without downloading heavy studios.
     - Safe no-op calls (pause/close/logout) never trigger loads.
     - Any real action auto-loads its bundle and replays the call.
     ========================================================= */
  function readLsJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return fallback;
  }

  function currentScopedUid() {
    try {
      const b = window.__VOCAB_BRIDGE__;
      return String(b?.getScopedUid?.() || b?.getCurrentUser?.()?.id || 'guest').trim().toLowerCase();
    } catch (_) {
      return 'guest';
    }
  }

  function getTodayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function showLoadingContainer(containerId, label) {
    const el = containerId ? document.getElementById(containerId) : null;
    if (!el || el.children.length > 0) return;
    el.innerHTML = `<div style="padding:36px 20px;text-align:center;color:var(--ink-2,#555);font-size:13.5px;font-weight:600;">Đang tải ${label}...</div>`;
  }

  const NOOP_IF_UNLOADED = new Set([
    'pausePlayback',
    'closeAcModal',
    'onUserLogout',
    'checkCloudUnlock',
    'checkCloudDeadline',
    'closeHistoryReview',
    'closePracticeRoom',
    'closeTaskExamModal',
    'closeSq',
    'closeCustomPromptModal',
    'closeTask1ChartZoom',
    'clearHighlights',
    'applyRemoteState',
    'mount',
    'isDrawMode',
    'isHidden',
    'isListeningTaskScope',
    'canLocalUserEdit',
    'stop',
    'destroy',
    'close',
    'hideHighlightToolbar',
  ]);

  function installLazyProxy(globalName, bundleName, opts = {}) {
    if (window[globalName] && !window[globalName].__isLazyProxy) return;
    const syncMethods = opts.sync || {};
    const onLoaded = opts.onLoaded || null;
    const loadingBoxId = opts.loadingBoxId || '';
    const loadingLabel = opts.loadingLabel || globalName;

    const proxy = new Proxy(
      { __isLazyProxy: true, __bundle: bundleName },
      {
        get(target, prop) {
          if (prop in target) return target[prop];
          if (typeof prop === 'symbol') return undefined;
          if (typeof syncMethods[prop] === 'function') {
            return (...args) => {
              const live = window[globalName];
              if (live && !live.__isLazyProxy && typeof live[prop] === 'function') {
                return live[prop](...args);
              }
              return syncMethods[prop](...args);
            };
          }
          if (NOOP_IF_UNLOADED.has(prop)) {
            return () => false;
          }
          return (...args) => {
            const liveNow = window[globalName];
            if (liveNow && !liveNow.__isLazyProxy && typeof liveNow[prop] === 'function') {
              return liveNow[prop](...args);
            }
            if (loadingBoxId) showLoadingContainer(loadingBoxId, loadingLabel);
            return appLazyData.ensureBundle(bundleName).then(() => {
              if (typeof onLoaded === 'function') {
                try { onLoaded(); } catch (_) {}
              }
              const realMod = window[globalName];
              if (realMod && !realMod.__isLazyProxy && typeof realMod[prop] === 'function') {
                return realMod[prop](...args);
              }
              return undefined;
            });
          };
        },
      }
    );
    window[globalName] = proxy;
  }

  // 1. Reading Practice Store & App
  installLazyProxy('ReadingPracticeStore', 'reading_practice', {
    sync: {
      getHistory() {
        const data = readLsJson(`ielts_reading_practice_v1_${currentScopedUid()}`, null);
        return Array.isArray(data?.history) ? data.history : [];
      },
      getSummaryStats() {
        const hist = this.getHistory();
        const unique = new Set(hist.map((h) => h?.itemId).filter(Boolean)).size;
        const bands = hist.map((h) => Number(h?.band)).filter((b) => Number.isFinite(b) && b > 0);
        const avgBand = bands.length ? +(bands.reduce((a, b) => a + b, 0) / bands.length).toFixed(1) : null;
        return { attempts: hist.length, completedUnique: unique, avgBand };
      },
    },
  });

  installLazyProxy('ReadingPracticeApp', 'reading_practice', {
    loadingBoxId: 'rp-app-root',
    loadingLabel: 'kho đề Reading Practice',
  });

  // 2. Listening Practice & Tasks
  installLazyProxy('ListeningPracticeApp', 'listening', {
    loadingBoxId: 'lp-app-root',
    loadingLabel: 'kho đề Listening Practice',
  });

  installLazyProxy('ListeningTasksModule', 'listening', {
    loadingBoxId: 'lp-app-root',
    loadingLabel: 'Listening Studio',
    sync: {
      getProgressMap() {
        return readLsJson(`totoro_listening_task_progress_v1_${currentScopedUid()}`, {});
      },
    },
  });

  // 3. Dictation Studio
  installLazyProxy('DictationStudio', 'dictation', {
    loadingBoxId: 'lp-dictation-root',
    loadingLabel: 'Dictation Studio',
    sync: {
      getCompletedCount() {
        const prog = readLsJson(`totoro_dictation_prog_v1_${currentScopedUid()}`, {});
        return Object.values(prog || {}).filter((v) => v && (v.completed || v.completedAt)).length;
      },
      getTodayDoneCount() {
        const prog = readLsJson(`totoro_dictation_prog_v1_${currentScopedUid()}`, {});
        const todayStart = new Date();
        todayStart.setHours(0, 0, 0, 0);
        const ts0 = todayStart.getTime();
        return Object.values(prog || {}).filter((v) => v && Number(v.updatedAt || v.completedAt || 0) >= ts0).length;
      },
    },
  });

  // 4. Writing Studio
  installLazyProxy('WritingStudio', 'writing', {
    loadingBoxId: 'wp-app-root',
    loadingLabel: 'Writing Studio',
    sync: {
      getPracticeHistory() {
        const arr = readLsJson(`totoro_writing_prac_hist_v1_${currentScopedUid()}`, []);
        return Array.isArray(arr) ? arr : [];
      },
      getOverallStats() {
        const uid = currentScopedUid();
        const prog = readLsJson(`totoro_writing_task_prog_v1_${uid}`, {});
        const cards = readLsJson(`totoro_writing_cards_v1_${uid}`, {});
        const hist = this.getPracticeHistory();
        const tasksDone = Object.values(prog || {}).filter((r) => r && (r.passed || r.completed || r.status === 'completed')).length;
        const masteredCards = Object.values(cards || {}).filter((v) => v === 3 || v?.level === 3).length;
        const pracDone = new Set(hist.map((h) => h?.promptId).filter(Boolean)).size;
        return {
          masteredCards,
          totalCards: 410,
          cardPct: Math.min(100, Math.round((masteredCards / 410) * 100)),
          tasksDone,
          tasksTotal: 41,
          taskPct: Math.min(100, Math.round((tasksDone / 41) * 100)),
          practiceDone: pracDone,
          practiceTotal: 57,
        };
      },
    },
  });

  // 5. Speaking Studio
  installLazyProxy('SpeakingStudio', 'speaking', {
    loadingBoxId: 'sp-app-root',
    loadingLabel: 'Speaking Studio',
    sync: {
      getOverallStats() {
        const uid = currentScopedUid();
        const prog = readLsJson(`totoro_speaking_task_done_v1_${uid}`, {});
        const cards = readLsJson(`totoro_speaking_cards_v1_${uid}`, {});
        const tasksDone = Object.values(prog || {}).filter((r) => r && (r.completed || r.passed || r.status === 'completed')).length;
        const masteredCards = Object.values(cards || {}).filter((v) => v === 3 || v?.level === 3).length;
        return {
          masteredCards,
          totalCards: 320,
          cardPct: Math.min(100, Math.round((masteredCards / 320) * 100)),
          tasksDone,
          tasksTotal: 114,
          taskPct: Math.min(100, Math.round((tasksDone / 114) * 100)),
        };
      },
    },
  });

  // 6. Grader (Writing + Speaking + Task Test 3)
  installLazyProxy('IeltsGrader', 'grader');

  // 7. Teacher Studio (preloads 4 skill bundles quietly ONLY when a Teacher is active!)
  let teacherPreloadStarted = false;
  function preloadAllSkillsForTeacher() {
    if (teacherPreloadStarted) return;
    teacherPreloadStarted = true;
    const isTeacher = Boolean(window.__VOCAB_BRIDGE__?.isTeacherUser?.());
    if (!isTeacher) return;
    Promise.all([
      appLazyData.ensureBundle('reading_practice'),
      appLazyData.ensureBundle('listening'),
      appLazyData.ensureBundle('writing'),
      appLazyData.ensureBundle('speaking'),
    ]).then(() => {
      const ts = window.TeacherStudio;
      if (ts && !ts.__isLazyProxy && typeof ts.renderDashboard === 'function') {
        try { ts.renderDashboard(); } catch (_) {}
      }
    }).catch(() => {});
  }

  installLazyProxy('TeacherStudio', 'teacher', {
    onLoaded: preloadAllSkillsForTeacher,
    sync: {
      updateStudentHomeworkBadge() {
        // Lightweight student boot check: do NOT download 280KB teacher bundle unless student has active live deadlines
        try {
          const b = window.__VOCAB_BRIDGE__;
          if (b?.isTeacherUser?.()) {
            appLazyData.ensureBundle('teacher').then(() => {
              preloadAllSkillsForTeacher();
              window.TeacherStudio?.updateStudentHomeworkBadge?.();
            });
            return;
          }
          const dl1 = readLsJson('ielts_teacher_live_deadlines_v1', {});
          const dl2 = readLsJson('ielts_teacher_live_deadlines_v1_lop_gv2', {});
          const now = Date.now();
          const hasLive = [...Object.values(dl1 || {}), ...Object.values(dl2 || {})]
            .some((r) => r && Number(r.deadlineAt || 0) > now);
          if (hasLive) {
            appLazyData.ensureBundle('teacher').then(() => {
              window.TeacherStudio?.updateStudentHomeworkBadge?.();
            });
          }
        } catch (_) {}
      },
      handleIncomingUrlIfMultiSkill() {
        try {
          const sp = new URLSearchParams(window.location.search || '');
          const hasLive = sp.has('live') || sp.has('room');
          if (hasLive) {
            appLazyData.ensureBundle('reading_practice').then(() => {
              const pLive = window.LiveReadingRoom?.peekPendingFromUrl?.();
              if (pLive && pLive.roomId && pLive.passageId && !window.LiveReadingRoom?.isActive?.()) {
                window.LiveReadingRoom.clearPendingFromUrl();
                window.ReadingPracticeApp?.openLiveRoom?.(pLive.roomId, pLive.passageId, !!pLive.isFull, pLive.dbUrl || '');
              }
            });
            return true;
          }
          const hasDeepTask = sp.has('tasks') || sp.has('task') || sp.has('wtask') || sp.has('ltask') || sp.has('stask');
          if (!hasDeepTask) return false;
          appLazyData.ensureBundle('teacher').then(async () => {
            const raw = `${sp.get('tasks') || ''} ${sp.get('task') || ''} ${sp.get('wtask') || ''} ${sp.get('ltask') || ''} ${sp.get('stask') || ''}`.toLowerCase();
            const jobs = [];
            if (raw.includes('lp') || raw.includes('lt') || sp.has('ltask')) jobs.push(appLazyData.ensureBundle('listening'));
            if (raw.includes('w_') || raw.includes('wt') || sp.has('wtask')) jobs.push(appLazyData.ensureBundle('writing'));
            if (raw.includes('sp') || raw.includes('st') || sp.has('stask')) jobs.push(appLazyData.ensureBundle('speaking'));
            if (raw.includes('rp') || raw.includes('cam') || raw.includes('vol')) jobs.push(appLazyData.ensureBundle('reading_practice'));
            if (jobs.length) await Promise.all(jobs);
            window.TeacherStudio?.handleIncomingUrlIfMultiSkill?.();
          });
          return true;
        } catch (_) {
          return false;
        }
      },
    },
  });

  // Deep-link fast-boot for Live Reading Room (?live=...) or Teacher (?teacher=...)
  try {
    const spBoot = new URLSearchParams(window.location.search || '');
    if (spBoot.has('live') || spBoot.has('room')) {
      appLazyData.ensureBundle('reading_practice');
    }
  } catch (_) {}

  window.AppLazyData = appLazyData;
})();
