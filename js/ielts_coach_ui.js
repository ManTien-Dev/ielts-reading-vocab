/**
 * Totoro IELTS Master — V8.1 Full-Screen Inline Coaching & Self-Repair UI (`js/ielts_coach_ui.js`)
 *
 * Dedicated presentation & guided self-repair layer, cleanly decoupled from grading math (`js/ielts_grader.js`).
 * Features:
 *   - Clean centered Washi reading sheet (default 900px / 17px justified serif) + Page Zoom (85% · 100% · 115% · 130% · Full)
 *   - Collapsible Prompt strip right on top of the sheet (+ inline Task 1 Chart viewer toggle)
 *   - Sticky 1-row top bar with 4 accessible tabs (`role="tablist"`):
 *       1) Sửa lỗi (Stage 1): inline error highlights in reading order (1..N) + 3-Tier Socratic Popover -> builds `Bài Fixed`
 *       2) Nâng cấp (Stage 2): inline 5-pillar upgrades (Ý tưởng · Triển khai ý · Mạch lạc · Từ vựng · Ngữ pháp)
 *          directly on `Bài Fixed` with wide inline guide popover -> builds `Bài Nâng cấp`
 *       3) So sánh (Stage 3): full-width Prompt on top + 2 clean 50/50 columns:
 *          Left (`Bài cũ` ↔ `Bài Fixed` + compact Band) | Right (`Bài Nâng cấp` + compact Band + Re-grade + LCS diff)
 *       4) 4 tiêu chí (Stage 4): 2x2 hairline rubric matrix (`ig-rubric-grid`, `ig-segs`, `ig-subs`)
 *   - Static 0-cost English grammar term micro-tooltips & Esc / Alt+←/→ keyboard shortcuts
 */
(function (global) {
  'use strict';

  const _STORE = Object.create(null);
  let _SEQ = 0;

  const ZOOM_PRESETS = [
    { key: '85',  label: '85%',  width: '760px',  font: '15.5px' },
    { key: '100', label: '100%', width: '900px',  font: '17px' },
    { key: '115', label: '115%', width: '1040px', font: '18.2px' },
    { key: '130', label: '130%', width: '1180px', font: '19.5px' },
    { key: 'full', label: 'Full', width: '100%',  font: '17.5px' },
  ];
  const ZOOM_STORAGE_KEY = 'totoro_ig_zoom_v8';

  const SVG = {
    check: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
    close: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
    arrow: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>',
  };

  /* Static 0-cost glossary */
  const TERMS = {
    'Countable': 'Danh từ đếm được (a book, two books).',
    'Countable noun': 'Danh từ đếm được (a book, two books).',
    'Uncountable': 'Danh từ không đếm được — không thêm a/an, -s (information, advice, technology).',
    'Uncountable noun': 'Danh từ không đếm được — không thêm a/an, -s (information, advice, technology).',
    'Singular countable noun': 'Danh từ đếm được số ít (a cup, the season).',
    'Plural noun': 'Danh từ số nhiều (friends, students).',
    'Article': 'Mạo từ đứng trước danh từ (a, an, the).',
    'Collocation': 'Cặp từ hay đi liền tự nhiên trong tiếng Anh (vd: play a pivotal role).',
    'Academic collocation': 'Cặp từ đi liền tự nhiên trong văn học thuật (play a pivotal role).',
    'Final sound': 'Âm cuối của từ (quyết định độ rõ khi người bản xứ nghe).',
    'Overgeneralization': 'Khẳng định quá tuyệt đối, thiếu rào đón (always, immediately, everyone).',
    'Comma splice': 'Lỗi nối 2 mệnh đề độc lập chỉ bằng dấu phẩy (cần dấu chấm, chấm phẩy hoặc từ nối).',
    'Passive voice': 'Thể bị động (be + V3/ed), dùng khi chủ ngữ chịu tác động.',
    'Relative clause': 'Mệnh đề quan hệ (which, who, that...) bổ nghĩa cho danh từ đứng trước.',
    'Overview': 'Đoạn tóm tắt xu hướng lớn nhất của biểu đồ Task 1 (không liệt kê số liệu vụn).',
    'Thesis': 'Câu nêu rõ lập trường chính của cả bài Task 2 ở cuối Mở bài.',
  };

  function getSavedZoomIdx() {
    try {
      const k = global.localStorage?.getItem(ZOOM_STORAGE_KEY);
      const idx = ZOOM_PRESETS.findIndex((z) => z.key === k);
      if (idx >= 0) return idx;
    } catch (_) {}
    return 1; // Default 100% (900px / 17px — exact match to approved layout)
  }

  function saveZoomIdx(idx) {
    try {
      const z = ZOOM_PRESETS[idx];
      if (z) global.localStorage?.setItem(ZOOM_STORAGE_KEY, z.key);
    } catch (_) {}
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fmtRich(str, rid, activeTerm) {
    return esc(str)
      .replace(/\*\*([^*]+)\*\*/g, (_, t) => {
        const def = TERMS[t];
        if (!def) return `<strong style="color:var(--ink,#1e1d1a);font-weight:700;">${t}</strong>`;
        const safeArg = t.replace(/&#39;/g, '').replace(/'/g, '');
        const onCls = activeTerm === t ? ' on' : '';
        return `<span class="ig-term-wrap${onCls}"><button type="button" class="ig-term-btn" onclick="window.IeltsCoachUI._ui.toggleTerm('${rid}','${safeArg}',event)">${t}</button><span class="ig-term-tip">${esc(def)}</span></span>`;
      })
      .replace(/\*([^*]+)\*/g, '<em>$1</em>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');
  }

  function injectStyles() {
    if (typeof document === 'undefined') return;
    const prev = document.getElementById('ielts-coach-ui-css');
    if (prev && prev.dataset && prev.dataset.ver === 'v81') return;
    if (prev && prev.remove) prev.remove();
    const style = document.createElement('style');
    style.id = 'ielts-coach-ui-css';
    if (style.dataset) style.dataset.ver = 'v81';
    style.textContent = `
      .ig-report{
        --ig-ease:cubic-bezier(0.23,1,0.32,1);
        --ig-canvas:var(--bg,#f3f1ea);
        --ig-bg:var(--surface,#fcfbf7);
        --ig-sub:var(--surface-panel,#f5f2ea);
        --ig-muted:var(--surface-muted,#eae5d9);
        --ig-ink:var(--ink,#1e1d1a);
        --ig-ink2:var(--ink-2,#555048);
        --ig-ink3:var(--ink-3,#837d73);
        --ig-bd:var(--border,rgba(30,29,26,.10));
        --ig-bd2:var(--border-strong,rgba(30,29,26,.20));
        --ig-acc:var(--accent,#365d3d);
        --ig-acc-bg:var(--ok-soft,#e6efe8);
        --ig-acc-ink:var(--accent-ink,#ffffff);
        --ig-gra:var(--danger,#b03a2e);
        --ig-gra-bg:var(--danger-soft,rgba(176,58,46,.10));
        --ig-tr:var(--streak,#945815);
        --ig-tr-bg:var(--streak-soft,rgba(148,88,21,.10));
        --ig-lr:var(--info,#2a6e62);
        --ig-lr-bg:var(--info-soft,rgba(42,110,98,.10));
        --ig-cc:#285d7c;
        --ig-cc-bg:rgba(40,93,124,.10);
        --ig-dev:#8b4a6e;
        --ig-dev-bg:rgba(139,74,110,.10);
        --ig-sheet-w:900px;
        --ig-essay-fs:17px;
        position:relative;background:var(--ig-canvas);
        color:var(--ig-ink);text-align:left;font-size:15px;line-height:1.58;overflow:visible;
      }
      html[data-theme="dark"] .ig-report{
        --ig-canvas:#141715;--ig-bg:#1b201d;--ig-sub:#222824;--ig-muted:#2d3530;
        --ig-cc:#7ec2e0;--ig-cc-bg:rgba(126,194,224,.16);
        --ig-dev:#dfa0c2;--ig-dev-bg:rgba(223,160,194,.16);
      }
      .ig-btn{cursor:pointer;transition:transform 150ms var(--ig-ease),background-color 140ms var(--ig-ease),border-color 140ms var(--ig-ease),color 140ms var(--ig-ease);}
      .ig-btn:active{transform:scale(0.97);}
      .ig-btn:focus-visible{outline:2px solid var(--ig-acc);outline-offset:2px;}
      .ig-btn:disabled{opacity:.5;cursor:not-allowed;transform:none;}
      .ig-tabnum{font-variant-numeric:tabular-nums;}

      /* 1. Clean 1-Row Sticky Navigation Bar */
      .ig-bar{
        position:sticky;top:0;z-index:25;padding:9px 20px;
        border-bottom:1px solid var(--ig-bd);
        background:color-mix(in srgb,var(--ig-bg) 96%,transparent);
        backdrop-filter:blur(8px);
        display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;
      }
      .ig-bar-left{display:flex;align-items:center;gap:8px;min-width:0;flex:1 1 auto;}
      .ig-bar-right{display:flex;align-items:center;gap:8px;flex-shrink:0;}
      .ig-steps{display:flex;align-items:center;gap:4px;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;min-width:0;}
      .ig-steps::-webkit-scrollbar{display:none;}
      .ig-step{
        flex:none;position:relative;display:inline-flex;align-items:center;gap:5px;
        padding:6.5px 13px;border-radius:8px;border:none;
        background:transparent;color:var(--ig-ink2);font-size:13px;font-weight:650;white-space:nowrap;
      }
      .ig-step:hover{background:var(--ig-sub);color:var(--ig-ink);}
      .ig-step[aria-selected="true"],.ig-step.on{background:var(--ig-acc);color:var(--ig-acc-ink);}
      .ig-step.done:not([aria-selected="true"]){color:var(--ig-acc);background:var(--ig-acc-bg);}

      /* Compact Page Zoom Control (85% · 100% · 115% · 130% · Full) */
      .ig-zoom{display:inline-flex;align-items:center;border:1px solid var(--ig-bd);border-radius:8px;background:var(--ig-bg);overflow:hidden;}
      .ig-zoom-btn{border:none;background:transparent;color:var(--ig-ink2);font-size:12.5px;font-weight:700;padding:4px 8px;line-height:1.2;}
      .ig-zoom-btn:hover:not(:disabled){background:var(--ig-sub);color:var(--ig-ink);}
      .ig-zoom-val{border-left:1px solid var(--ig-bd);border-right:1px solid var(--ig-bd);min-width:44px;text-align:center;font-size:11.8px;font-weight:700;color:var(--ig-ink);}

      .ig-sticky-band{flex-shrink:0;display:inline-flex;align-items:center;gap:4px;padding:4px 10px;border-radius:99px;background:var(--ig-acc-bg);color:var(--ig-acc);font-size:12.2px;font-weight:800;}
      .ig-sticky-band.is-mid{background:var(--ig-tr-bg);color:var(--ig-tr);}
      .ig-sticky-band.is-low{background:var(--ig-gra-bg);color:var(--ig-gra);}
      .ig-notice{padding:9px 20px;background:var(--ig-tr-bg);color:var(--ig-tr);font-size:13px;font-weight:600;border-bottom:1px solid var(--ig-bd);}

      /* 2. Centered Washi Sheet (Default 900px, scales smoothly with zoom) */
      .ig-stage-wrap{padding:16px 20px 44px;}
      @media(max-width:640px){.ig-stage-wrap{padding:10px 8px 32px;}}
      .ig-sheet{
        max-width:var(--ig-sheet-w,900px);margin:0 auto;
        background:var(--ig-bg);border:1px solid var(--ig-bd);border-radius:14px;
        box-shadow:0 2px 10px rgba(30,29,26,.03);position:relative;overflow:visible;
        transition:max-width 180ms var(--ig-ease);
      }

      /* Top Prompt Strip right inside the Sheet (and full-width in Tab 3) */
      .ig-prompt-bar{
        padding:12px 34px;border-bottom:1px solid var(--ig-bd);
        background:var(--ig-sub);border-radius:14px 14px 0 0;
        display:flex;align-items:flex-start;justify-content:space-between;gap:14px;
      }
      .ig-cmp-full .ig-prompt-bar{border-radius:0;padding:12px 26px;}
      .ig-prompt-main{flex:1;min-width:0;font-size:13.8px;line-height:1.58;color:var(--ig-ink);}
      .ig-prompt-main strong{font-weight:700;}
      .ig-prompt-lbl{font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.05em;color:var(--ig-acc);margin-right:8px;}
      .ig-prompt-acts{display:flex;align-items:center;gap:8px;flex-shrink:0;}
      .ig-mini-btn{padding:4px 10px;border-radius:7px;border:1px solid var(--ig-bd);background:var(--ig-bg);color:var(--ig-ink2);font-size:12px;font-weight:650;white-space:nowrap;}
      .ig-mini-btn:hover{border-color:var(--ig-bd2);color:var(--ig-ink);}
      .ig-mini-btn.on{background:var(--ig-acc-bg);color:var(--ig-acc);border-color:color-mix(in srgb,var(--ig-acc) 45%,transparent);}
      .ig-chart-drawer{padding:14px 34px;border-bottom:1px solid var(--ig-bd);background:var(--ig-bg);text-align:center;}
      .ig-chart-drawer img{max-width:100%;max-height:420px;height:auto;border-radius:10px;border:1px solid var(--ig-bd);display:block;margin:0 auto;}

      /* Filter Pills + Contextual Action Row */
      .ig-filters-bar{
        padding:12px 34px;border-bottom:1px solid var(--ig-bd);
        display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;
      }
      .ig-filters{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}
      .ig-filter{
        display:inline-flex;align-items:center;gap:5px;padding:4.5px 12px;border-radius:99px;
        border:1px solid var(--ig-bd);background:var(--ig-bg);color:var(--ig-ink2);
        font-size:12.3px;font-weight:600;
      }
      .ig-filter:hover{border-color:var(--ig-bd2);color:var(--ig-ink);}
      .ig-filter.on{background:var(--ig-ink);color:var(--ig-bg);border-color:var(--ig-ink);font-weight:700;}
      .ig-filter.done{border-color:color-mix(in srgb,var(--ig-acc) 45%,transparent);color:var(--ig-acc);background:var(--ig-acc-bg);}
      .ig-filter.on.done{background:var(--ig-acc);color:var(--ig-acc-ink);border-color:var(--ig-acc);}
      .ig-filter.is-zero{opacity:.62;}
      .ig-filter-dot{width:6px;height:6px;border-radius:99px;display:inline-block;}
      .ig-step-link{flex-shrink:0;border:none;background:none;color:var(--ig-acc);font-size:12.8px;font-weight:700;display:inline-flex;align-items:center;gap:4px;padding:4px 4px;white-space:nowrap;}
      .ig-filter-empty{margin:12px 34px 0;padding:10px 14px;border-radius:10px;background:var(--ig-acc-bg);color:var(--ig-acc);font-size:13px;font-weight:500;}

      /* Quiet Score + Bottleneck Line (Exact match to approved screenshot!) */
      .ig-meta-strip{
        padding:11px 34px;border-bottom:1px solid var(--ig-bd);
        display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;
      }
      .ig-blocker{flex:1;min-width:220px;font-size:13.2px;line-height:1.5;color:var(--ig-ink2);}
      .ig-blocker strong{color:var(--ig-tr);font-weight:750;}
      .ig-caps{margin-top:6px;padding:7px 11px;border-radius:8px;border:1px solid color-mix(in srgb,var(--ig-gra) 28%,transparent);background:var(--ig-gra-bg);font-size:12.5px;line-height:1.48;color:var(--ig-gra);}
      .ig-score-inline{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;flex-shrink:0;}
      .ig-band-val{font-size:20px;font-weight:850;letter-spacing:-.02em;line-height:1;color:var(--ig-acc);}
      .ig-band-val.is-mid{color:var(--ig-tr);}
      .ig-band-val.is-low{color:var(--ig-gra);}
      .ig-band-delta{font-size:12.5px;font-weight:750;color:var(--ig-acc);}
      .ig-crit-chips{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;}
      .ig-crit-chip{border:none;background:transparent;padding:2px 4px;border-radius:5px;color:var(--ig-ink3);font-size:12.4px;font-weight:600;}
      .ig-crit-chip:hover{background:var(--ig-sub);color:var(--ig-ink);}
      .ig-crit-chip strong{color:var(--ig-ink);font-weight:800;}
      .ig-crit-chip.is-weak strong{color:var(--ig-gra);}

      /* 3. Essay Paper (Justified Georgia Serif, scales with --ig-essay-fs) */
      .ig-paper-wrap{position:relative;overflow:visible;}
      .ig-paper{
        padding:26px 40px 44px;
        font-family:Georgia,"Times New Roman",Cambria,serif;
        font-size:var(--ig-essay-fs,17px);line-height:1.96;color:var(--ig-ink);
        word-break:break-word;
      }
      .ig-paper.is-justified{text-align:justify;text-justify:inter-word;hyphens:auto;-webkit-hyphens:auto;}
      .ig-paper.is-raw{white-space:pre-wrap;}
      .ig-paper p{margin:0 0 18px;}
      .ig-paper p:last-child{margin-bottom:0;}
      @media(max-width:640px){
        .ig-prompt-bar,.ig-filters-bar,.ig-meta-strip,.ig-chart-drawer{padding-inline:16px;}
        .ig-paper{padding:18px 18px 36px;}
      }

      /* Highlights (Step 1 Errors + Step 2 5-Pillar Upgrades!) */
      .ig-hl{cursor:pointer;padding:1.5px 4px;border-radius:4px;box-decoration-break:clone;-webkit-box-decoration-break:clone;transition:background-color 140ms var(--ig-ease),box-shadow 140ms var(--ig-ease);}
      .ig-hl-GRA{background:var(--ig-gra-bg);border-bottom:1.6px solid color-mix(in srgb,var(--ig-gra) 72%,transparent);}
      .ig-hl-TR,.ig-hl-TA,.ig-hl-PR,.ig-pron-err{background:var(--ig-tr-bg);border-bottom:1.7px dashed color-mix(in srgb,var(--ig-tr) 82%,transparent);}
      .ig-hl-LR{background:var(--ig-lr-bg);border-bottom:1.6px solid color-mix(in srgb,var(--ig-lr) 72%,transparent);}
      .ig-hl-CC,.ig-hl-FC{background:var(--ig-cc-bg);border-bottom:1.6px dashed color-mix(in srgb,var(--ig-cc) 78%,transparent);}
      .ig-hl-GOOD{background:var(--ig-acc-bg);border-bottom:1.4px solid color-mix(in srgb,var(--ig-acc) 50%,transparent);cursor:default;}

      .ig-hl-P-IDEA{background:var(--ig-tr-bg);border-bottom:1.8px solid color-mix(in srgb,var(--ig-tr) 75%,transparent);}
      .ig-hl-P-DEV{background:var(--ig-dev-bg);border-bottom:1.8px solid color-mix(in srgb,var(--ig-dev) 75%,transparent);}
      .ig-hl-P-CC{background:var(--ig-cc-bg);border-bottom:1.8px dashed color-mix(in srgb,var(--ig-cc) 80%,transparent);}
      .ig-hl-P-LR{background:var(--ig-lr-bg);border-bottom:1.8px solid color-mix(in srgb,var(--ig-lr) 75%,transparent);}
      .ig-hl-P-GRA{background:var(--ig-gra-bg);border-bottom:1.8px solid color-mix(in srgb,var(--ig-gra) 75%,transparent);}

      .ig-hl.fixed{background:var(--ig-acc-bg);border-bottom:1.6px solid var(--ig-acc);}
      .ig-hl.open{box-shadow:0 0 0 2.5px color-mix(in srgb,var(--ig-acc) 60%,transparent);}
      .ig-hl-num{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:10.5px;font-weight:800;vertical-align:super;margin-left:2px;font-variant-numeric:tabular-nums;}
      .ig-u-chip{display:inline-block;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:10.5px;font-weight:800;padding:1px 6.5px;border-radius:99px;vertical-align:1px;margin-right:5px;}
      .ig-diff-old{text-decoration:line-through;color:var(--ig-ink3);opacity:.70;margin-right:4px;}
      .ig-diff-new{color:var(--ig-acc);font-weight:600;}
      .ig-pause{color:var(--ig-tr);font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-weight:700;font-size:13.5px;letter-spacing:.08em;padding:0 2px;cursor:help;}
      .ig-pause.is-long{color:var(--ig-gra);}
      .ig-filler{color:var(--ig-ink3);font-style:italic;cursor:help;}
      .ig-stutter{color:var(--ig-lr);text-decoration:underline dotted;text-underline-offset:3px;cursor:help;}
      .ig-pron-low{border-bottom:1.2px dotted color-mix(in srgb,var(--ig-tr) 48%,transparent);cursor:help;}

      /* Unmatched edge-case items */
      .ig-unmatched{padding:0 34px 20px;display:flex;flex-direction:column;gap:7px;}
      .ig-unm-btn{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 13px;border:1px solid var(--ig-bd);border-radius:9px;background:var(--ig-sub);color:var(--ig-ink);font-size:13.4px;text-align:left;}
      .ig-unm-btn.done{background:var(--ig-acc-bg);border-color:color-mix(in srgb,var(--ig-acc) 45%,transparent);}
      .ig-up-empty{margin:18px 34px;padding:22px 16px;text-align:center;font-size:13.8px;color:var(--ig-ink3);border:1px dashed var(--ig-bd2);border-radius:12px;}

      /* 4. Inline Popover (Step 1 Errors + Step 2 5-Pillar Upgrades!) */
      .ig-pop{
        position:absolute;z-index:60;width:min(430px,calc(100% - 28px));
        background:var(--ig-bg);border:1px solid var(--ig-bd2);border-radius:13px;
        box-shadow:0 8px 22px rgba(30,29,26,.11),0 22px 44px -14px rgba(30,29,26,.24);
        padding:16px 18px;display:flex;flex-direction:column;gap:10px;
        transform-origin:top center;animation:igPopIn 140ms var(--ig-ease) both;
      }
      .ig-pop.is-s2{width:min(560px,calc(100% - 28px));}
      .ig-pop[data-placement="top"]{transform-origin:bottom center;animation-name:igPopInUp;}
      @keyframes igPopIn{from{opacity:0;transform:translateY(-4px) scale(.97);}to{opacity:1;transform:none;}}
      @keyframes igPopInUp{from{opacity:0;transform:translateY(4px) scale(.97);}to{opacity:1;transform:none;}}
      @media(max-width:640px){.ig-pop,.ig-pop.is-s2{position:fixed;left:10px!important;right:10px!important;top:auto!important;bottom:10px!important;width:auto!important;max-height:76vh;overflow-y:auto;}}
      .ig-pop-head{display:flex;align-items:center;justify-content:space-between;gap:8px;}
      .ig-pop-left{display:flex;align-items:center;gap:8px;min-width:0;}
      .ig-pop-sub{font-size:14px;font-weight:750;color:var(--ig-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
      .ig-pop-nav{display:flex;align-items:center;gap:3px;flex-shrink:0;}
      .ig-ico-btn{width:26px;height:26px;border-radius:6px;border:1px solid var(--ig-bd);background:transparent;color:var(--ig-ink2);display:inline-flex;align-items:center;justify-content:center;font-size:13px;}
      .ig-ico-btn:hover{background:var(--ig-sub);color:var(--ig-ink);}
      .ig-kbd{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px;color:var(--ig-ink3);}

      .ig-diag{margin:0;display:flex;flex-direction:column;gap:5px;font-size:14.2px;line-height:1.58;color:var(--ig-ink);}
      .ig-diag-arrow .arw{color:var(--ig-tr);margin-right:4px;font-weight:700;}
      .ig-diag code,.ig-cue code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12.8px;background:var(--ig-sub);border:1px solid var(--ig-bd);padding:1px 5px;border-radius:4px;color:var(--ig-ink);}

      .ig-term-wrap{position:relative;display:inline;}
      .ig-term-btn{display:inline;padding:0 1px;margin:0;border:none;border-bottom:1.3px dotted color-mix(in srgb,var(--ig-cc) 75%,transparent);background:transparent;font:inherit;font-weight:700;color:var(--ig-cc);cursor:pointer;}
      .ig-term-btn:hover,.ig-term-wrap.on .ig-term-btn{background:var(--ig-cc-bg);border-bottom-style:solid;}
      .ig-term-tip{display:none;position:absolute;left:50%;bottom:calc(100% + 7px);transform:translateX(-50%);z-index:90;width:max-content;max-width:250px;padding:7px 10px;background:var(--ig-ink);color:var(--ig-bg);font-size:12.5px;font-weight:400;line-height:1.45;border-radius:6px;box-shadow:0 6px 18px rgba(0,0,0,.22);pointer-events:none;text-align:left;white-space:normal;}
      .ig-term-wrap:hover .ig-term-tip,.ig-term-wrap.on .ig-term-tip{display:block;}

      .ig-sec-lbl{display:block;font-size:13.5px;font-weight:800;line-height:1.25;color:var(--ig-ink);}
      .ig-sec-lbl.is-rule{color:var(--ig-tr);}
      .ig-sec-lbl.is-model{color:var(--ig-acc);}
      .ig-sec-lbl.is-tip{color:var(--ig-cc);font-size:13px;}
      .ig-cues{display:flex;flex-direction:column;gap:10px;}
      .ig-cue{padding-top:10px;border-top:1px solid var(--ig-bd);font-size:13.8px;line-height:1.58;color:var(--ig-ink2);display:flex;flex-direction:column;gap:6px;}
      .ig-rule-lines{display:flex;flex-direction:column;gap:4px;color:var(--ig-ink2);}
      .ig-formula{display:block;width:fit-content;max-width:100%;margin:3px auto 0;text-align:center;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:13px;font-weight:600;color:var(--ig-ink);background:var(--ig-sub);border:1px solid var(--ig-bd2);border-radius:6px;padding:6px 12px;}
      .ig-model-box{padding:10px 13px;border-radius:8px;background:var(--ig-acc-bg);font-family:Georgia,"Times New Roman",serif;font-size:14.6px;line-height:1.68;color:var(--ig-ink);}
      .ig-model-text{color:var(--ig-ink);font-weight:500;line-height:1.58;font-size:14px;}
      .ig-model-note{font-size:12.2px;color:var(--ig-ink3);}
      .ig-flow-sum{display:flex;align-items:center;flex-wrap:wrap;gap:5px;font-size:14.2px;line-height:1.5;}
      .ig-flow-sum-a{font-weight:700;color:var(--ig-ink);}
      .ig-flow-sum-c{font-weight:700;color:var(--ig-gra);}
      .ig-flow-arw{color:var(--ig-tr);font-weight:800;margin:0 3px;}
      .ig-flow-box{display:block;width:fit-content;max-width:100%;background:var(--ig-sub);border:1px solid var(--ig-bd);border-radius:8px;padding:8px 12px;color:var(--ig-ink);font-size:13.4px;line-height:1.6;}
      .ig-vtip{display:flex;flex-direction:column;gap:6px;margin-top:2px;}
      .ig-vtip-list{display:flex;flex-wrap:wrap;gap:6px;}
      .ig-vtip-chip{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12.5px;font-weight:600;color:var(--ig-cc);background:var(--ig-cc-bg);padding:2px 7px;border-radius:4px;}
      .ig-pairs{display:flex;flex-wrap:wrap;gap:8px 14px;font-size:13px;}
      .ig-pair-old{color:var(--ig-ink3);}
      .ig-pair-new{color:var(--ig-acc);font-weight:700;}

      .ig-ta{width:100%;padding:10px 12px;border-radius:9px;border:1.5px solid var(--ig-bd2);background:var(--ig-sub);color:var(--ig-ink);font-family:Georgia,"Times New Roman",serif;font-size:14.8px;line-height:1.62;resize:vertical;outline:none;transition:border-color 140ms var(--ig-ease),background-color 140ms var(--ig-ease);}
      .ig-ta:focus{border-color:var(--ig-acc)!important;background:var(--ig-bg);outline:none!important;box-shadow:none!important;}
      .ig-pop-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;}
      .ig-hint-btn{border:none;background:none;padding:3px 0;font-size:12.8px;font-weight:650;color:var(--ig-ink2);text-decoration:underline;text-underline-offset:3px;text-decoration-color:var(--ig-bd2);}
      .ig-hint-btn:hover{color:var(--ig-ink);text-decoration-color:var(--ig-ink);}
      .ig-pop-err{font-size:12.2px;color:var(--ig-gra);font-weight:600;}
      .ig-cta{padding:7px 14px;border-radius:8px;border:none;background:var(--ig-acc);color:var(--ig-acc-ink);font-size:12.8px;font-weight:650;display:inline-flex;align-items:center;gap:5px;}

      /* 5. Step 3 Compare: Full-Width Prompt on Top + 2 Clean 50/50 Columns Below */
      .ig-cmp-full{background:var(--ig-bg);border-bottom:1px solid var(--ig-bd);}
      .ig-cmp-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));}
      @media(max-width:780px){.ig-cmp-grid{grid-template-columns:1fr;}}
      .ig-cmp-col{display:flex;flex-direction:column;min-width:0;}
      .ig-cmp-col + .ig-cmp-col{border-left:1px solid var(--ig-bd);}
      @media(max-width:780px){.ig-cmp-col + .ig-cmp-col{border-left:none;border-top:1px solid var(--ig-bd);}}
      .ig-cmp-head{
        padding:11px 26px;border-bottom:1px solid var(--ig-bd);background:var(--ig-bg);
        display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;
      }
      .ig-cmp-col.is-new .ig-cmp-head{background:color-mix(in srgb,var(--ig-acc-bg) 36%,var(--ig-bg));}
      .ig-seg-switch{display:inline-flex;gap:2px;padding:2.5px;border-radius:8px;background:var(--ig-sub);border:1px solid var(--ig-bd);}
      .ig-seg-btn{padding:4px 11px;border:none;border-radius:6px;background:transparent;color:var(--ig-ink2);font-size:12.2px;font-weight:700;}
      .ig-seg-btn.on{background:var(--ig-bg);color:var(--ig-ink);box-shadow:0 1px 2px rgba(0,0,0,.08);}
      .ig-band-line{display:inline-flex;align-items:baseline;gap:8px;font-size:12.3px;color:var(--ig-ink3);flex-wrap:wrap;}
      .ig-band-line b{color:var(--ig-ink);font-weight:750;}
      .ig-band-num{font-size:15px;font-weight:850;color:var(--ig-tr);}
      .ig-band-num.high{color:var(--ig-acc);}
      .ig-cmp-body{
        padding:24px 32px 40px;font-family:Georgia,"Times New Roman",Cambria,serif;
        font-size:calc(var(--ig-essay-fs,17px) - 1px);line-height:1.92;color:var(--ig-ink);
        word-break:break-word;
      }
      .ig-cmp-body.is-justified{text-align:justify;text-justify:inter-word;hyphens:auto;-webkit-hyphens:auto;}
      .ig-cmp-body p{margin:0 0 18px;}
      .ig-cmp-body p:last-child{margin-bottom:0;}
      .ig-v1-del{background:var(--ig-gra-bg);color:var(--ig-gra);text-decoration:line-through;padding:1px 3.5px;border-radius:3px;}
      .ig-v2-add{background:var(--ig-acc-bg);color:var(--ig-acc);font-weight:600;padding:1px 4px;border-radius:4px;}
      .ig-cmp-empty{margin:14px 26px;padding:11px 14px;border-radius:10px;border:1px dashed var(--ig-bd2);background:var(--ig-sub);font-size:13.2px;color:var(--ig-ink2);}

      /* V2 Regrade Banner + Paper Footer */
      .ig-v2-banner{margin:14px 34px;padding:11px 14px;border-radius:10px;border:1px solid color-mix(in srgb,var(--ig-acc) 32%,transparent);background:var(--ig-acc-bg);font-size:13.4px;color:var(--ig-ink);display:flex;flex-direction:column;gap:7px;}
      .ig-paper-foot{padding:12px 34px;border-top:1px solid var(--ig-bd);display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:12.6px;color:var(--ig-ink3);}
      .ig-dots{display:flex;align-items:center;gap:14px;flex-wrap:wrap;}
      .ig-dot{display:inline-flex;align-items:center;gap:5px;}
      .ig-dot i{width:7px;height:7px;border-radius:99px;display:inline-block;}

      /* 6. Tab 4 Rubric Matrix */
      .ig-report [role="tabpanel"][hidden]{display:none!important;}
      .ig-rubric-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));}
      @media(max-width:720px){.ig-rubric-grid{grid-template-columns:1fr;}}
      .ig-cell{padding:20px 28px;display:flex;flex-direction:column;gap:12px;border-bottom:1px solid var(--ig-bd);}
      .ig-cell:nth-child(odd){border-right:1px solid var(--ig-bd);}
      .ig-cell:nth-last-child(-n+2){border-bottom:none;}
      @media(max-width:720px){.ig-cell:nth-child(odd){border-right:none;}.ig-cell:nth-last-child(2){border-bottom:1px solid var(--ig-bd);}}
      .ig-cell-top{display:flex;align-items:center;justify-content:space-between;gap:10px;}
      .ig-tag{font-size:11.5px;font-weight:800;padding:2px 8px;border-radius:5px;letter-spacing:.02em;flex-shrink:0;}
      .ig-tag-TR,.ig-tag-TA,.ig-tag-PR,.ig-tag-IDEA{background:var(--ig-tr-bg);color:var(--ig-tr);}
      .ig-tag-DEV{background:var(--ig-dev-bg);color:var(--ig-dev);}
      .ig-tag-CC,.ig-tag-FC{background:var(--ig-cc-bg);color:var(--ig-cc);}
      .ig-tag-LR{background:var(--ig-lr-bg);color:var(--ig-lr);}
      .ig-tag-GRA{background:var(--ig-gra-bg);color:var(--ig-gra);}
      .ig-tag-GOOD{background:var(--ig-acc-bg);color:var(--ig-acc);}
      .ig-cell-name{font-size:15px;font-weight:700;color:var(--ig-ink);}
      .ig-cell-score{font-size:19px;font-weight:800;color:var(--ig-ink);}
      .ig-segs{display:grid;grid-template-columns:repeat(9,minmax(0,1fr));gap:3px;}
      .ig-seg{height:4px;border-radius:99px;background:var(--ig-muted);}
      .ig-subs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 18px;}
      .ig-sub-top{display:flex;justify-content:space-between;font-size:13px;color:var(--ig-ink2);margin-bottom:4px;}
      .ig-sub-top strong{color:var(--ig-ink);font-weight:700;}
      .ig-sub-top strong.weak{color:var(--ig-gra);}
      .ig-sub-track{height:3.5px;border-radius:99px;background:var(--ig-muted);overflow:hidden;}
      .ig-sub-fill{height:100%;border-radius:99px;}
      .ig-cell-foot{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding-top:10px;border-top:1px solid var(--ig-bd);font-size:13px;line-height:1.5;color:var(--ig-ink2);}
      .ig-cell-foot strong{color:var(--ig-ink);}
      .ig-jump{flex-shrink:0;border:1px solid var(--ig-bd2);background:transparent;color:var(--ig-ink);font-size:12.2px;font-weight:600;padding:5px 10px;border-radius:7px;}

      .ig-loading{display:flex;align-items:center;gap:10px;padding:14px 16px;border-radius:14px;background:var(--surface-panel,#f6f3ec);border:1px dashed var(--accent,#365d3d);font-size:14px;font-weight:600;color:var(--accent,#365d3d);}
      .ig-spin{width:16px;height:16px;border-radius:50%;border:2.4px solid color-mix(in srgb,var(--accent,#365d3d) 25%,transparent);border-top-color:var(--accent,#365d3d);animation:igSpin .8s linear infinite;flex-shrink:0;}
      @keyframes igSpin{to{transform:rotate(360deg);}}
      @media(prefers-reduced-motion:reduce){.ig-pop,.ig-pop[data-placement="top"]{animation:none;}.ig-btn:active{transform:none;}}
    `;
    document.head.appendChild(style);
  }

  function catColor(cat) {
    const k = String(cat || 'GRA').toUpperCase();
    if (k === 'GRA') return 'var(--ig-gra)';
    if (k === 'LR') return 'var(--ig-lr)';
    if (k === 'CC' || k === 'FC') return 'var(--ig-cc)';
    if (k === 'DEV') return 'var(--ig-dev)';
    if (k === 'GOOD') return 'var(--ig-acc)';
    return 'var(--ig-tr)';
  }

  function pillarMeta(pillar, isTask1) {
    const p = String(pillar || 'LR').toUpperCase();
    const map = {
      IDEA: { key: 'IDEA', short: isTask1 ? 'Overview' : 'Ý tưởng',      label: isTask1 ? 'Overview & Ý chính (TA)' : 'Ý tưởng (Idea · TR)',         color: 'var(--ig-tr)',  bg: 'var(--ig-tr-bg)' },
      DEV:  { key: 'DEV',  short: isTask1 ? 'Số liệu'  : 'Triển khai ý', label: isTask1 ? 'So sánh số liệu (TA)'    : 'Triển khai ý (Develop · TR)', color: 'var(--ig-dev)', bg: 'var(--ig-dev-bg)' },
      CC:   { key: 'CC',   short: 'Mạch lạc',                            label: 'Mạch lạc (Coherence · CC)',                                            color: 'var(--ig-cc)',  bg: 'var(--ig-cc-bg)' },
      LR:   { key: 'LR',   short: 'Từ vựng',                             label: 'Từ vựng (Lexical · LR)',                                               color: 'var(--ig-lr)',  bg: 'var(--ig-lr-bg)' },
      GRA:  { key: 'GRA',  short: 'Ngữ pháp',                            label: 'Ngữ pháp (Grammar · GRA)',                                             color: 'var(--ig-gra)', bg: 'var(--ig-gra-bg)' },
    };
    return map[p] || map.LR;
  }

  function inferPillar(u) {
    const raw = String(u?.pillar || '').toUpperCase().trim();
    if (['IDEA', 'DEV', 'CC', 'LR', 'GRA'].includes(raw)) return raw;
    const cat = String(u?.category || 'LR').toUpperCase();
    if (cat === 'GRA') return 'GRA';
    if (cat === 'CC' || cat === 'FC') return 'CC';
    if (cat === 'TR' || cat === 'TA') {
      const t = `${u?.titleVi || ''} ${u?.noteVi || ''}`.toLowerCase();
      return /triển khai|develop|domino|so sánh|dẫn chứng|ví dụ/.test(t) ? 'DEV' : 'IDEA';
    }
    return 'LR';
  }

  function bandTone(b) {
    if (b == null) return '';
    if (b >= 7.0) return '';
    if (b >= 5.5) return 'is-mid';
    return 'is-low';
  }

  function renderSegs(band, color) {
    const f = band == null ? 0 : Math.max(0, Math.min(9, Math.round(Number(band))));
    let out = '<div class="ig-segs" aria-hidden="true">';
    for (let i = 1; i <= 9; i++) {
      out += `<span class="ig-seg" style="${i <= f ? `background:${color};` : ''}"></span>`;
    }
    return `${out}</div>`;
  }

  function buildSubScores(report, key, crit) {
    if (Array.isArray(crit?.subScores) && crit.subScores.length >= 2) return crit.subScores;
    const base = crit?.band != null ? Number(crit.band) : 6.0;
    const cl = (v) => Math.max(3.0, Math.min(9.0, Math.round(v * 2) / 2));
    const tel = report?.telemetry || {};
    const ck = report?.checklist || {};
    const isTask1 = report?.mode === 'task1';

    if (report?.skill === 'speaking') {
      if (key === 'fc') {
        const pen = (tel.functionWordPauses || 0) >= 3 || (tel.midClausePauses || 0) >= 3 ? -0.5 : 0;
        return [
          { label: `Tốc độ (${tel.wpm || 0} WPM)`, score: cl(base) },
          { label: 'Độ liền mạch', score: cl(base + pen) },
          { label: 'Kiểm soát um/uh', score: cl(base - ((tel.filledPausePct || 0) >= 4 ? 0.5 : 0)) },
          { label: 'Mở rộng ý', score: cl(base) },
        ];
      }
      if (key === 'lr') {
        return [
          { label: 'Tự nhiên văn nói', score: cl(base) },
          { label: 'Collocation', score: cl(base - (ck.usesIdiomaticOrLessCommonLexis === false ? 0.5 : 0)) },
          { label: 'Paraphrase', score: cl(base) },
          { label: 'Chính xác từ', score: cl(base) },
        ];
      }
      if (key === 'gra') {
        return [
          { label: 'Kiểm soát thì', score: cl(base - (ck.narrativeTenseConsistent === false ? 0.5 : 0)) },
          { label: 'Đa dạng cấu trúc', score: cl(base) },
          { label: 'Câu phức nói', score: cl(base) },
          { label: 'Độ chính xác', score: cl(base) },
        ];
      }
      const fcs = report?.deepPronunciation?.finalConsonantScore;
      return [
        { label: fcs != null ? `Âm cuối (${fcs}/100)` : 'Âm cuối', score: cl(fcs != null && fcs <= 55 ? Math.min(base, 5.0) : base) },
        { label: 'Độ rõ âm', score: cl(base) },
        { label: 'Trọng âm', score: cl(base) },
        { label: tel.pitchVarianceSemitones ? `Ngữ điệu (${tel.pitchVarianceSemitones} st)` : 'Ngữ điệu', score: cl(base) },
      ];
    }

    if (key === 'tr') {
      return isTask1
        ? [
            { label: 'Overview', score: cl(ck.hasTask1Overview === false ? Math.min(base, 5.0) : base + 0.5) },
            { label: 'Đúng số liệu', score: cl(ck.task1DataAccurate === false ? Math.min(base, 5.5) : base) },
            { label: 'So sánh', score: cl(base) },
            { label: 'Đủ ý chính', score: cl(base) },
          ]
        : [
            { label: 'Bám đề & Lập trường', score: cl(ck.clearPositionThroughout === false ? base - 0.5 : base) },
            { label: 'Mạch A → B → C', score: cl(ck.logicGapsFound ? base - 0.5 : base) },
            { label: 'Dẫn chứng', score: cl(base) },
            { label: 'Kết luận', score: cl(base) },
          ];
    }
    if (key === 'cc') {
      return [
        { label: 'Bố cục đoạn', score: cl(ck.eachParagraphClearTopic === false ? base - 0.5 : base) },
        { label: 'Tiến triển ý', score: cl(ck.logicGapsFound ? base - 0.5 : base) },
        { label: 'Từ nối', score: cl(ck.mechanicalLinkersHeavy ? base - 0.5 : base) },
        { label: 'Quy chiếu', score: cl(base) },
      ];
    }
    if (key === 'lr') {
      return [
        { label: 'Độ rộng từ', score: cl(base) },
        { label: 'Collocation', score: cl(base) },
        { label: 'Văn phong', score: cl(ck.informalToneDetected ? base - 0.5 : base) },
        { label: 'Chính tả', score: cl(base) },
      ];
    }
    const efr = Number(ck.computedErrorFreeRatio ?? ck.errorFreeSentenceRatio);
    const pct = Number.isFinite(efr) ? Math.round(efr * 100) : null;
    return [
      { label: 'Đa dạng cấu trúc', score: cl(base) },
      { label: 'Câu phức', score: cl(base) },
      { label: pct != null ? `Câu sạch lỗi (${pct}%)` : 'Câu sạch lỗi', score: cl(pct != null && pct < 55 ? base - 0.5 : base) },
      { label: 'Dấu câu', score: cl(base) },
    ];
  }

  function getDisplayText(report) {
    return String(report?.telemetry?.originalText || report?.telemetry?.rawText || '').replace(/\r\n?/g, '\n').trim();
  }

  function findSpanInText(text, needleRaw, usedList) {
    const needle = String(needleRaw || '').trim();
    if (needle.length < 2 || !text) return { start: -1, end: -1, matchedOriginal: needle };
    const overlaps = (s, e) => usedList.some((r) => !(e <= r.s || s >= r.e));
    const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const lowText = text.toLowerCase();
    const idx = lowText.indexOf(needle.toLowerCase());
    if (idx >= 0 && !overlaps(idx, idx + needle.length)) {
      usedList.push({ s: idx, e: idx + needle.length });
      return { start: idx, end: idx + needle.length, matchedOriginal: text.slice(idx, idx + needle.length) };
    }
    if (/\s/.test(needle)) {
      try {
        const flexRe = new RegExp(escRe(needle).replace(/\s+/g, '\\s+'), 'gi');
        let fm;
        while ((fm = flexRe.exec(text)) !== null) {
          const s = fm.index;
          const e = s + fm[0].length;
          if (!overlaps(s, e)) {
            usedList.push({ s, e });
            return { start: s, end: e, matchedOriginal: text.slice(s, e) };
          }
        }
      } catch (_) {}
    }
    return { start: -1, end: -1, matchedOriginal: needle };
  }

  function buildItems(report) {
    const rawText = getDisplayText(report);
    const items = [];
    const usedS1 = [];
    const usedS2 = [];

    const pushMatched = (spec, span) => {
      items.push({
        ...spec,
        id: items.length + 1,
        start: span.start,
        end: span.end,
        matchedOriginal: span.matchedOriginal,
      });
    };

    // STAGE 1: Errors in exact reading order (1 -> 2 -> 3...)
    const stage1Pending = [];
    const queueStage1 = (spec) => {
      const span = findSpanInText(rawText, spec.original, usedS1);
      if (!String(spec.original || '').trim()) return;
      stage1Pending.push({ spec, span, order: stage1Pending.length });
    };

    if (report?.skill === 'speaking') {
      (report?.deepPronunciation?.mispronouncedWords || []).forEach((w) => {
        const ipa = w.targetIpa || ((w.weakPhonemes || []).map((p) => `/${p.phoneme}/`).join(' '));
        const heard = w.heardAs ? `Audio nghe thành \`${w.heardAs}\` thay vì \`${w.word}\`.` : (w.issueVi || `Cần phát âm rõ từ \`${w.word}\`.`);
        queueStage1({
          stage: 1,
          category: 'PR',
          kind: 'lang',
          titleVi: w.errorType === 'FinalConsonantDrop' ? `Final sound ${ipa || ''}`.trim() : 'Phát âm',
          original: w.word,
          questionLines: [heard, `Cần bật rõ **Final sound** nào ở cuối từ \`${w.word}\`?`],
          ruleLines: [w.issueVi || 'Giữ rõ âm cuối để người nghe không hiểu nhầm thì hoặc số ít/nhiều.'],
          formula: ipa ? `${w.word} (${ipa})` : '',
          model: ipa ? `${w.word} (${ipa})` : w.word,
          issueVi: `${w.issueVi || heard}${ipa ? ` · ${ipa}` : ''}`,
          isPron: true,
        });
      });
    }

    (report?.errors || []).forEach((e) => {
      const cat = String(e?.category || 'GRA').toUpperCase();
      const summarySteps = Array.isArray(e?.summarySteps) ? e.summarySteps.filter(Boolean) : [];
      const hintSteps = Array.isArray(e?.hintSteps) ? e.hintSteps.filter(Boolean) : [];
      const isFlow = e?.kind === 'flow' || ((cat === 'TR' || cat === 'CC') && (summarySteps.length >= 2 || hintSteps.length >= 2));
      const qLines = Array.isArray(e?.questionLines) && e.questionLines.length
        ? e.questionLines
        : [e.issueVi || 'Kiểm tra lại cụm/câu này cho đúng chuẩn IELTS.'];
      const rLines = Array.isArray(e?.ruleLines) && e.ruleLines.length
        ? e.ruleLines
        : (e.hintVi ? [e.hintVi] : (e.issueVi ? [e.issueVi] : []));

      queueStage1({
        stage: 1,
        category: cat,
        kind: isFlow ? 'flow' : 'lang',
        titleVi: e.titleVi || (isFlow ? 'Logic jump' : (cat === 'GRA' ? 'Ngữ pháp' : (cat === 'LR' ? 'Từ vựng' : cat))),
        original: e.original,
        summarySteps: summarySteps.length ? summarySteps : (isFlow ? [e.original] : []),
        questionLines: qLines,
        ruleLines: rLines,
        formula: String(e?.formula || '').trim(),
        hintSteps: hintSteps.length ? hintSteps : (e.hintVi ? [e.hintVi] : []),
        vocabTip: Array.isArray(e?.vocabTip) ? e.vocabTip.filter(Boolean) : [],
        model: e.fix || '',
        issueVi: e.issueVi || qLines[0] || '',
      });
    });

    stage1Pending
      .sort((a, b) => {
        const as = a.span.start >= 0 ? a.span.start : 1e9;
        const bs = b.span.start >= 0 ? b.span.start : 1e9;
        return as !== bs ? as - bs : a.order - b.order;
      })
      .forEach((entry) => pushMatched(entry.spec, entry.span));

    // STAGE 2: 5-Pillar Upgrades (independent span matching + reading order)
    const stage2Pending = [];
    (report?.upgrades || []).forEach((u) => {
      if (!String(u?.original || '').trim()) return;
      const pillar = inferPillar(u);
      const cat = String(u?.category || (pillar === 'IDEA' || pillar === 'DEV' ? 'TR' : pillar)).toUpperCase();
      const qLines = Array.isArray(u?.questionLines) && u.questionLines.length
        ? u.questionLines
        : [`\`${u.original}\` có thể nâng lên mức học thuật Band 7.5+.`, 'Em nâng cấp đoạn/cụm này thế nào?'];
      const rLines = Array.isArray(u?.ruleLines) && u.ruleLines.length
        ? u.ruleLines
        : [u.noteVi || u.hintVi || 'Áp dụng hướng dẫn nâng cấp để tăng độ sắc và tự nhiên.'];
      const span = findSpanInText(rawText, u.original, usedS2);
      stage2Pending.push({
        spec: {
          stage: 2,
          pillar,
          category: cat,
          kind: 'upgrade',
          titleVi: u.titleVi || pillarMeta(pillar, report?.mode === 'task1').label,
          original: u.original,
          questionLines: qLines,
          ruleLines: rLines,
          steps: Array.isArray(u?.steps) ? u.steps.filter(Boolean) : [],
          pairs: Array.isArray(u?.pairs) ? u.pairs.filter((p) => Array.isArray(p) && p.length >= 2) : [],
          formula: String(u?.formula || '').trim(),
          model: u.upgraded || '',
          issueVi: u.noteVi || u.hintVi || rLines[0] || '',
        },
        span,
        order: stage2Pending.length,
      });
    });

    stage2Pending
      .sort((a, b) => {
        const as = a.span.start >= 0 ? a.span.start : 1e9;
        const bs = b.span.start >= 0 ? b.span.start : 1e9;
        return as !== bs ? as - bs : a.order - b.order;
      })
      .forEach((entry) => pushMatched(entry.spec, entry.span));

    // STRENGTHS
    (report?.strengths || []).forEach((st) => {
      const span = findSpanInText(rawText, st.original, usedS1);
      if (span.start < 0) return;
      pushMatched({
        stage: 0,
        category: 'GOOD',
        kind: 'lang',
        titleVi: st.titleVi || 'Điểm sáng',
        original: st.original,
        questionLines: [st.noteVi || 'Cách diễn đạt tốt, giữ nguyên khi hoàn thiện bài.'],
        ruleLines: [],
        formula: '',
        model: '',
        issueVi: st.noteVi || 'Điểm sáng trong bài.',
        isGood: true,
      }, span);
    });

    return items;
  }

  function buildFixedText(st) {
    const raw = getDisplayText(st.report);
    if (!raw) return '';
    const spans = st.items
      .filter((it) => !it.isGood && it.stage === 1 && st.repaired[it.id] && it.start >= 0 && String(st.fixes[it.id] || '').trim())
      .sort((a, b) => a.start - b.start);
    if (!spans.length) return raw;
    let out = '';
    let cur = 0;
    for (const sp of spans) {
      if (sp.start < cur) continue;
      out += raw.slice(cur, sp.start) + String(st.fixes[sp.id]).trim();
      cur = sp.end;
    }
    if (cur < raw.length) out += raw.slice(cur);
    return out;
  }

  function resolveStage2SpansOnFixed(st, fixedText) {
    const used = [];
    const s2 = st.items.filter((x) => !x.isGood && x.stage === 2);
    return s2.map((it) => {
      const sp = findSpanInText(fixedText, it.original, used);
      return { item: it, start: sp.start, end: sp.end };
    });
  }

  function buildUpgradedText(st) {
    const fixed = buildFixedText(st);
    if (!fixed) return '';
    const resolved = resolveStage2SpansOnFixed(st, fixed)
      .filter((r) => st.repaired[r.item.id] && r.start >= 0 && String(st.fixes[r.item.id] || '').trim())
      .sort((a, b) => a.start - b.start);
    if (!resolved.length) return fixed;
    let out = '';
    let cur = 0;
    for (const r of resolved) {
      if (r.start < cur) continue;
      out += fixed.slice(cur, r.start) + String(st.fixes[r.item.id]).trim();
      cur = r.end;
    }
    if (cur < fixed.length) out += fixed.slice(cur);
    return out;
  }

  function rebuildRepairedText(st) {
    return buildUpgradedText(st);
  }

  function computeWordDiffHtml(leftText, rightText) {
    const tok = (s) => String(s || '').match(/\n+|\s+|[^\s\n]+/g) || [];
    const A = tok(leftText);
    const B = tok(rightText);
    const m = A.length;
    const n = B.length;
    if (m * n > 260000) {
      return { lHtml: esc(leftText), rHtml: esc(rightText) };
    }
    const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    const ops = [];
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (A[i] === B[j]) { ops.push({ t: 'eq', v: A[i] }); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) ops.push({ t: 'del', v: A[i++] });
      else ops.push({ t: 'add', v: B[j++] });
    }
    while (i < m) ops.push({ t: 'del', v: A[i++] });
    while (j < n) ops.push({ t: 'add', v: B[j++] });
    const merged = [];
    for (const op of ops) {
      const prev = merged[merged.length - 1];
      if (prev && prev.t === op.t && !/\n/.test(op.v) && !/\n/.test(prev.v)) prev.v += op.v;
      else merged.push({ ...op });
    }
    let lHtml = '';
    let rHtml = '';
    for (const s of merged) {
      const sp = /^[\s\n]+$/.test(s.v);
      if (s.t === 'eq') { lHtml += esc(s.v); rHtml += esc(s.v); }
      else if (s.t === 'del') lHtml += sp ? esc(s.v) : `<span class="ig-v1-del">${esc(s.v)}</span>`;
      else rHtml += sp ? esc(s.v) : `<span class="ig-v2-add">${esc(s.v)}</span>`;
    }
    return { lHtml, rHtml };
  }

  function wrapParagraphs(htmlStr) {
    const parts = String(htmlStr || '').split(/\n{2,}/);
    if (parts.length <= 1) return `<p>${htmlStr.replace(/\n/g, '<br>')}</p>`;
    return parts.map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
  }

  function renderSpeakingTokens(st) {
    const tel = st.report?.telemetry || {};
    const stamps = Array.isArray(tel.wordStamps) ? tel.wordStamps : [];
    const HARD_FILLER_RE = /^(um+|uh+m*|er+m*|hmm+|ah+)$/i;
    const FUNC_SET = new Set(['the','a','an','to','of','in','on','at','for','with','is','am','are','was','were','have','has','had','will','would','can','could','because','that','which','my','our','their','and','but','or','so']);
    const pronByWord = new Map();
    st.items.filter((it) => it.isPron).forEach((it) => {
      const k = String(it.original || '').replace(/[^a-z']/gi, '').toLowerCase();
      if (k && !pronByWord.has(k)) pronByWord.set(k, it);
    });
    const lowSegs = Array.isArray(tel.lowConfSegments) ? tel.lowConfSegments : [];
    const inLowConf = (tSec) => lowSegs.some((seg) => tSec >= seg.start && tSec <= seg.end);
    const seenPron = new Set();

    const tokens = [];
    for (let i = 0; i < stamps.length; i++) {
      const curr = stamps[i];
      const wRaw = String(curr.w || '').trim();
      if (!wRaw) continue;
      const wClean = wRaw.replace(/[^a-z']/gi, '').toLowerCase();

      if (i > 0) {
        const prev = stamps[i - 1];
        const gap = Number(curr.s) - Number(prev.e);
        const prevRaw = String(prev.w || '').trim();
        const prevClean = prevRaw.replace(/[^a-z']/gi, '').toLowerCase();
        const afterFunc = FUNC_SET.has(prevClean) && !/[.!?]$/.test(prevRaw);
        if (gap >= 1.2) {
          tokens.push(`<span class="ig-pause is-long" title="${esc(afterFunc ? `Dừng ${gap.toFixed(1)}s sau "${prevRaw}"` : `Dừng ${gap.toFixed(1)}s`)}">...</span>`);
        } else if (gap >= 0.65) {
          tokens.push(`<span class="ig-pause" title="${esc(`Ngắt ${gap.toFixed(1)}s`)}">..</span>`);
        }
      }

      const prevClean = i > 0 ? String(stamps[i - 1].w || '').replace(/[^a-z']/gi, '').toLowerCase() : '';
      const isStutter = wClean && wClean === prevClean && wClean.length <= 10;
      const pronItem = pronByWord.get(wClean);

      if (HARD_FILLER_RE.test(wClean)) {
        tokens.push(`<span class="ig-filler" title="Từ đệm">${esc(wRaw)}</span>`);
      } else if (isStutter) {
        tokens.push(`<span class="ig-stutter" title="Lặp từ">${esc(wRaw)}</span>`);
      } else if (pronItem && !seenPron.has(wClean)) {
        seenPron.add(wClean);
        const fx = Boolean(st.repaired[pronItem.id]);
        const op = st.openId === pronItem.id;
        const inner = fx
          ? `<span class="ig-diff-old">${esc(wRaw)}</span><span class="ig-diff-new">${esc(st.fixes[pronItem.id] || pronItem.model)}</span>`
          : esc(wRaw);
        tokens.push(`<span id="ig-hl-${st.rid}-${pronItem.id}" class="ig-hl ig-pron-err${fx ? ' fixed' : ''}${op ? ' open' : ''}" title="${esc(pronItem.issueVi)}" onclick="window.IeltsCoachUI._ui.open('${st.rid}',${pronItem.id},event)">${inner}<sup class="ig-hl-num" style="color:${fx ? 'var(--ig-acc)' : 'var(--ig-tr)'};">${pronItem.id}</sup></span>`);
      } else if (inLowConf(Number(curr.s || 0))) {
        tokens.push(`<span class="ig-pron-low" title="Phát âm hơi mờ">${esc(wRaw)}</span>`);
      } else {
        tokens.push(esc(wRaw));
      }
    }
    return `<p>${tokens.join(' ')}</p>`;
  }

  function matchesCatFilter(it, filter) {
    if (!filter || filter === 'ALL') return true;
    const cat = String(it?.category || '').toUpperCase();
    if (filter === 'LOGIC') return cat === 'TR' || cat === 'CC' || cat === 'FC';
    return cat === filter;
  }

  function matchesPillarFilter(it, filter) {
    if (!filter || filter === 'ALL') return true;
    return String(it?.pillar || 'LR').toUpperCase() === filter;
  }

  function renderPromptStrip(st, forceFull) {
    const promptText = String(st.opts?.promptText || st.report?._regradeContext?.prompt || '').trim();
    const chartHtml = String(st.opts?.task1ChartHtml || '').trim();
    const task1Id = String(st.opts?.task1Id || '').trim();
    if (!promptText && !chartHtml) return '';

    const collapsed = !forceFull && Boolean(st.promptCollapsed);
    const chartOpen = Boolean(st.chartOpen);

    return `
      <div class="ig-prompt-bar">
        <div class="ig-prompt-main">
          <span class="ig-prompt-lbl">Đề bài</span>
          ${collapsed
            ? `<span style="color:var(--ig-ink2);">${esc(promptText.slice(0, 96))}${promptText.length > 96 ? '…' : ''}</span>`
            : `<strong>${esc(promptText)}</strong>`}
        </div>
        <div class="ig-prompt-acts">
          ${chartHtml ? `
            <button type="button" class="ig-btn ig-mini-btn ${chartOpen ? 'on' : ''}" onclick="window.IeltsCoachUI._ui.toggleChart('${st.rid}')">
              ${chartOpen ? 'Ẩn biểu đồ' : 'Xem biểu đồ'}
            </button>
          ` : ''}
          ${task1Id && chartOpen ? `
            <button type="button" class="ig-btn ig-mini-btn" onclick="window.WritingStudio?.openTask1ChartZoom?.('${esc(task1Id)}')">Phóng to</button>
          ` : ''}
          ${forceFull ? `
            <button type="button" class="ig-btn ig-mini-btn ${st.cmpDiff ? 'on' : ''}" onclick="window.IeltsCoachUI._ui.toggleCmpDiff('${st.rid}')">
              ${st.cmpDiff ? '✓ Đang tô chỗ đổi' : 'Tô chỗ đổi'}
            </button>
          ` : `
            <button type="button" class="ig-btn ig-mini-btn" onclick="window.IeltsCoachUI._ui.togglePrompt('${st.rid}')">
              ${collapsed ? 'Hiện đề ▾' : 'Thu gọn ▴'}
            </button>
          `}
        </div>
      </div>
      ${chartHtml && chartOpen ? `<div class="ig-chart-drawer">${chartHtml}</div>` : ''}
    `;
  }

  function renderFilterRow(st, nextActionHtml) {
    const rep = st.report || {};
    const isSpeaking = rep.skill === 'speaking';
    const isTask1 = rep.mode === 'task1';
    const isTask2 = !isSpeaking && !isTask1;

    if (st.stage === 1) {
      const s1 = st.items.filter((x) => !x.isGood && x.stage === 1);
      const countOf = (f) => s1.filter((x) => matchesCatFilter(x, f)).length;
      const nLogic = countOf('LOGIC');
      const nTA = countOf('TA');
      const nGRA = countOf('GRA');
      const nLR = countOf('LR');
      const nPR = countOf('PR');

      const pills = [{ key: 'ALL', label: 'Tất cả', count: s1.length, dot: '' }];
      if (isTask2) pills.push({ key: 'LOGIC', label: 'Logic & Ý', count: nLogic, dot: 'var(--ig-tr)' });
      else if (isTask1) {
        if (nTA > 0) pills.push({ key: 'TA', label: 'Số liệu & Overview', count: nTA, dot: 'var(--ig-tr)' });
        if (nLogic > 0) pills.push({ key: 'LOGIC', label: 'Mạch văn', count: nLogic, dot: 'var(--ig-cc)' });
      } else if (isSpeaking) {
        if (nPR > 0) pills.push({ key: 'PR', label: 'Phát âm', count: nPR, dot: 'var(--ig-tr)' });
        if (nLogic > 0) pills.push({ key: 'LOGIC', label: 'Độ trôi chảy', count: nLogic, dot: 'var(--ig-cc)' });
      }
      if (nGRA > 0) pills.push({ key: 'GRA', label: isSpeaking ? 'Ngữ pháp' : 'Ngữ pháp & Dấu câu', count: nGRA, dot: 'var(--ig-gra)' });
      if (nLR > 0) pills.push({ key: 'LR', label: 'Từ vựng', count: nLR, dot: 'var(--ig-lr)' });

      const active = st.catFilter || 'ALL';
      const emptyNote = active === 'LOGIC' && countOf('LOGIC') === 0 && isTask2
        ? `<div class="ig-filter-empty">Bài viết không có lỗi nhảy cóc logic A → C nổi bật ở câu cụ thể — xem thêm nhận xét tiến triển ý trong tab 4 tiêu chí.</div>`
        : '';

      return `
        <div class="ig-filters-bar">
          <div class="ig-filters" role="group" aria-label="Lọc loại lỗi">
            ${pills.map((p) => `
              <button type="button" class="ig-btn ig-filter ${active === p.key ? 'on' : ''} ${p.count === 0 && p.key !== 'ALL' ? 'is-zero' : ''}" onclick="window.IeltsCoachUI._ui.setCatFilter('${st.rid}','${p.key}')">
                ${p.dot && active !== p.key ? `<span class="ig-filter-dot" style="background:${p.dot};"></span>` : ''}
                <span>${esc(p.label)} (${p.count})</span>
              </button>
            `).join('')}
          </div>
          ${nextActionHtml}
        </div>
        ${emptyNote}
      `;
    }

    if (st.stage === 2) {
      const s2 = st.items.filter((x) => !x.isGood && x.stage === 2);
      const activeP = st.pillarFilter || 'ALL';
      const keys = ['IDEA', 'DEV', 'CC', 'LR', 'GRA'];
      const pills = [{ key: 'ALL', label: `Tất cả (${s2.length})`, dot: '', done: false }];
      keys.forEach((k) => {
        const list = s2.filter((u) => u.pillar === k);
        if (!list.length && s2.length > 0 && !['LR', 'GRA'].includes(k)) return;
        const meta = pillarMeta(k, isTask1);
        const done = list.length > 0 && list.every((u) => st.repaired[u.id]);
        pills.push({ key: k, label: `${meta.short}${list.length ? ` (${list.length})` : ''}`, dot: meta.color, done, zero: list.length === 0 });
      });

      return `
        <div class="ig-filters-bar">
          <div class="ig-filters" role="group" aria-label="Lọc trục nâng cấp">
            ${pills.map((p) => `
              <button type="button" class="ig-btn ig-filter ${activeP === p.key ? 'on' : ''} ${p.done ? 'done' : ''} ${p.zero ? 'is-zero' : ''}" onclick="window.IeltsCoachUI._ui.setPillarFilter('${st.rid}','${p.key}')">
                ${p.dot && activeP !== p.key && !p.done ? `<span class="ig-filter-dot" style="background:${p.dot};"></span>` : ''}
                <span>${p.done ? '✓ ' : ''}${esc(p.label)}</span>
              </button>
            `).join('')}
          </div>
          ${nextActionHtml}
        </div>
      `;
    }

    return '';
  }

  function renderMetaStrip(st) {
    const rep = st.report || {};
    const v2 = st.v2Report;
    const order = rep.skill === 'speaking' ? ['fc', 'lr', 'gra', 'pr'] : ['tr', 'cc', 'lr', 'gra'];
    const band = v2?.overall != null ? v2.overall : (rep.overall ?? rep.overallBand ?? 5.0);
    const delta = v2 && rep.overall != null ? Number((v2.overall - rep.overall).toFixed(1)) : 0;
    const activeCaps = v2 ? (Array.isArray(v2.capsApplied) ? v2.capsApplied : []) : (Array.isArray(rep.capsApplied) ? rep.capsApplied : []);
    const activeBlocker = v2 ? (v2.nextBandBlockerVi || v2.overallCommentVi || '') : (rep.nextBandBlockerVi || rep.overallCommentVi || '');
    const critBands = order.map((k) => {
      const c = rep.criteria?.[k] || {};
      const v2c = v2?.criteria?.[k];
      const b = v2c?.band != null ? v2c.band : c.band;
      return b != null ? Number(b) : null;
    }).filter((b) => Number.isFinite(b));
    const minBand = critBands.length ? Math.min(...critBands) : null;

    return `
      <div class="ig-meta-strip">
        <div class="ig-blocker">
          ${activeBlocker ? `${(v2 ? v2.nextBandBlockerVi : rep.nextBandBlockerVi) ? '<strong>Điểm nghẽn #1:</strong> ' : ''}${esc(activeBlocker)}` : ''}
          ${activeCaps.length ? `<div class="ig-caps">${activeCaps.map((c) => `<div>• ${esc(c)}</div>`).join('')}</div>` : ''}
        </div>
        <div class="ig-score-inline ig-tabnum">
          <span class="ig-band-val ${bandTone(band)}">${Number(band).toFixed(1)}</span>
          ${v2 && delta !== 0 ? `<span class="ig-band-delta">${delta > 0 ? `+${delta.toFixed(1)}` : delta.toFixed(1)}</span>` : ''}
          <div class="ig-crit-chips">
            ${order.map((k) => {
              const c = rep.criteria?.[k] || {};
              const v2c = v2?.criteria?.[k];
              const b = v2c?.band != null ? v2c.band : c.band;
              const short = c.short || k.toUpperCase();
              const isWeak = minBand != null && b != null && Number(b) <= minBand && minBand < 7;
              return `<button type="button" class="ig-btn ig-crit-chip ${isWeak ? 'is-weak' : ''}" onclick="window.IeltsCoachUI._ui.focusCriterion('${st.rid}','${esc(short)}')" title="Bấm để xem ${esc(short)}">${esc(short)} <strong>${b == null ? '—' : b}</strong></button>`;
            }).join('')}
          </div>
        </div>
      </div>
    `;
  }

  function renderStep1Paper(st) {
    const raw = getDisplayText(st.report);
    const isSpeaking = st.report?.skill === 'speaking';
    const stamps = Array.isArray(st.report?.telemetry?.wordStamps) ? st.report.telemetry.wordStamps : [];

    if (isSpeaking && stamps.length >= 3) {
      return `<div class="ig-paper">${renderSpeakingTokens(st)}</div>`;
    }
    if (!raw) return '';

    const activeFilter = st.catFilter || 'ALL';
    const vis = st.items
      .filter((it) => {
        if (it.start < 0) return false;
        if (it.isGood) return activeFilter === 'ALL';
        return it.stage === 1 && matchesCatFilter(it, activeFilter);
      })
      .sort((a, b) => a.start - b.start);

    let out = '';
    let cur = 0;
    for (const sp of vis) {
      if (sp.start < cur) continue;
      if (sp.start > cur) out += esc(raw.slice(cur, sp.start));
      const orig = raw.slice(sp.start, sp.end);
      const fx = !sp.isGood && Boolean(st.repaired[sp.id]);
      const op = st.openId === sp.id;
      const fixTxt = String(st.fixes[sp.id] || '').trim();
      const inner = fx && fixTxt
        ? `<span class="ig-diff-old">${esc(orig)}</span><span class="ig-diff-new">${esc(fixTxt)}</span>`
        : esc(orig);
      out += `<span id="ig-hl-${st.rid}-${sp.id}" class="ig-hl ig-hl-${esc(sp.category)}${fx ? ' fixed' : ''}${op ? ' open' : ''}" onclick="window.IeltsCoachUI._ui.open('${st.rid}',${sp.id},event)">${inner}<sup class="ig-hl-num" style="color:${fx ? 'var(--ig-acc)' : catColor(sp.category)};">${sp.id}</sup></span>`;
      cur = sp.end;
    }
    if (cur < raw.length) out += esc(raw.slice(cur));
    return `<div class="ig-paper is-justified">${wrapParagraphs(out)}</div>`;
  }

  function renderStep2Paper(st) {
    const fixedText = buildFixedText(st);
    const isTask1 = st.report?.mode === 'task1';
    const activeP = st.pillarFilter || 'ALL';
    const resolved = resolveStage2SpansOnFixed(st, fixedText);
    const allS2 = st.items.filter((x) => !x.isGood && x.stage === 2);

    if (!allS2.length) {
      return `<div class="ig-up-empty">Vốn từ, ngữ pháp & mạch ý của bài đã khá tự nhiên — chưa có mục nâng cấp thêm.</div>`;
    }

    const vis = resolved
      .filter((r) => r.start >= 0 && matchesPillarFilter(r.item, activeP))
      .sort((a, b) => a.start - b.start);

    let out = '';
    let cur = 0;
    for (const r of vis) {
      if (r.start < cur) continue;
      if (r.start > cur) out += esc(fixedText.slice(cur, r.start));
      const orig = fixedText.slice(r.start, r.end);
      const it = r.item;
      const pm = pillarMeta(it.pillar, isTask1);
      const done = Boolean(st.repaired[it.id]);
      const op = st.openId === it.id;
      const val = String(st.fixes[it.id] || '').trim();
      const badge = `<span class="ig-u-chip" style="background:${done ? 'var(--ig-acc-bg)' : pm.bg};color:${done ? 'var(--ig-acc)' : pm.color};">${done ? '✓ ' : ''}${esc(pm.short)}</span>`;
      const inner = done && val
        ? `${badge}<span class="ig-diff-old">${esc(orig)}</span><span class="ig-diff-new">${esc(val)}</span>`
        : `${badge}${esc(orig)}`;
      out += `<span id="ig-hl-${st.rid}-${it.id}" class="ig-hl ig-hl-P-${esc(it.pillar)}${done ? ' fixed' : ''}${op ? ' open' : ''}" onclick="window.IeltsCoachUI._ui.open('${st.rid}',${it.id},event)">${inner}</span>`;
      cur = r.end;
    }
    if (cur < fixedText.length) out += esc(fixedText.slice(cur));

    const unmatched = resolved
      .filter((r) => r.start < 0 && matchesPillarFilter(r.item, activeP))
      .map((r) => r.item);

    const unmHtml = unmatched.length ? `
      <div class="ig-unmatched">
        ${unmatched.map((it) => {
          const pm = pillarMeta(it.pillar, isTask1);
          const done = Boolean(st.repaired[it.id]);
          return `
            <button type="button" id="ig-hl-${st.rid}-${it.id}" class="ig-btn ig-unm-btn${done ? ' done' : ''}" onclick="window.IeltsCoachUI._ui.open('${st.rid}',${it.id},event)">
              <span><span class="ig-tag ig-tag-${esc(it.pillar)}" style="margin-right:7px;">${esc(pm.short)}</span>${esc(it.titleVi)}</span>
              <strong style="color:${done ? 'var(--ig-acc)' : 'var(--ig-ink)'};">${done ? '✓ Đã nâng' : 'Nâng cấp ›'}</strong>
            </button>
          `;
        }).join('')}
      </div>
    ` : '';

    return `<div class="ig-paper is-justified">${wrapParagraphs(out)}</div>${unmHtml}`;
  }

  function renderUnmatchedS1(st) {
    if (st.stage !== 1) return '';
    const activeFilter = st.catFilter || 'ALL';
    const list = st.items.filter((it) => !it.isGood && it.start < 0 && it.stage === 1 && matchesCatFilter(it, activeFilter));
    if (!list.length) return '';
    return `
      <div class="ig-unmatched">
        ${list.map((it) => {
          const fx = Boolean(st.repaired[it.id]);
          return `
            <button type="button" id="ig-hl-${st.rid}-${it.id}" class="ig-btn ig-unm-btn${fx ? ' done' : ''}" onclick="window.IeltsCoachUI._ui.open('${st.rid}',${it.id},event)">
              <span><span class="ig-tag ig-tag-${esc(it.category)}" style="margin-right:7px;">(${it.id}) ${esc(it.category)}</span>"${esc(it.original)}"</span>
              <strong style="color:${fx ? 'var(--ig-acc)' : 'var(--ig-ink)'};">${fx ? 'Đã sửa' : 'Sửa ›'}</strong>
            </button>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderPopover(st) {
    if (!st.openId || (st.stage !== 1 && st.stage !== 2)) return '';
    const it = st.items.find((x) => x.id === st.openId);
    if (!it || it.stage !== st.stage) return '';

    const isS2 = st.stage === 2;
    const isTask1 = st.report?.mode === 'task1';
    const stageList = isS2
      ? st.items.filter((x) => !x.isGood && x.stage === 2 && matchesPillarFilter(x, st.pillarFilter || 'ALL'))
      : st.items.filter((x) => !x.isGood && x.stage === 1 && matchesCatFilter(x, st.catFilter || 'ALL'));
    const idx = stageList.findIndex((x) => x.id === it.id);
    const curVal = st.fixes[it.id] != null ? st.fixes[it.id] : '';

    if (isS2) {
      const pm = pillarMeta(it.pillar, isTask1);
      const showModel = (st.hintLvl[it.id] || 0) >= 1;
      const hasModel = Boolean(String(it.model || '').trim());
      return `
        <div id="ig-pop-${st.rid}" class="ig-pop is-s2" onclick="event.stopPropagation();window.IeltsCoachUI._ui.clearTerm('${st.rid}')" style="top:${st.popTop}px;left:${st.popLeft}px;">
          <div class="ig-pop-head">
            <div class="ig-pop-left">
              <span class="ig-tag ig-tag-${esc(it.pillar)}">${esc(pm.label)}</span>
              <span class="ig-pop-sub">${esc(it.titleVi)}</span>
            </div>
            <div class="ig-pop-nav">
              ${stageList.length > 1 ? `
                <button type="button" class="ig-btn ig-ico-btn" onclick="window.IeltsCoachUI._ui.step('${st.rid}',-1)">‹</button>
                <span class="ig-tabnum" style="font-size:12px;color:var(--ig-ink3);padding:0 3px;">${Math.max(1, idx + 1)}/${stageList.length}</span>
                <button type="button" class="ig-btn ig-ico-btn" onclick="window.IeltsCoachUI._ui.step('${st.rid}',1)">›</button>
              ` : ''}
              <button type="button" class="ig-btn ig-ico-btn" onclick="window.IeltsCoachUI._ui.close('${st.rid}')" aria-label="Đóng">${SVG.close}</button>
            </div>
          </div>

          <div class="ig-diag" style="color:var(--ig-ink2);font-size:13.8px;">
            ${(it.ruleLines || []).map((ln) => `<div>${fmtRich(ln, st.rid, st.activeTerm)}</div>`).join('')}
          </div>

          ${it.steps && it.steps.length ? `<div class="ig-flow-box">${it.steps.map(esc).join('<span class="ig-flow-arw">→</span>')}</div>` : ''}
          ${it.pairs && it.pairs.length ? `
            <div class="ig-pairs">
              ${it.pairs.map(([a, b]) => `<span><span class="ig-pair-old">${esc(a)}</span> <span class="ig-pair-new">→ ${esc(b)}</span></span>`).join('')}
            </div>
          ` : ''}
          ${it.formula ? `<div class="ig-formula">${esc(it.formula)}</div>` : ''}

          ${showModel && hasModel ? `
            <div class="ig-model-box">
              <span class="ig-sec-lbl is-model" style="font-size:11.5px;text-transform:uppercase;margin-bottom:3px;">Gợi ý 7.5+ (đọc hiểu rồi tự viết lại)</span>
              "${esc(it.model)}"
            </div>
          ` : ''}

          <textarea id="ig-ta-${st.rid}" class="ig-ta" rows="3" placeholder="Viết phiên bản nâng cấp của em ngay tại đây..." oninput="window.IeltsCoachUI._ui.draft('${st.rid}',${it.id},this.value)" onkeydown="if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();window.IeltsCoachUI._ui.save('${st.rid}',${it.id});}">${esc(curVal)}</textarea>
          ${st.popErr ? `<div class="ig-pop-err">${esc(st.popErr)}</div>` : ''}

          <div class="ig-pop-foot">
            <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
              ${hasModel ? `<button type="button" class="ig-btn ig-hint-btn" onclick="window.IeltsCoachUI._ui.toggleUpgradeModel('${st.rid}',${it.id})">${showModel ? 'Ẩn gợi ý 7.5+' : 'Xem gợi ý 7.5+'}</button>` : ''}
              ${hasModel && showModel ? `<button type="button" class="ig-btn ig-hint-btn" style="color:var(--ig-ink3);" onclick="window.IeltsCoachUI._ui.fillUpgradeModel('${st.rid}',${it.id})">Điền thử mẫu</button>` : ''}
            </div>
            <button type="button" class="ig-btn ig-cta" onclick="window.IeltsCoachUI._ui.save('${st.rid}',${it.id})"><span>Lưu nâng cấp</span>${SVG.arrow}</button>
          </div>
        </div>
      `;
    }

    // Step 1 Popover (Unchanged 3-tier Socratic flow!)
    const lvl = st.hintLvl[it.id] || 0;
    const isFlow = it.kind === 'flow';
    const hasT3 = Boolean(String(it.model || '').trim());
    const hintBtn = isFlow
      ? (lvl === 0 ? 'Xem gợi ý' : (lvl === 1 && hasT3 ? 'Xem Sample' : ''))
      : (lvl === 0 ? 'Xem quy tắc' : (lvl === 1 && hasT3 ? 'Xem Sample' : ''));

    return `
      <div id="ig-pop-${st.rid}" class="ig-pop" onclick="event.stopPropagation();window.IeltsCoachUI._ui.clearTerm('${st.rid}')" style="top:${st.popTop}px;left:${st.popLeft}px;">
        <div class="ig-pop-head">
          <div class="ig-pop-left">
            <span class="ig-tag ig-tag-${esc(it.category)}">(${it.id}) ${esc(it.category)}</span>
            <span class="ig-pop-sub">${esc(it.titleVi)}</span>
          </div>
          <div class="ig-pop-nav">
            ${!it.isGood && stageList.length > 1 ? `
              <button type="button" class="ig-btn ig-ico-btn" onclick="window.IeltsCoachUI._ui.step('${st.rid}',-1)">‹</button>
              <span class="ig-tabnum" style="font-size:12px;color:var(--ig-ink3);padding:0 3px;">${Math.max(1, idx + 1)}/${stageList.length}</span>
              <button type="button" class="ig-btn ig-ico-btn" onclick="window.IeltsCoachUI._ui.step('${st.rid}',1)">›</button>
            ` : ''}
            <button type="button" class="ig-btn ig-ico-btn" onclick="window.IeltsCoachUI._ui.close('${st.rid}')" aria-label="Đóng">${SVG.close}</button>
          </div>
        </div>

        ${isFlow ? `
          <div class="ig-diag" style="gap:6px;">
            <span class="ig-sec-lbl">Tóm gọn:</span>
            ${it.summarySteps && it.summarySteps.length ? `
              <div class="ig-flow-sum">
                ${it.summarySteps.map((s, i, arr) => `<span class="${i === arr.length - 1 ? 'ig-flow-sum-c' : 'ig-flow-sum-a'}">${esc(s)}</span>`).join('<span class="ig-flow-arw">→</span>')}
              </div>
            ` : ''}
            ${(it.questionLines || []).map((ln) => `<div>${fmtRich(ln, st.rid, st.activeTerm)}</div>`).join('')}
          </div>
          ${lvl >= 1 ? `
            <div class="ig-cues">
              <div class="ig-cue">
                <span class="ig-sec-lbl is-rule">Gợi ý:</span>
                ${it.hintSteps && it.hintSteps.length ? `<div class="ig-flow-box">${it.hintSteps.map((s) => esc(s)).join('<span class="ig-flow-arw">→</span>')}</div>` : ''}
                ${it.vocabTip && it.vocabTip.length ? `
                  <div class="ig-vtip">
                    <span class="ig-sec-lbl is-tip">Vocabulary Tip:</span>
                    <div class="ig-vtip-list">${it.vocabTip.map((v) => `<span class="ig-vtip-chip">${esc(v)}</span>`).join('')}</div>
                  </div>
                ` : ''}
              </div>
              ${lvl >= 2 && hasT3 ? `
                <div class="ig-cue">
                  <span class="ig-sec-lbl is-model">Sample:</span>
                  <div class="ig-model-text">${esc(it.model)}</div>
                  <div class="ig-model-note">Tự gõ lại vào ô bên dưới để nhớ cấu trúc.</div>
                </div>
              ` : ''}
            </div>
          ` : ''}
        ` : `
          <div class="ig-diag">
            ${(it.questionLines || []).map((ln, i) => (
              i === 0
                ? `<div>${fmtRich(ln, st.rid, st.activeTerm)}</div>`
                : `<div class="ig-diag-arrow"><span class="arw">→</span>${fmtRich(ln.replace(/^\s*→\s*/, ''), st.rid, st.activeTerm)}</div>`
            )).join('')}
          </div>
          ${!it.isGood && lvl >= 1 ? `
            <div class="ig-cues">
              <div class="ig-cue">
                <span class="ig-sec-lbl is-rule">Quy tắc:</span>
                <div class="ig-rule-lines">${(it.ruleLines || []).map((ln) => `<div>${fmtRich(ln, st.rid, st.activeTerm)}</div>`).join('')}</div>
                ${it.formula ? `<div class="ig-formula">${esc(it.formula)}</div>` : ''}
              </div>
              ${lvl >= 2 && hasT3 ? `
                <div class="ig-cue">
                  <span class="ig-sec-lbl is-model">Sample:</span>
                  <div class="ig-model-text">${esc(it.model)}</div>
                  <div class="ig-model-note">Tự gõ lại vào ô bên dưới để nhớ cấu trúc.</div>
                </div>
              ` : ''}
            </div>
          ` : ''}
        `}

        ${!it.isGood ? `
          <textarea id="ig-ta-${st.rid}" class="ig-ta" rows="2" placeholder="Gõ bản sửa của em..." oninput="window.IeltsCoachUI._ui.draft('${st.rid}',${it.id},this.value)" onkeydown="if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();window.IeltsCoachUI._ui.save('${st.rid}',${it.id});}">${esc(curVal)}</textarea>
          ${st.popErr ? `<div class="ig-pop-err">${esc(st.popErr)}</div>` : ''}
          <div class="ig-pop-foot">
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
              ${hintBtn ? `<button type="button" class="ig-btn ig-hint-btn" onclick="window.IeltsCoachUI._ui.moreHint('${st.rid}',${it.id})">${hintBtn}</button>` : ''}
              <span class="ig-kbd" aria-hidden="true">Alt+←/→ · Esc</span>
            </div>
            <button type="button" class="ig-btn ig-cta" onclick="window.IeltsCoachUI._ui.save('${st.rid}',${it.id})"><span>Lưu</span>${SVG.arrow}</button>
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderStep3Compare(st, s1, s2, d1, d2) {
    const rep = st.report || {};
    const v2 = st.v2Report;
    const order = rep.skill === 'speaking' ? ['fc', 'lr', 'gra', 'pr'] : ['tr', 'cc', 'lr', 'gra'];
    const rawText = getDisplayText(rep);
    const fixedText = buildFixedText(st);
    const upText = buildUpgradedText(st);
    const totalDone = d1 + d2;

    const leftMode = st.cmpLeft === 'fixed' ? 'fixed' : 'old';
    const leftText = leftMode === 'old' ? rawText : fixedText;
    const diff = st.cmpDiff ? computeWordDiffHtml(leftText, upText) : { lHtml: esc(leftText), rHtml: esc(upText) };

    const v1Band = rep.overall ?? rep.overallBand ?? 5.0;
    const critLine = (srcRep) => order.map((k) => {
      const c = srcRep?.criteria?.[k];
      const short = c?.short || k.toUpperCase();
      return `${esc(short)} <b>${c?.band != null ? c.band : '—'}</b>`;
    }).join(' · ');

    const v2Band = v2?.overall ?? v2?.overallBand;
    const delta = v2Band != null ? Number((v2Band - v1Band).toFixed(1)) : 0;

    return `
      <div class="ig-cmp-full">
        ${renderPromptStrip(st, true)}
        ${totalDone === 0 ? `
          <div class="ig-cmp-empty">
            Chưa có chỉnh sửa nào — hãy sửa lỗi ở mục <strong>1. Sửa lỗi</strong> hoặc nâng cấp ở mục <strong>2. Nâng cấp</strong> để đối chiếu và chấm lại điểm.
          </div>
        ` : ''}

        <div class="ig-cmp-grid">
          <!-- Left Column: Bài cũ <-> Bài Fixed + compact Band -->
          <div class="ig-cmp-col">
            <div class="ig-cmp-head">
              <div class="ig-seg-switch" role="tablist" aria-label="Chọn bài so sánh cột trái">
                <button type="button" class="ig-btn ig-seg-btn ${leftMode === 'old' ? 'on' : ''}" onclick="window.IeltsCoachUI._ui.setCmpLeft('${st.rid}','old')">Bài cũ</button>
                <button type="button" class="ig-btn ig-seg-btn ${leftMode === 'fixed' ? 'on' : ''}" onclick="window.IeltsCoachUI._ui.setCmpLeft('${st.rid}','fixed')">Bài Fixed (${d1}/${s1.length})</button>
              </div>
              <div class="ig-band-line ig-tabnum">
                ${leftMode === 'old'
                  ? `<span class="ig-band-num">Band ${Number(v1Band).toFixed(1)}</span><span>${critLine(rep)}</span>`
                  : `<span class="ig-band-num" style="color:var(--ig-ink2);">${d1 > 0 ? `Đã sửa ${d1}/${s1.length} lỗi` : 'Chưa sửa lỗi'}</span>`}
              </div>
            </div>
            <div class="ig-cmp-body is-justified">${wrapParagraphs(diff.lHtml)}</div>
          </div>

          <!-- Right Column: Bài Nâng cấp + compact Band + Re-grade -->
          <div class="ig-cmp-col is-new">
            <div class="ig-cmp-head">
              <strong style="font-size:13.8px;color:var(--ig-acc);">Bài Nâng cấp</strong>
              <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                <div class="ig-band-line ig-tabnum">
                  ${v2
                    ? `<span class="ig-band-num high">Band ${Number(v2Band).toFixed(1)}${delta !== 0 ? ` (${delta > 0 ? `+${delta.toFixed(1)}` : delta.toFixed(1)})` : ''}</span><span>${critLine(v2)}</span>`
                    : `<span style="font-weight:700;color:var(--ig-ink3);">${totalDone > 0 ? 'Chưa chấm lại' : 'Chưa nâng cấp'}</span>`}
                </div>
                ${totalDone >= 1 ? `
                  <button type="button" class="ig-btn ${v2 ? 'ig-mini-btn' : 'ig-cta'}" style="padding:4.5px 11px;font-size:12px;" ${st.regrading ? 'disabled' : ''} onclick="window.IeltsCoachUI._ui.regradeV2('${st.rid}')">
                    ${st.regrading ? 'Đang chấm...' : (v2 ? 'Chấm lại' : 'Chấm lại →')}
                  </button>
                ` : ''}
              </div>
            </div>
            <div class="ig-cmp-body is-justified">${wrapParagraphs(diff.rHtml)}</div>
          </div>
        </div>

        ${v2 ? `
          <div class="ig-v2-banner">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
              <div><strong>Nghiệm thu Bản Nâng cấp:</strong> Band ${Number(v1Band).toFixed(1)} → <strong>${Number(v2Band).toFixed(1)}</strong></div>
              <span style="font-size:12.2px;font-weight:600;color:var(--ig-acc);">Đã chốt vòng sửa V1 → V2</span>
            </div>
            ${Array.isArray(v2.revisionAudit) && v2.revisionAudit.length ? `
              <div style="display:flex;flex-direction:column;gap:4px;font-size:13px;">
                ${v2.revisionAudit.map((ra) => `
                  <div>
                    <strong style="color:${ra.passed ? 'var(--ig-acc)' : 'var(--ig-tr)'};">${ra.passed ? '✓ Đạt' : '△ Chỉnh thêm'}</strong>
                    <span class="ig-tag ig-tag-${esc(ra.category)}" style="margin:0 5px;">${esc(ra.category)}</span>
                    <span>${esc(ra.noteVi || ra.studentFix)}</span>
                  </div>
                `).join('')}
              </div>
            ` : (v2.overallCommentVi ? `<div style="color:var(--ig-ink2);font-size:13px;">${esc(v2.overallCommentVi)}</div>` : '')}
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderMatrix(st) {
    const rep = st.report;
    const order = rep.skill === 'speaking' ? ['fc', 'lr', 'gra', 'pr'] : ['tr', 'cc', 'lr', 'gra'];
    const v2 = st.v2Report;

    return `
      <div class="ig-rubric-grid">
        ${order.map((k) => {
          const c = rep.criteria?.[k] || {};
          const v2c = v2?.criteria?.[k];
          const short = c.short || k.toUpperCase();
          const b = v2c?.band != null ? v2c.band : c.band;
          const cl = catColor(short);
          const subs = buildSubScores(rep, k, c);
          const errCnt = st.items.filter((x) => !x.isGood && x.stage === 1 && x.category === short).length;
          const upCnt = st.items.filter((x) => !x.isGood && x.stage === 2 && x.category === short).length;
          const blocker = c.blockerVi || c.commentVi || '';
          const jumpBtn = errCnt > 0
            ? `<button type="button" class="ig-btn ig-jump" onclick="window.IeltsCoachUI._ui.jumpCat('${st.rid}','${esc(short)}')">Soi ${errCnt} lỗi ↑</button>`
            : (upCnt > 0
              ? `<button type="button" class="ig-btn ig-jump" onclick="window.IeltsCoachUI._ui.jumpCat('${st.rid}','${esc(short)}')">Xem ${upCnt} nâng cấp ↑</button>`
              : '');
          return `
            <article id="ig-rcard-${st.rid}-${esc(short)}" class="ig-cell">
              <div class="ig-cell-top">
                <div style="display:flex;align-items:center;gap:8px;min-width:0;">
                  <span class="ig-tag ig-tag-${esc(short)}">${esc(short)}</span>
                  <span class="ig-cell-name">${esc(c.label || short)}</span>
                </div>
                <span class="ig-cell-score ig-tabnum">${b == null ? '—' : (v2c && c.band != null && v2c.band !== c.band ? `${c.band}→${v2c.band}` : `${b}.0`)}</span>
              </div>
              ${renderSegs(b, cl)}
              <div class="ig-subs">
                ${subs.map((sub) => {
                  const pct = Math.max(10, Math.min(100, Math.round((Number(sub.score) / 9) * 100)));
                  const weak = Number(sub.score) < 6.0;
                  return `
                    <div>
                      <div class="ig-sub-top"><span>${esc(sub.label)}</span><strong class="ig-tabnum ${weak ? 'weak' : ''}">${Number(sub.score).toFixed(1)}</strong></div>
                      <div class="ig-sub-track"><div class="ig-sub-fill" style="width:${pct}%;background:${weak ? 'var(--ig-gra)' : cl};"></div></div>
                    </div>
                  `;
                }).join('')}
              </div>
              ${(blocker || jumpBtn) ? `
                <div class="ig-cell-foot">
                  <span>${blocker ? `<strong>Rào cản +0.5:</strong> ${esc(blocker)}` : ''}</span>
                  ${jumpBtn}
                </div>
              ` : ''}
            </article>
          `;
        }).join('')}
      </div>
    `;
  }

  function buildInnerHtml(st) {
    const rep = st.report;
    const tel = rep.telemetry || {};
    const v2 = st.v2Report;
    const band = v2?.overall != null ? v2.overall : (rep.overall ?? rep.overallBand ?? 5.0);
    const delta = v2 && rep.overall != null ? Number((v2.overall - rep.overall).toFixed(1)) : 0;

    const s1 = st.items.filter((x) => !x.isGood && x.stage === 1);
    const s2 = st.items.filter((x) => !x.isGood && x.stage === 2);
    const d1 = s1.filter((x) => st.repaired[x.id]).length;
    const d2 = s2.filter((x) => st.repaired[x.id]).length;
    const ok1 = s1.length > 0 && d1 >= s1.length;
    const ok2 = s2.length > 0 && d2 >= s2.length;
    const totalDone = d1 + d2;
    const hasPaper = Boolean(String(tel.originalText || tel.rawText || '').trim()) || (Array.isArray(tel.wordStamps) && tel.wordStamps.length >= 3);
    const activeStage = hasPaper ? st.stage : 4;

    const activeFilter = st.catFilter || 'ALL';
    const nextS1 = st.items.find((x) => !x.isGood && x.stage === 1 && matchesCatFilter(x, activeFilter) && !st.repaired[x.id])
      || st.items.find((x) => !x.isGood && x.stage === 1 && matchesCatFilter(x, activeFilter));
    const activeP = st.pillarFilter || 'ALL';
    const nextS2 = st.items.find((x) => !x.isGood && x.stage === 2 && matchesPillarFilter(x, activeP) && !st.repaired[x.id])
      || st.items.find((x) => !x.isGood && x.stage === 2 && matchesPillarFilter(x, activeP));

    const z = ZOOM_PRESETS[st.zoomIdx] || ZOOM_PRESETS[1];
    const nextBtnHtml = activeStage === 1 && nextS1
      ? `<button type="button" class="ig-btn ig-step-link" onclick="window.IeltsCoachUI._ui.startStage('${st.rid}')"><span>Sửa từ #${nextS1.id}</span>${SVG.arrow}</button>`
      : (activeStage === 2 && nextS2
        ? `<button type="button" class="ig-btn ig-step-link" onclick="window.IeltsCoachUI._ui.open('${st.rid}',${nextS2.id},event)"><span>Nâng cấp tiếp</span>${SVG.arrow}</button>`
        : (activeStage === 2 ? `<button type="button" class="ig-btn ig-step-link" onclick="window.IeltsCoachUI._ui.setStage('${st.rid}',3)"><span>Sang So sánh</span>${SVG.arrow}</button>` : ''));

    return `
      <div class="ig-bar">
        <div class="ig-bar-left">
          <div class="ig-steps" role="tablist" aria-label="Chế độ xem và tự sửa bài">
            ${hasPaper ? `
              <button type="button" id="ig-tab-${st.rid}-1" role="tab" aria-selected="${activeStage === 1 ? 'true' : 'false'}" class="ig-btn ig-step ig-tabnum ${activeStage === 1 ? 'on' : (ok1 ? 'done' : '')}" onclick="window.IeltsCoachUI._ui.setStage('${st.rid}',1)">
                ${ok1 ? SVG.check : ''}<span>1. Sửa lỗi (${d1}/${s1.length})</span>
              </button>
              <button type="button" id="ig-tab-${st.rid}-2" role="tab" aria-selected="${activeStage === 2 ? 'true' : 'false'}" class="ig-btn ig-step ig-tabnum ${activeStage === 2 ? 'on' : (ok2 ? 'done' : '')}" onclick="window.IeltsCoachUI._ui.setStage('${st.rid}',2)">
                ${ok2 ? SVG.check : ''}<span>2. Nâng cấp (${d2}/${s2.length})</span>
              </button>
              <button type="button" id="ig-tab-${st.rid}-3" role="tab" aria-selected="${activeStage === 3 ? 'true' : 'false'}" class="ig-btn ig-step ${activeStage === 3 ? 'on' : ''}" onclick="window.IeltsCoachUI._ui.setStage('${st.rid}',3)">
                <span>3. So sánh</span>
              </button>
            ` : ''}
            <button type="button" id="ig-tab-${st.rid}-4" role="tab" aria-selected="${activeStage === 4 ? 'true' : 'false'}" class="ig-btn ig-step ${activeStage === 4 ? 'on' : ''}" onclick="window.IeltsCoachUI._ui.setStage('${st.rid}',4)">
              <span>4. 4 tiêu chí</span>
            </button>
          </div>
        </div>
        <div class="ig-bar-right">
          <div class="ig-zoom" role="group" aria-label="Thu phóng trang">
            <button type="button" class="ig-btn ig-zoom-btn" ${st.zoomIdx <= 0 ? 'disabled' : ''} onclick="window.IeltsCoachUI._ui.stepZoom('${st.rid}',-1)" title="Thu nhỏ trang">−</button>
            <button type="button" class="ig-btn ig-zoom-btn ig-zoom-val ig-tabnum" onclick="window.IeltsCoachUI._ui.resetZoom('${st.rid}')" title="Đặt lại mặc định 100%">${esc(z.label)}</button>
            <button type="button" class="ig-btn ig-zoom-btn" ${st.zoomIdx >= ZOOM_PRESETS.length - 1 ? 'disabled' : ''} onclick="window.IeltsCoachUI._ui.stepZoom('${st.rid}',1)" title="Phóng to trang">+</button>
          </div>
          <span class="ig-sticky-band ig-tabnum ${bandTone(band)}">Band ${Number(band).toFixed(1)}${v2 && delta > 0 ? ` (+${delta.toFixed(1)})` : ''}</span>
        </div>
      </div>

      ${st.lockNotice ? `<div class="ig-notice">${esc(st.lockNotice)}</div>` : ''}

      <div id="ig-paper-${st.rid}" class="ig-paper-wrap">
        ${hasPaper && activeStage === 3 ? `
          <div role="tabpanel" id="ig-panel-${st.rid}-3" aria-labelledby="ig-tab-${st.rid}-3">
            ${renderStep3Compare(st, s1, s2, d1, d2)}
          </div>
        ` : (hasPaper && (activeStage === 1 || activeStage === 2) ? `
          <div role="tabpanel" id="ig-panel-${st.rid}-${activeStage}" aria-labelledby="ig-tab-${st.rid}-${activeStage}" class="ig-stage-wrap">
            <div class="ig-sheet">
              ${renderPromptStrip(st, false)}
              ${renderFilterRow(st, nextBtnHtml)}
              ${activeStage === 1 ? renderMetaStrip(st) : ''}
              ${activeStage === 1 ? renderStep1Paper(st) : renderStep2Paper(st)}
              ${activeStage === 1 ? renderUnmatchedS1(st) : ''}
              ${activeStage === 1 ? `
                <div class="ig-paper-foot">
                  <div class="ig-dots">
                    <span class="ig-dot"><i style="background:var(--ig-gra);"></i>Ngữ pháp & Dấu câu</span>
                    <span class="ig-dot"><i style="background:var(--ig-tr);"></i>${rep.skill === 'speaking' ? 'Âm cuối' : (rep.mode === 'task1' ? 'Số liệu' : 'Logic')}</span>
                    <span class="ig-dot"><i style="background:var(--ig-lr);"></i>Từ vựng</span>
                  </div>
                  ${totalDone >= 1 && !v2 ? `
                    <button type="button" class="ig-btn ig-cta" onclick="window.IeltsCoachUI._ui.setStage('${st.rid}',${s2.length > 0 ? 2 : 3})">
                      <span>${s2.length > 0 ? 'Sang Bước 2: Nâng cấp' : 'Sang Bước 3: So sánh'}</span>${SVG.arrow}
                    </button>
                  ` : ''}
                </div>
              ` : `
                <div class="ig-paper-foot">
                  <span style="color:var(--ig-ink2);">Bấm vào cụm/đoạn có nhãn màu trên bài để nâng cấp trực tiếp.</span>
                  <button type="button" class="ig-btn ig-cta" onclick="window.IeltsCoachUI._ui.setStage('${st.rid}',3)">
                    <span>Sang Bước 3: So sánh</span>${SVG.arrow}
                  </button>
                </div>
              `}
              ${renderPopover(st)}
            </div>
          </div>
        ` : '')}

        <div role="tabpanel" id="ig-panel-${st.rid}-4" aria-labelledby="ig-tab-${st.rid}-4"${activeStage === 4 ? '' : ' hidden'} class="ig-stage-wrap">
          <div class="ig-sheet">
            ${renderPromptStrip(st, false)}
            ${renderMetaStrip(st)}
            ${renderMatrix(st)}
          </div>
        </div>
      </div>
    `;
  }

  function applyZoomVars(host, zoomIdx) {
    if (!host || !host.style) return;
    const z = ZOOM_PRESETS[zoomIdx] || ZOOM_PRESETS[1];
    host.style.setProperty('--ig-sheet-w', z.width);
    host.style.setProperty('--ig-essay-fs', z.font);
  }

  function positionPopover(st) {
    if (typeof document === 'undefined' || !st.openId) return;
    const pop = document.getElementById(`ig-pop-${st.rid}`);
    const hl = document.getElementById(`ig-hl-${st.rid}-${st.openId}`);
    const sheet = pop?.closest?.('.ig-sheet') || document.getElementById(`ig-paper-${st.rid}`);
    if (!pop || !sheet || !hl) return;
    if (typeof window !== 'undefined' && window.innerWidth <= 640) return;
    const sRect = sheet.getBoundingClientRect();
    const hRect = hl.getBoundingClientRect();
    const popW = pop.offsetWidth || (st.stage === 2 ? 540 : 420);
    const popH = pop.offsetHeight || 250;
    const vh = typeof window !== 'undefined' ? (window.innerHeight || 900) : 900;
    const spaceBelow = vh - hRect.bottom;
    const placeTop = spaceBelow < popH + 20 && hRect.top > popH + 70;
    const top = placeTop
      ? Math.max(12, (hRect.top - sRect.top) - popH - 10)
      : Math.max(12, (hRect.bottom - sRect.top) + 10);
    let left = (hRect.left - sRect.left) + (hRect.width / 2) - (popW / 2);
    left = Math.max(16, Math.min(left, Math.max(16, sRect.width - popW - 16)));
    st.popTop = Math.round(top);
    st.popLeft = Math.round(left);
    if (pop.dataset) pop.dataset.placement = placeTop ? 'top' : 'bottom';
    pop.style.top = `${st.popTop}px`;
    pop.style.left = `${st.popLeft}px`;
  }

  function rerender(rid) {
    const st = _STORE[rid];
    if (!st || typeof document === 'undefined') return;
    const host = document.getElementById(rid);
    if (!host) return;
    applyZoomVars(host, st.zoomIdx);
    host.innerHTML = buildInnerHtml(st);
    if (st.openId && (st.stage === 1 || st.stage === 2)) {
      positionPopover(st);
      const ta = document.getElementById(`ig-ta-${rid}`);
      if (ta && typeof ta.focus === 'function') {
        ta.focus();
        try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (_) {}
      }
    }
  }

  const _ui = {
    getState(rid) { return _STORE[rid] || null; },
    setStage(rid, targetStage) {
      const st = _STORE[rid];
      if (!st) return false;
      const t = [1, 2, 3, 4].includes(Number(targetStage)) ? Number(targetStage) : 1;
      st.lockNotice = '';
      st.stage = t;
      st.openId = null;
      st.activeTerm = null;
      rerender(rid);
      return true;
    },
    stepZoom(rid, delta) {
      const st = _STORE[rid];
      if (!st) return;
      st.zoomIdx = Math.max(0, Math.min(ZOOM_PRESETS.length - 1, (st.zoomIdx ?? 1) + Number(delta || 0)));
      saveZoomIdx(st.zoomIdx);
      rerender(rid);
    },
    resetZoom(rid) {
      const st = _STORE[rid];
      if (!st) return;
      st.zoomIdx = 1;
      saveZoomIdx(1);
      rerender(rid);
    },
    togglePrompt(rid) {
      const st = _STORE[rid];
      if (!st) return;
      st.promptCollapsed = !st.promptCollapsed;
      rerender(rid);
    },
    toggleChart(rid) {
      const st = _STORE[rid];
      if (!st) return;
      st.chartOpen = !st.chartOpen;
      rerender(rid);
    },
    focusCriterion(rid, short) {
      const st = _STORE[rid];
      if (!st) return;
      const cat = String(short || '').toUpperCase();
      const s1Match = st.items.find((x) => !x.isGood && x.stage === 1 && x.category === cat);
      if (s1Match) {
        const filterMap = { TR: 'LOGIC', CC: 'LOGIC', FC: 'LOGIC', TA: 'TA', PR: 'PR', GRA: 'GRA', LR: 'LR' };
        st.stage = 1;
        st.catFilter = filterMap[cat] || 'ALL';
        st.openId = s1Match.id;
        st.activeTerm = null;
        rerender(rid);
        if (typeof document !== 'undefined') {
          document.getElementById(`ig-hl-${rid}-${s1Match.id}`)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        }
        return;
      }
      st.stage = 4;
      st.openId = null;
      st.activeTerm = null;
      rerender(rid);
      if (typeof document !== 'undefined') {
        document.getElementById(`ig-rcard-${rid}-${cat}`)?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
      }
    },
    setCatFilter(rid, cat) {
      const st = _STORE[rid];
      if (!st) return;
      st.catFilter = String(cat || 'ALL').toUpperCase();
      st.openId = null;
      st.activeTerm = null;
      rerender(rid);
    },
    setPillarFilter(rid, pillar) {
      const st = _STORE[rid];
      if (!st) return;
      st.pillarFilter = String(pillar || 'ALL').toUpperCase();
      st.openId = null;
      st.activeTerm = null;
      rerender(rid);
    },
    setCmpLeft(rid, mode) {
      const st = _STORE[rid];
      if (!st) return;
      st.cmpLeft = mode === 'fixed' ? 'fixed' : 'old';
      rerender(rid);
    },
    toggleCmpDiff(rid) {
      const st = _STORE[rid];
      if (!st) return;
      st.cmpDiff = !st.cmpDiff;
      rerender(rid);
    },
    setCompare(rid, mode) {
      const st = _STORE[rid];
      if (!st) return;
      st.compareMode = mode === 'inline' ? 'inline' : 'side';
      st.openId = null;
      rerender(rid);
    },
    setSubTab(rid) { rerender(rid); },
    toggleUpgrade(rid, itemId) {
      const st = _STORE[rid];
      if (!st) return false;
      const it = st.items.find((x) => x.id === itemId && x.stage === 2);
      if (!it) return false;
      if (st.repaired[itemId]) {
        delete st.repaired[itemId];
      } else {
        if (!String(st.fixes[itemId] || '').trim()) st.fixes[itemId] = String(it.model || '').trim();
        st.repaired[itemId] = true;
      }
      rerender(rid);
      return Boolean(st.repaired[itemId]);
    },
    toggleUpgradeModel(rid, itemId) {
      const st = _STORE[rid];
      if (!st) return;
      st.hintLvl[itemId] = (st.hintLvl[itemId] || 0) >= 1 ? 0 : 1;
      rerender(rid);
    },
    fillUpgradeModel(rid, itemId) {
      const st = _STORE[rid];
      if (!st) return;
      const it = st.items.find((x) => x.id === itemId && x.stage === 2);
      if (!it || !it.model) return;
      st.fixes[itemId] = it.model;
      st.hintLvl[itemId] = 1;
      rerender(rid);
    },
    toggleCustomUpgrade(rid, itemId) {
      const st = _STORE[rid];
      if (!st) return;
      st.customUpOpen[itemId] = !st.customUpOpen[itemId];
      if (st.customUpOpen[itemId] && st.customUpDraft[itemId] == null) st.customUpDraft[itemId] = st.fixes[itemId] || '';
      rerender(rid);
    },
    draftCustomUpgrade(rid, itemId, val) {
      const st = _STORE[rid];
      if (st) st.customUpDraft[itemId] = val;
    },
    saveCustomUpgrade(rid, itemId) {
      const st = _STORE[rid];
      if (!st) return false;
      const it = st.items.find((x) => x.id === itemId && x.stage === 2);
      if (!it) return false;
      const val = String(st.customUpDraft[itemId] || '').trim();
      if (val.length < 2) return false;
      st.fixes[itemId] = val;
      st.repaired[itemId] = true;
      st.customUpOpen[itemId] = false;
      rerender(rid);
      return true;
    },
    open(rid, itemId, ev) {
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      const st = _STORE[rid];
      if (!st) return false;
      const it = st.items.find((x) => x.id === itemId);
      if (!it) return false;
      st.stage = it.stage === 2 ? 2 : 1;
      st.lockNotice = '';
      st.popErr = '';
      st.openId = itemId;
      st.activeTerm = null;
      rerender(rid);
      return true;
    },
    close(rid) {
      const st = _STORE[rid];
      if (!st) return;
      st.openId = null;
      st.activeTerm = null;
      st.popErr = '';
      rerender(rid);
    },
    toggleTerm(rid, term, ev) {
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      const st = _STORE[rid];
      if (!st) return;
      st.activeTerm = (term && st.activeTerm !== term) ? term : null;
      rerender(rid);
    },
    clearTerm(rid) {
      const st = _STORE[rid];
      if (!st || !st.activeTerm) return;
      st.activeTerm = null;
      rerender(rid);
    },
    startStage(rid) {
      const st = _STORE[rid];
      if (!st) return;
      const f = st.catFilter || 'ALL';
      const next = st.items.find((x) => !x.isGood && x.stage === 1 && matchesCatFilter(x, f) && !st.repaired[x.id])
        || st.items.find((x) => !x.isGood && x.stage === 1 && matchesCatFilter(x, f));
      if (next) _ui.open(rid, next.id);
    },
    step(rid, delta) {
      const st = _STORE[rid];
      if (!st) return;
      const list = st.stage === 2
        ? st.items.filter((x) => !x.isGood && x.stage === 2 && matchesPillarFilter(x, st.pillarFilter || 'ALL'))
        : st.items.filter((x) => !x.isGood && x.stage === 1 && matchesCatFilter(x, st.catFilter || 'ALL'));
      if (!list.length) return;
      const i = list.findIndex((x) => x.id === st.openId);
      _ui.open(rid, list[(i + delta + list.length) % list.length].id);
    },
    draft(rid, itemId, val) {
      const st = _STORE[rid];
      if (!st) return;
      st.fixes[itemId] = val;
      st.popErr = '';
    },
    moreHint(rid, itemId) {
      const st = _STORE[rid];
      if (!st) return 0;
      st.hintLvl[itemId] = Math.min(2, (st.hintLvl[itemId] || 0) + 1);
      rerender(rid);
      return st.hintLvl[itemId];
    },
    toggleHint(rid, itemId) { return _ui.moreHint(rid, itemId); },
    save(rid, itemId) {
      const st = _STORE[rid];
      if (!st) return false;
      const item = st.items.find((x) => x.id === itemId);
      if (!item || item.isGood) return false;
      const val = String(st.fixes[itemId] || '').trim();
      if (val.length < 2) {
        st.popErr = item.stage === 2 ? 'Gõ bản nâng cấp trước khi lưu.' : 'Gõ bản sửa trước khi lưu.';
        rerender(rid);
        return false;
      }
      st.popErr = '';
      st.activeTerm = null;
      st.repaired[itemId] = true;
      st.v2Report = null;

      if (item.stage === 1) {
        const f = st.catFilter || 'ALL';
        const rem = st.items.find((x) => !x.isGood && x.stage === 1 && matchesCatFilter(x, f) && !st.repaired[x.id]);
        st.openId = rem ? rem.id : null;
      } else {
        const pf = st.pillarFilter || 'ALL';
        const rem = st.items.find((x) => !x.isGood && x.stage === 2 && matchesPillarFilter(x, pf) && !st.repaired[x.id]);
        st.openId = rem ? rem.id : null;
      }
      rerender(rid);
      return true;
    },
    revert(rid, itemId) {
      const st = _STORE[rid];
      if (!st) return;
      delete st.repaired[itemId];
      rerender(rid);
    },
    jumpCat(rid, short) {
      const st = _STORE[rid];
      if (!st) return;
      const s1Target = st.items.find((x) => !x.isGood && x.stage === 1 && x.category === short);
      const s2Target = st.items.find((x) => !x.isGood && x.stage === 2 && (x.category === short || x.pillar === short));
      if (typeof document !== 'undefined') {
        document.getElementById(`ig-paper-${rid}`)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      }
      if (s1Target) {
        st.stage = 1;
        st.catFilter = 'ALL';
        _ui.open(rid, s1Target.id);
      } else if (s2Target) {
        st.stage = 2;
        st.pillarFilter = 'ALL';
        _ui.open(rid, s2Target.id);
      }
    },
    async regradeV2(rid) {
      const st = _STORE[rid];
      if (!st || st.regrading || !global.IeltsGrader) return;
      const v2Text = rebuildRepairedText(st);
      if (!v2Text) return;
      st.regrading = true;
      st.stage = 3;
      st.openId = null;
      rerender(rid);
      try {
        const ctx = st.report._regradeContext || {};
        const v1Criteria = {};
        Object.entries(st.report.criteria || {}).forEach(([k, v]) => {
          if (v && v.band != null) v1Criteria[k] = v.band;
        });
        const revisionContext = {
          v1Overall: Number(st.report.overall ?? st.report.overallBand ?? 5.0),
          v1WordCount: Number(st.report.telemetry?.wordCount || 0),
          v1Criteria,
          fixesApplied: st.items
            .filter((x) => !x.isGood && st.repaired[x.id] && st.fixes[x.id])
            .map((x) => ({
              category: x.category,
              original: x.original,
              studentFix: String(st.fixes[x.id]).trim(),
            })),
        };
        let newRep = null;
        if (st.report.skill === 'speaking') {
          newRep = await global.IeltsGrader.gradeSpeaking({
            part: ctx.part || st.report.telemetry?.part || 2,
            cueTitle: ctx.cueTitle || '',
            cueBullets: ctx.cueBullets || [],
            curriculumContext: ctx.curriculumContext || '',
            revisionContext,
            text: v2Text,
            acoustic: { hasAudio: false },
          });
        } else {
          newRep = await global.IeltsGrader.gradeWriting({
            mode: ctx.mode || st.report.mode || 'essay',
            prompt: ctx.prompt || st.opts?.promptText || '',
            imageUrl: ctx.imageUrl || '',
            taskTitle: ctx.taskTitle || '',
            curriculumContext: ctx.curriculumContext || '',
            revisionContext,
            text: v2Text,
          });
        }
        st.v2Report = newRep;
        st.lockNotice = '';
      } catch (err) {
        st.lockNotice = `Không chấm lại được Bản Nâng cấp: ${err?.message || 'lỗi kết nối'}`;
      } finally {
        st.regrading = false;
        rerender(rid);
      }
    },
  };

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function' && !global.__igV5DocBound) {
    global.__igV5DocBound = true;
    document.addEventListener('click', (e) => {
      if (e.target && e.target.closest && (e.target.closest('.ig-pop') || e.target.closest('.ig-hl') || e.target.closest('.ig-unm-btn'))) return;
      Object.keys(_STORE).forEach((rid) => {
        if (_STORE[rid]?.openId) _ui.close(rid);
      });
    });
  }

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function' && !global.__igV6KeyBound) {
    global.__igV6KeyBound = true;
    document.addEventListener('keydown', (e) => {
      const openRid = Object.keys(_STORE).find((rid) => _STORE[rid]?.openId);
      if (!openRid) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        _ui.close(openRid);
      } else if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        _ui.step(openRid, 1);
      } else if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        _ui.step(openRid, -1);
      }
    });
  }

  function renderLoadingHtml(label) {
    injectStyles();
    return `<div class="ig-loading"><span class="ig-spin" aria-hidden="true"></span><span>${esc(label || 'Đang chấm 4 tiêu chí & tạo hướng dẫn tự sửa...')}</span></div>`;
  }

  function render(report, opts = {}) {
    injectStyles();
    if (!report) return '';
    const rid = `ig_r_${++_SEQ}`;
    const items = buildItems(report);
    const hasS1 = items.some((x) => !x.isGood && x.stage === 1);
    const hasS2 = items.some((x) => !x.isGood && x.stage === 2);
    const tel = report?.telemetry || {};
    const hasPaper = Boolean(String(tel.originalText || tel.rawText || '').trim()) || (Array.isArray(tel.wordStamps) && tel.wordStamps.length >= 3);
    const zoomIdx = getSavedZoomIdx();
    const z = ZOOM_PRESETS[zoomIdx] || ZOOM_PRESETS[1];

    const st = {
      rid,
      report,
      opts,
      items,
      stage: hasPaper ? (hasS1 ? 1 : (hasS2 ? 2 : 3)) : 4,
      catFilter: 'ALL',
      pillarFilter: 'ALL',
      cmpLeft: 'old',
      cmpDiff: true,
      compareMode: 'side',
      zoomIdx,
      promptCollapsed: false,
      chartOpen: false,
      openId: null,
      activeTerm: null,
      fixes: Object.create(null),
      repaired: Object.create(null),
      hintLvl: Object.create(null),
      customUpOpen: Object.create(null),
      customUpDraft: Object.create(null),
      lockNotice: '',
      popErr: '',
      popTop: 120,
      popLeft: 20,
      regrading: false,
      v2Report: null,
    };
    _STORE[rid] = st;

    return `<div id="${rid}" class="ig-report" style="--ig-sheet-w:${z.width};--ig-essay-fs:${z.font};">${buildInnerHtml(st)}</div>`;
  }

  const CoachUI = {
    render,
    renderLoadingHtml,
    _ui,
    TERMS,
  };

  global.IeltsCoachUI = CoachUI;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CoachUI;
  }
})(typeof window !== 'undefined' ? window : globalThis);
