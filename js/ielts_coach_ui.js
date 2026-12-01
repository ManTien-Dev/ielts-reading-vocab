/**
 * Totoro IELTS Master — V6.5 Distilled Coaching & Guided Self-Repair UI (`js/ielts_coach_ui.js`)
 *
 * Dedicated presentation & student self-repair layer, cleanly decoupled from grading math (`js/ielts_grader.js`).
 * Features:
 *   - Single flat Totoro Stationery surface (zero nested box clutter, Light & Dark modes)
 *   - Sticky top navigation bar (Band pill + 4 accessible tabs + contextual action):
 *       1) Sửa lỗi (Stage 1): genuine mistakes only, numbered in exact reading order (1 -> 2 -> 3...)
 *          with balanced Totoro filter pills + viewport-aware 3-Tier Socratic Popover (Esc / Alt+←/→)
 *       2) Nâng cấp 7.5+ (Stage 2): distinct editorial Upgrade Cards (Before -> After 7.5+ with 1-click Apply to V2 or custom edit)
 *       3) So sánh V1 ↔ V2 (Stage 3): defaults to crisp 2-column side-by-side diff (V1 vs V2) + live V2 re-grade (zero full sample)
 *       4) Bảng 4 tiêu chí (Stage 4): instant 2x2 hairline matrix without scrolling past the whole essay
 *   - Static 0-cost English grammar term micro-tooltips (hover/tap directly above term, zero layout shift)
 */
(function (global) {
  'use strict';

  const _STORE = Object.create(null);
  let _SEQ = 0;

  const SVG = {
    check: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
    close: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
    arrow: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>',
  };

  /* Static 0-cost glossary: concise definition + quick example (never duplicates rule lines) */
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
    if (prev && prev.dataset && prev.dataset.ver === 'v65') return;
    if (prev && prev.remove) prev.remove();
    const style = document.createElement('style');
    style.id = 'ielts-coach-ui-css';
    if (style.dataset) style.dataset.ver = 'v65';
    style.textContent = `
      .ig-report{
        --ig-ease:cubic-bezier(0.23,1,0.32,1);
        --ig-bg:var(--surface,#fdfbf6);
        --ig-sub:var(--surface-panel,#f6f3ec);
        --ig-muted:var(--surface-muted,#e9e4d8);
        --ig-ink:var(--ink,#1e1d1a);
        --ig-ink2:var(--ink-2,#524d45);
        --ig-ink3:var(--ink-3,#7a746a);
        --ig-bd:var(--border,rgba(30,29,26,.11));
        --ig-bd2:var(--border-strong,rgba(30,29,26,.22));
        --ig-acc:var(--accent,#386140);
        --ig-acc-bg:var(--ok-soft,#e6f0e8);
        --ig-acc-ink:var(--accent-ink,#ffffff);
        --ig-gra:var(--danger,#ae3b30);
        --ig-gra-bg:var(--danger-soft,rgba(174,59,48,.10));
        --ig-tr:var(--streak,#8f5416);
        --ig-tr-bg:var(--streak-soft,rgba(143,84,22,.10));
        --ig-lr:var(--info,#564a7e);
        --ig-lr-bg:var(--info-soft,rgba(86,74,126,.10));
        --ig-cc:#1d6876;
        --ig-cc-bg:rgba(29,104,118,.10);
        position:relative;background:var(--ig-bg);border:1px solid var(--ig-bd);border-radius:18px;
        box-shadow:0 1px 2px rgba(30,29,26,.04),0 12px 32px -16px rgba(30,29,26,.12);
        color:var(--ig-ink);text-align:left;font-size:15px;line-height:1.58;overflow:visible;
      }
      html[data-theme="dark"] .ig-report{--ig-cc:#6ac1d2;--ig-cc-bg:rgba(106,193,210,.15);}
      .ig-btn{cursor:pointer;transition:transform 160ms var(--ig-ease),background-color 140ms var(--ig-ease),border-color 140ms var(--ig-ease),color 140ms var(--ig-ease);}
      .ig-btn:active{transform:scale(0.97);}
      .ig-btn:focus-visible{outline:2px solid var(--ig-acc);outline-offset:2px;}
      .ig-btn:disabled{opacity:.55;cursor:not-allowed;transform:none;}
      .ig-tabnum{font-variant-numeric:tabular-nums;}

      /* 1. Distilled Header */
      .ig-head{padding:20px 26px 16px;display:flex;align-items:flex-start;justify-content:space-between;gap:18px;flex-wrap:wrap;}
      .ig-head-main{flex:1;min-width:240px;display:flex;flex-direction:column;gap:5px;}
      .ig-title{margin:0;font-size:19.5px;font-weight:700;letter-spacing:-.025em;color:var(--ig-ink);text-wrap:balance;}
      .ig-meta{font-size:13px;color:var(--ig-ink3);}
      .ig-blocker{margin-top:4px;font-size:14.2px;line-height:1.55;color:var(--ig-ink2);}
      .ig-blocker strong{color:var(--ig-tr);font-weight:700;}
      .ig-caps{margin-top:6px;padding:8px 12px;border-radius:8px;border:1px solid color-mix(in srgb,var(--ig-gra) 28%,transparent);background:var(--ig-gra-bg);font-size:13px;line-height:1.5;color:var(--ig-gra);}
      .ig-score-block{display:flex;flex-direction:column;align-items:flex-end;gap:8px;flex-shrink:0;}
      .ig-band-row{display:flex;align-items:baseline;gap:7px;}
      .ig-band-val{font-size:36px;font-weight:800;letter-spacing:-.03em;line-height:1;color:var(--ig-acc);}
      .ig-band-val.is-mid{color:var(--ig-tr);}
      .ig-band-val.is-low{color:var(--ig-gra);}
      .ig-band-delta{font-size:13px;font-weight:700;color:var(--ig-acc);}
      .ig-crit-chips{display:flex;align-items:center;gap:5px;flex-wrap:wrap;justify-content:flex-end;}
      .ig-crit-chip{display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border-radius:7px;border:1px solid var(--ig-bd);background:var(--ig-sub);color:var(--ig-ink2);font-size:12px;font-weight:600;}
      .ig-crit-chip:hover{border-color:color-mix(in srgb,var(--ig-acc) 45%,transparent);color:var(--ig-ink);background:var(--ig-acc-bg);}
      .ig-crit-chip strong{color:var(--ig-ink);font-weight:800;}
      .ig-crit-chip.is-weak{border-color:color-mix(in srgb,var(--ig-gra) 32%,transparent);background:var(--ig-gra-bg);color:var(--ig-gra);}
      .ig-crit-chip.is-weak strong{color:var(--ig-gra);}

      /* 2. Sticky Accessible Navigation Bar */
      .ig-bar{position:sticky;top:0;z-index:25;padding:9px 26px;border-top:1px solid var(--ig-bd);border-bottom:1px solid var(--ig-bd);background:color-mix(in srgb,var(--ig-sub) 94%,transparent);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:nowrap;}
      .ig-bar-left{display:flex;align-items:center;gap:8px;min-width:0;flex:1 1 auto;}
      .ig-sticky-band{flex-shrink:0;display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border-radius:7px;background:var(--ig-acc-bg);color:var(--ig-acc);font-size:12.2px;font-weight:800;}
      .ig-sticky-band.is-mid{background:var(--ig-tr-bg);color:var(--ig-tr);}
      .ig-sticky-band.is-low{background:var(--ig-gra-bg);color:var(--ig-gra);}
      .ig-steps{display:flex;align-items:center;gap:4px;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;scroll-snap-type:inline proximity;min-width:0;}
      .ig-steps::-webkit-scrollbar{display:none;}
      .ig-step{flex:none;position:relative;scroll-snap-align:start;display:inline-flex;align-items:center;gap:5px;padding:6px 11px;border-radius:8px;border:1px solid transparent;background:transparent;color:var(--ig-ink2);font-size:12.8px;font-weight:600;white-space:nowrap;}
      .ig-step:hover{background:color-mix(in srgb,var(--ig-bg) 75%,transparent);color:var(--ig-ink);}
      .ig-step[aria-selected="true"],.ig-step.on{background:var(--ig-bg);color:var(--ig-acc);border-color:color-mix(in srgb,var(--ig-acc) 26%,var(--ig-bd));}
      .ig-step[aria-selected="true"]::after{content:"";position:absolute;inset:auto 8px -1px;border-block-end:2.5px solid var(--ig-acc);border-radius:99px;}
      .ig-step.done:not([aria-selected="true"]){color:var(--ig-acc);background:var(--ig-acc-bg);}
      .ig-step-link{flex-shrink:0;border:none;background:none;color:var(--ig-acc);font-size:12.8px;font-weight:700;display:inline-flex;align-items:center;gap:4px;padding:5px 4px;white-space:nowrap;}
      .ig-seg-switch{flex-shrink:0;display:inline-flex;gap:2px;padding:3px;border-radius:9px;background:var(--ig-bg);border:1px solid var(--ig-bd);}
      .ig-seg-btn{padding:4px 10px;border:none;border-radius:6px;background:transparent;color:var(--ig-ink3);font-size:12.4px;font-weight:600;}
      .ig-seg-btn.on{background:var(--ig-acc);color:var(--ig-acc-ink);}
      .ig-notice{padding:9px 26px;background:var(--ig-tr-bg);color:var(--ig-tr);font-size:13px;font-weight:600;border-bottom:1px solid var(--ig-bd);}
      .ig-report [role="tabpanel"]{padding:0;margin:0;border:none;background:transparent;}
      .ig-report [role="tabpanel"][hidden]{display:none!important;}
      .ig-matrix-panel{padding-top:4px;}

      /* 3. Original Paper Canvas */
      .ig-paper-wrap{position:relative;overflow:visible;}
      .ig-paper{padding:22px 26px;font-family:Georgia,"Times New Roman",Cambria,serif;font-size:16.8px;line-height:1.95;color:var(--ig-ink);white-space:pre-wrap;word-break:break-word;}
      .ig-paper p{margin:0 0 16px;}
      .ig-paper p:last-child{margin-bottom:0;}
      .ig-hl{cursor:pointer;padding:2px 4px;border-radius:4px;box-decoration-break:clone;-webkit-box-decoration-break:clone;transition:background-color 140ms var(--ig-ease),box-shadow 140ms var(--ig-ease);}
      .ig-hl-GRA{background:var(--ig-gra-bg);border-bottom:1.6px solid color-mix(in srgb,var(--ig-gra) 72%,transparent);}
      .ig-hl-TR,.ig-hl-TA,.ig-hl-PR,.ig-pron-err{background:var(--ig-tr-bg);border-bottom:1.8px dashed color-mix(in srgb,var(--ig-tr) 82%,transparent);}
      .ig-hl-LR{background:var(--ig-lr-bg);border-bottom:1.6px solid color-mix(in srgb,var(--ig-lr) 72%,transparent);}
      .ig-hl-CC,.ig-hl-FC{background:var(--ig-cc-bg);border-bottom:1.6px dashed color-mix(in srgb,var(--ig-cc) 78%,transparent);}
      .ig-hl-GOOD{background:var(--ig-acc-bg);border-bottom:1.4px solid color-mix(in srgb,var(--ig-acc) 50%,transparent);}
      .ig-hl.fixed{background:var(--ig-acc-bg);border-bottom:1.6px solid var(--ig-acc);}
      .ig-hl.open{box-shadow:0 0 0 2px color-mix(in srgb,var(--ig-acc) 55%,transparent);}
      .ig-hl-num{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:10.5px;font-weight:700;vertical-align:super;margin-left:2px;font-variant-numeric:tabular-nums;}
      .ig-diff-old{text-decoration:line-through;color:var(--ig-ink3);opacity:.72;margin-right:4px;}
      .ig-diff-new{color:var(--ig-acc);font-weight:600;}
      .ig-pause{color:var(--ig-tr);font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-weight:700;font-size:13.5px;letter-spacing:.08em;padding:0 2px;cursor:help;}
      .ig-pause.is-long{color:var(--ig-gra);}
      .ig-filler{color:var(--ig-ink3);font-style:italic;cursor:help;}
      .ig-stutter{color:var(--ig-lr);text-decoration:underline dotted;text-underline-offset:3px;cursor:help;}
      .ig-pron-low{border-bottom:1.2px dotted color-mix(in srgb,var(--ig-tr) 48%,transparent);cursor:help;}

      /* Tab 1 Category Filter Pills (Balanced Totoro Sage) */
      .ig-filters{padding:11px 26px 0;display:flex;align-items:center;gap:6px;flex-wrap:wrap;flex-wrap:balance;}
      .ig-filter{display:inline-flex;align-items:center;gap:5px;padding:4.5px 11px;border-radius:99px;border:1px solid var(--ig-bd);background:var(--ig-bg);color:var(--ig-ink2);font-size:12.4px;font-weight:600;}
      .ig-filter:hover{border-color:color-mix(in srgb,var(--ig-acc) 45%,transparent);color:var(--ig-ink);}
      .ig-filter.on{background:var(--ig-acc-bg);color:var(--ig-acc);border-color:color-mix(in srgb,var(--ig-acc) 45%,transparent);font-weight:700;}
      .ig-filter.is-zero{opacity:.68;}
      .ig-filter-dot{width:6px;height:6px;border-radius:99px;display:inline-block;}
      .ig-filter-empty{margin:12px 26px 0;padding:10px 14px;border-radius:10px;background:var(--ig-acc-bg);color:var(--ig-acc);font-size:13.2px;font-weight:500;}

      /* Tab 2 Editorial Upgrade Cards (Distinct from Error Paper) */
      .ig-up-wrap{padding:18px 26px 22px;display:flex;flex-direction:column;gap:14px;}
      .ig-up-intro{padding:11px 14px;border-radius:10px;border:1px solid color-mix(in srgb,var(--ig-acc) 22%,transparent);background:color-mix(in srgb,var(--ig-acc-bg) 70%,transparent);font-size:13.4px;line-height:1.55;color:var(--ig-ink2);}
      .ig-up-intro strong{color:var(--ig-acc);font-weight:700;}
      .ig-up-list{display:flex;flex-direction:column;gap:11px;}
      .ig-up-card{padding:14px 16px;border-radius:12px;border:1px solid var(--ig-bd);background:var(--ig-bg);display:flex;flex-direction:column;gap:10px;transition:border-color 140ms var(--ig-ease),background-color 140ms var(--ig-ease);}
      .ig-up-card.applied{border-color:color-mix(in srgb,var(--ig-acc) 55%,transparent);background:color-mix(in srgb,var(--ig-acc-bg) 35%,var(--ig-bg));}
      .ig-up-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;}
      .ig-up-head-l{display:flex;align-items:center;gap:8px;min-width:0;}
      .ig-up-title{font-size:14px;font-weight:700;color:var(--ig-ink);}
      .ig-up-badge{font-size:11.8px;font-weight:700;color:var(--ig-acc);display:inline-flex;align-items:center;gap:4px;}
      .ig-up-diff{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:stretch;gap:10px;}
      @media(max-width:640px){.ig-up-diff{grid-template-columns:1fr;gap:6px;}.ig-up-arw{transform:rotate(90deg);justify-self:center;}}
      .ig-up-box{padding:9px 12px;border-radius:9px;border:1px solid var(--ig-bd);background:var(--ig-sub);display:flex;flex-direction:column;gap:3px;}
      .ig-up-box.is-new{border-color:color-mix(in srgb,var(--ig-acc) 35%,transparent);background:color-mix(in srgb,var(--ig-acc-bg) 65%,var(--ig-bg));}
      .ig-up-lbl{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:var(--ig-ink3);}
      .ig-up-box.is-new .ig-up-lbl{color:var(--ig-acc);}
      .ig-up-txt{font-family:Georgia,"Times New Roman",Cambria,serif;font-size:14.8px;line-height:1.55;color:var(--ig-ink);}
      .ig-up-box.is-new .ig-up-txt{color:var(--ig-acc);font-weight:600;}
      .ig-up-arw{display:flex;align-items:center;justify-content:center;color:var(--ig-ink3);font-weight:700;font-size:15px;}
      .ig-up-note{font-size:13.2px;line-height:1.52;color:var(--ig-ink2);}
      .ig-up-formula{display:inline-block;margin-top:4px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12.4px;font-weight:600;color:var(--ig-ink);background:var(--ig-sub);border:1px solid var(--ig-bd2);padding:2px 8px;border-radius:5px;}
      .ig-up-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding-top:4px;}
      .ig-up-apply{padding:6px 13px;border-radius:8px;border:1px solid var(--ig-acc);background:var(--ig-bg);color:var(--ig-acc);font-size:12.8px;font-weight:700;display:inline-flex;align-items:center;gap:5px;}
      .ig-up-apply:hover{background:var(--ig-acc-bg);}
      .ig-up-apply.on{background:var(--ig-acc);color:var(--ig-acc-ink);}
      .ig-up-custom-btn{border:none;background:none;padding:4px 2px;font-size:12.5px;font-weight:600;color:var(--ig-ink3);text-decoration:underline;text-underline-offset:3px;}
      .ig-up-custom-btn:hover{color:var(--ig-ink);}
      .ig-up-custom-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding-top:4px;}
      .ig-up-input{flex:1;min-width:180px;padding:7px 11px;border-radius:8px;border:1.5px solid var(--ig-bd2);background:var(--ig-bg);color:var(--ig-ink);font-size:13.6px;font-family:inherit;outline:none;}
      .ig-up-input:focus{border-color:var(--ig-acc);}
      .ig-up-empty{padding:24px 16px;text-align:center;font-size:13.8px;color:var(--ig-ink3);border:1px dashed var(--ig-bd2);border-radius:12px;}

      /* Tab 3 Compare V1 <-> V2 */
      .ig-cmp-bar{padding:11px 26px;border-bottom:1px solid var(--ig-bd);background:color-mix(in srgb,var(--ig-sub) 60%,var(--ig-bg));display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:13px;color:var(--ig-ink2);}
      .ig-cmp-bar strong{color:var(--ig-ink);}
      .ig-cmp-empty{margin:14px 26px 0;padding:11px 14px;border-radius:10px;border:1px dashed var(--ig-bd2);background:var(--ig-sub);font-size:13.2px;color:var(--ig-ink2);}
      .ig-cmp-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));}
      @media(max-width:700px){.ig-cmp-grid{grid-template-columns:1fr;}}
      .ig-cmp-col{padding:22px 26px;}
      .ig-cmp-col + .ig-cmp-col{border-left:1px solid var(--ig-bd);background:color-mix(in srgb,var(--ig-acc-bg) 32%,transparent);}
      @media(max-width:700px){.ig-cmp-col + .ig-cmp-col{border-left:none;border-top:1px solid var(--ig-bd);}}
      .ig-cmp-lbl{font-size:11.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--ig-ink3);margin-bottom:10px;}
      .ig-cmp-col.is-new .ig-cmp-lbl{color:var(--ig-acc);}
      .ig-cmp-body{font-family:Georgia,"Times New Roman",Cambria,serif;font-size:15.8px;line-height:1.9;color:var(--ig-ink);white-space:pre-wrap;word-break:break-word;}
      .ig-v1-del{background:var(--ig-gra-bg);color:var(--ig-gra);text-decoration:line-through;padding:1px 4px;border-radius:4px;}
      .ig-v2-add{background:var(--ig-acc-bg);color:var(--ig-acc);font-weight:600;padding:1px 4px;border-radius:4px;border-bottom:1.5px solid color-mix(in srgb,var(--ig-acc) 55%,transparent);}
      .ig-v2-add.is-up{background:color-mix(in srgb,var(--ig-cc-bg) 90%,transparent);color:var(--ig-cc);border-bottom-color:color-mix(in srgb,var(--ig-cc) 55%,transparent);}
      .ig-sec-title{font-size:13.8px;font-weight:700;color:var(--ig-ink);letter-spacing:-.01em;}

      /* Unmatched edge-case items */
      .ig-unmatched{padding:0 26px 16px;display:flex;flex-direction:column;gap:6px;}
      .ig-unm-btn{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 12px;border:1px solid var(--ig-bd);border-radius:8px;background:var(--ig-sub);color:var(--ig-ink);font-size:13.5px;text-align:left;}
      .ig-unm-btn.done{background:var(--ig-acc-bg);}

      /* V2 Regrade Banner + Paper Footer */
      .ig-v2-banner{margin:0 26px 14px;padding:11px 14px;border-radius:10px;border:1px solid color-mix(in srgb,var(--ig-acc) 32%,transparent);background:var(--ig-acc-bg);font-size:13.5px;color:var(--ig-ink);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;}
      .ig-paper-foot{padding:12px 26px;border-top:1px solid var(--ig-bd);display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:12.8px;color:var(--ig-ink3);}
      .ig-dots{display:flex;align-items:center;gap:14px;flex-wrap:wrap;}
      .ig-dot{display:inline-flex;align-items:center;gap:5px;}
      .ig-dot i{width:7px;height:7px;border-radius:99px;display:inline-block;}
      .ig-cta{padding:8px 15px;border-radius:9px;border:none;background:var(--ig-acc);color:var(--ig-acc-ink);font-size:13px;font-weight:600;display:inline-flex;align-items:center;gap:5px;}

      /* 4. V6.5 3-Tier Socratic Popover (Viewport-aware + Keyboard Shortcuts) */
      .ig-pop{
        position:absolute;z-index:60;width:min(420px,calc(100% - 24px));
        background:var(--ig-bg);border:1px solid var(--ig-bd2);border-radius:13px;
        box-shadow:0 6px 18px rgba(30,29,26,.10),0 22px 44px -14px rgba(30,29,26,.24);
        padding:16px 18px;display:flex;flex-direction:column;gap:11px;
        transform-origin:top center;
        animation:igPopIn 150ms var(--ig-ease) both;
      }
      .ig-pop[data-placement="top"]{transform-origin:bottom center;animation-name:igPopInUp;}
      @keyframes igPopIn{from{opacity:0;transform:translateY(-4px) scale(.96);}to{opacity:1;transform:translateY(0) scale(1);}}
      @keyframes igPopInUp{from{opacity:0;transform:translateY(4px) scale(.96);}to{opacity:1;transform:translateY(0) scale(1);}}
      @keyframes igPopFade{from{opacity:0;}to{opacity:1;}}
      @media(max-width:640px){.ig-pop{position:fixed;left:12px!important;right:12px!important;top:auto!important;bottom:12px!important;width:auto!important;max-height:76vh;overflow-y:auto;transform-origin:bottom center;}}
      .ig-kbd{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px;color:var(--ig-ink3);letter-spacing:.01em;}
      .ig-pop-head{display:flex;align-items:center;justify-content:space-between;gap:8px;}
      .ig-pop-left{display:flex;align-items:center;gap:8px;min-width:0;}
      .ig-pop-sub{font-size:14px;font-weight:700;color:var(--ig-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
      .ig-pop-nav{display:flex;align-items:center;gap:3px;flex-shrink:0;}
      .ig-ico-btn{width:26px;height:26px;border-radius:6px;border:1px solid var(--ig-bd);background:transparent;color:var(--ig-ink2);display:inline-flex;align-items:center;justify-content:center;font-size:13px;}
      .ig-ico-btn:hover{background:var(--ig-sub);color:var(--ig-ink);}

      .ig-diag{margin:0;display:flex;flex-direction:column;gap:5px;font-size:14.8px;line-height:1.58;color:var(--ig-ink);font-weight:400;}
      .ig-diag-q,.ig-diag-arrow{font-weight:400;color:var(--ig-ink);}
      .ig-diag-arrow .arw{color:var(--ig-tr);margin-right:4px;font-weight:700;}
      .ig-diag code,.ig-cue code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:13px;font-weight:500;background:var(--ig-sub);border:1px solid var(--ig-bd);padding:1px 6px;border-radius:4px;color:var(--ig-ink);}

      /* Floating micro-tooltip for English terms (0 API cost, zero layout shift) */
      .ig-term-wrap{position:relative;display:inline;}
      .ig-term-btn{display:inline;padding:0 1px;margin:0;border:none;border-bottom:1.3px dotted color-mix(in srgb,var(--ig-cc) 75%,transparent);background:transparent;font:inherit;font-weight:700;color:var(--ig-cc);cursor:pointer;}
      .ig-term-btn:hover,.ig-term-wrap.on .ig-term-btn{background:var(--ig-cc-bg);border-bottom-style:solid;}
      .ig-term-tip{display:none;position:absolute;left:50%;bottom:calc(100% + 7px);transform:translateX(-50%);z-index:90;width:max-content;max-width:250px;padding:7px 10px;background:var(--ig-ink);color:var(--ig-bg);font-size:12.5px;font-weight:400;line-height:1.45;border-radius:6px;box-shadow:0 6px 18px rgba(0,0,0,.22);pointer-events:none;text-align:left;white-space:normal;}
      .ig-term-wrap:hover .ig-term-tip,.ig-term-wrap.on .ig-term-tip{display:block;}

      /* Chunky bold labels — ALWAYS on their own line */
      .ig-sec-lbl{display:block;font-size:14.5px;font-weight:800;letter-spacing:-.015em;line-height:1.25;color:var(--ig-ink);}
      .ig-sec-lbl.is-rule{color:var(--ig-tr);}
      .ig-sec-lbl.is-model{color:var(--ig-acc);}
      .ig-sec-lbl.is-tip{color:var(--ig-cc);font-size:13.5px;}

      .ig-cues{display:flex;flex-direction:column;gap:11px;}
      .ig-cue{padding-top:11px;border-top:1px solid var(--ig-bd);font-size:14px;line-height:1.58;color:var(--ig-ink2);display:flex;flex-direction:column;gap:6px;}
      .ig-rule-lines{display:flex;flex-direction:column;gap:4px;color:var(--ig-ink2);}
      .ig-formula{display:block;width:fit-content;max-width:100%;margin:3px auto 0;text-align:center;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:13.5px;font-weight:600;color:var(--ig-ink);background:var(--ig-sub);border:1.5px solid var(--ig-bd2);border-radius:0;padding:6px 14px;}
      .ig-model-text{color:var(--ig-ink);font-weight:500;line-height:1.58;font-size:14.2px;}
      .ig-model-note{font-size:12.5px;color:var(--ig-ink3);}

      /* TR Flow specific */
      .ig-flow-sum{display:flex;align-items:center;flex-wrap:wrap;gap:5px;font-size:14.8px;line-height:1.52;padding:2px 0;}
      .ig-flow-sum-a{font-weight:700;color:var(--ig-ink);}
      .ig-flow-sum-c{font-weight:700;color:var(--ig-gra);}
      .ig-flow-arw{color:var(--ig-tr);font-weight:800;margin:0 3px;}
      .ig-flow-box{display:block;width:fit-content;max-width:100%;background:var(--ig-sub);border:1.5px solid var(--ig-bd2);border-radius:0;padding:8px 12px;color:var(--ig-ink);font-size:13.8px;line-height:1.62;}
      .ig-vtip{display:flex;flex-direction:column;gap:6px;margin-top:2px;}
      .ig-vtip-list{display:flex;flex-wrap:wrap;gap:6px;}
      .ig-vtip-chip{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12.8px;font-weight:600;color:var(--ig-cc);background:var(--ig-cc-bg);padding:2px 7px;border-radius:3px;}

      /* Single crisp border textarea */
      .ig-ta{width:100%;padding:10px 12px;border-radius:9px;border:1.5px solid var(--ig-bd2);background:var(--ig-sub);color:var(--ig-ink);font-size:14.2px;line-height:1.52;resize:none;font-family:inherit;outline:none;transition:border-color 140ms var(--ig-ease),background-color 140ms var(--ig-ease);}
      .ig-ta:focus{border-color:var(--ig-acc)!important;background:var(--ig-bg);outline:none!important;box-shadow:none!important;}
      .ig-pop-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;}
      .ig-hint-btn{border:none;background:none;padding:3px 0;font-size:13px;font-weight:600;color:var(--ig-ink3);text-decoration:underline;text-underline-offset:3px;text-decoration-color:var(--ig-bd2);}
      .ig-hint-btn:hover{color:var(--ig-ink);text-decoration-color:var(--ig-ink);}
      .ig-pop-err{font-size:12.2px;color:var(--ig-gra);font-weight:600;}

      /* 5. Distilled 2x2 Rubric Matrix (Tab #4) */
      .ig-rubric-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));}
      @media(max-width:720px){.ig-rubric-grid{grid-template-columns:1fr;}}
      .ig-cell{padding:20px 26px;display:flex;flex-direction:column;gap:13px;border-bottom:1px solid var(--ig-bd);}
      .ig-cell:nth-child(odd){border-right:1px solid var(--ig-bd);}
      .ig-cell:nth-last-child(-n+2){border-bottom:none;}
      @media(max-width:720px){.ig-cell:nth-child(odd){border-right:none;}.ig-cell:nth-last-child(2){border-bottom:1px solid var(--ig-bd);}}
      .ig-cell-top{display:flex;align-items:center;justify-content:space-between;gap:10px;}
      .ig-tag{font-size:12px;font-weight:700;padding:2px 8px;border-radius:5px;letter-spacing:.03em;flex-shrink:0;}
      .ig-tag-TR,.ig-tag-TA,.ig-tag-PR{background:var(--ig-tr-bg);color:var(--ig-tr);}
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
      .ig-cell-foot{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding-top:10px;border-top:1px solid var(--ig-bd);font-size:13.2px;line-height:1.5;color:var(--ig-ink2);}
      .ig-cell-foot strong{color:var(--ig-ink);}
      .ig-jump{flex-shrink:0;border:1px solid var(--ig-bd2);background:transparent;color:var(--ig-ink);font-size:12.5px;font-weight:600;padding:5px 10px;border-radius:7px;}

      .ig-loading{display:flex;align-items:center;gap:10px;padding:14px 16px;border-radius:14px;background:var(--surface-panel,#f6f3ec);border:1px dashed var(--accent,#386140);font-size:14px;font-weight:600;color:var(--accent,#386140);}
      .ig-spin{width:16px;height:16px;border-radius:50%;border:2.4px solid color-mix(in srgb,var(--accent,#386140) 25%,transparent);border-top-color:var(--accent,#386140);animation:igSpin .8s linear infinite;flex-shrink:0;}
      @keyframes igSpin{to{transform:rotate(360deg);}}
      @media(prefers-reduced-motion:reduce){.ig-pop,.ig-pop[data-placement="top"]{animation:igPopFade 120ms ease-out both;}.ig-btn:active{transform:none;}}
    `;
    document.head.appendChild(style);
  }

  function catColor(cat) {
    const k = String(cat || 'GRA').toUpperCase();
    if (k === 'GRA') return 'var(--ig-gra)';
    if (k === 'LR') return 'var(--ig-lr)';
    if (k === 'CC' || k === 'FC') return 'var(--ig-cc)';
    if (k === 'GOOD') return 'var(--ig-acc)';
    return 'var(--ig-tr)';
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

  function buildItems(report) {
    const rawText = getDisplayText(report);
    const lowText = rawText.toLowerCase();
    const items = [];
    const used = [];
    const overlaps = (s, e) => used.some((r) => !(e <= r.s || s >= r.e));
    const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    const matchSpan = (original) => {
      const needle = String(original || '').trim();
      if (needle.length < 2) return null;
      let start = -1;
      let end = -1;
      if (rawText) {
        const idx = lowText.indexOf(needle.toLowerCase());
        if (idx >= 0 && !overlaps(idx, idx + needle.length)) {
          start = idx;
          end = idx + needle.length;
          used.push({ s: start, e: end });
        } else if (/\s/.test(needle)) {
          try {
            const flexRe = new RegExp(escRe(needle).replace(/\s+/g, '\\s+'), 'gi');
            let fm;
            while ((fm = flexRe.exec(rawText)) !== null) {
              const s = fm.index;
              const e = s + fm[0].length;
              if (!overlaps(s, e)) {
                start = s;
                end = e;
                used.push({ s, e });
                break;
              }
            }
          } catch (_) {}
        }
      }
      return {
        start,
        end,
        matchedOriginal: start >= 0 ? rawText.slice(start, end) : needle,
      };
    };

    const pushMatched = (spec, span) => {
      items.push({
        ...spec,
        id: items.length + 1,
        start: span.start,
        end: span.end,
        matchedOriginal: span.matchedOriginal,
      });
    };

    const pushItem = (spec) => {
      const span = matchSpan(spec.original);
      if (span) pushMatched(spec, span);
    };

    // STAGE 1: Collect & match, then sort by exact reading order (top-to-bottom 1 -> 2 -> 3...)
    const stage1Pending = [];
    const queueStage1 = (spec) => {
      const span = matchSpan(spec.original);
      if (!span) return;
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

    // STAGE 2: Nâng cấp 7.5+
    (report?.upgrades || []).forEach((u) => {
      const cat = String(u?.category || 'LR').toUpperCase();
      const qLines = Array.isArray(u?.questionLines) && u.questionLines.length
        ? u.questionLines
        : [`\`${u.original}\` đúng cơ bản nhưng còn phổ thông.`, 'Nâng cấp bằng cách diễn đạt tự nhiên, sắc hơn thế nào?'];
      const rLines = Array.isArray(u?.ruleLines) && u.ruleLines.length
        ? u.ruleLines
        : [u.noteVi || u.hintVi || 'Thay cụm phổ thông bằng **Collocation** tự nhiên hơn.'];
      pushItem({
        stage: 2,
        category: cat,
        kind: 'lang',
        titleVi: u.titleVi || (cat === 'LR' ? 'Nâng cấp từ vựng' : 'Nâng cấp cấu trúc'),
        original: u.original,
        questionLines: qLines,
        ruleLines: rLines,
        formula: String(u?.formula || '').trim(),
        model: u.upgraded || '',
        issueVi: u.noteVi || qLines[0] || '',
      });
    });

    // STRENGTHS
    (report?.strengths || []).forEach((st) => {
      pushItem({
        stage: 0,
        category: 'GOOD',
        kind: 'lang',
        titleVi: st.titleVi || 'Điểm sáng',
        original: st.original,
        questionLines: [st.noteVi || 'Cách diễn đạt tốt, giữ nguyên khi hoàn thiện Bản 2.'],
        ruleLines: [],
        formula: '',
        model: '',
        issueVi: st.noteVi || 'Điểm sáng trong bài.',
        isGood: true,
      });
    });

    return items;
  }

  function rebuildRepairedText(st) {
    const raw = getDisplayText(st.report);
    if (!raw) return '';
    const spans = st.items
      .filter((it) => !it.isGood && st.repaired[it.id] && it.start >= 0 && st.fixes[it.id])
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

  function renderFilterBar(st) {
    if (st.stage !== 1) return '';
    const rep = st.report || {};
    const isSpeaking = rep.skill === 'speaking';
    const isTask1 = rep.mode === 'task1';
    const isTask2 = !isSpeaking && !isTask1;
    const s1 = st.items.filter((x) => !x.isGood && x.stage === 1);
    if (!s1.length && !isTask2) return '';

    const countOf = (f) => s1.filter((x) => matchesCatFilter(x, f)).length;
    const nLogic = countOf('LOGIC');
    const nTA = countOf('TA');
    const nGRA = countOf('GRA');
    const nLR = countOf('LR');
    const nPR = countOf('PR');

    const pills = [{ key: 'ALL', label: 'Tất cả', count: s1.length, dot: '' }];
    if (isTask2) {
      pills.push({ key: 'LOGIC', label: 'Logic & Ý', count: nLogic, dot: 'var(--ig-tr)' });
    } else if (isTask1) {
      if (nTA > 0) pills.push({ key: 'TA', label: 'Số liệu & Overview', count: nTA, dot: 'var(--ig-tr)' });
      if (nLogic > 0) pills.push({ key: 'LOGIC', label: 'Mạch văn', count: nLogic, dot: 'var(--ig-cc)' });
    } else if (isSpeaking) {
      if (nPR > 0) pills.push({ key: 'PR', label: 'Phát âm', count: nPR, dot: 'var(--ig-tr)' });
      if (nLogic > 0) pills.push({ key: 'LOGIC', label: 'Độ trôi chảy', count: nLogic, dot: 'var(--ig-cc)' });
    }
    if (nGRA > 0) pills.push({ key: 'GRA', label: isSpeaking ? 'Ngữ pháp' : 'Ngữ pháp & Dấu câu', count: nGRA, dot: 'var(--ig-gra)' });
    if (nLR > 0) pills.push({ key: 'LR', label: 'Từ vựng', count: nLR, dot: 'var(--ig-lr)' });

    if (pills.length <= 1) return '';

    const active = st.catFilter || 'ALL';
    const activeCount = countOf(active);
    const emptyNote = active === 'LOGIC' && activeCount === 0 && isTask2
      ? `<div class="ig-filter-empty">Bài viết không có lỗi nhảy cóc logic A → C nổi bật ở câu cụ thể — xem thêm nhận xét tiến triển ý trong bảng 4 tiêu chí bên dưới, hoặc chọn các nhóm lỗi còn lại để sửa.</div>`
      : '';

    return `
      <div class="ig-filters" role="group" aria-label="Lọc loại lỗi">
        ${pills.map((p) => `
          <button type="button" class="ig-btn ig-filter ${active === p.key ? 'on' : ''} ${p.count === 0 && p.key !== 'ALL' ? 'is-zero' : ''}" onclick="window.IeltsCoachUI._ui.setCatFilter('${st.rid}','${p.key}')">
            ${p.dot && active !== p.key ? `<span class="ig-filter-dot" style="background:${p.dot};"></span>` : ''}
            <span>${esc(p.label)} (${p.count})</span>
          </button>
        `).join('')}
      </div>
      ${emptyNote}
    `;
  }

  function renderUpgradeCards(st) {
    const s2 = st.items.filter((x) => !x.isGood && x.stage === 2);
    if (!s2.length) {
      return `
        <div class="ig-up-wrap">
          <div class="ig-up-empty">Vốn từ & cấu trúc câu của bài đã khá tự nhiên — chưa có cụm phổ thông cần nâng cấp thêm.</div>
        </div>
      `;
    }

    return `
      <div class="ig-up-wrap">
        <div class="ig-up-intro">
          Các cụm dưới đây <strong>đúng ngữ pháp rồi</strong>, nhưng đang ở mức phổ thông (Band 5.5–6.5). Bấm <strong>Áp dụng vào Bản 2</strong> để chọn những nâng cấp em muốn đưa vào bài viết lại.
        </div>
        <div class="ig-up-list">
          ${s2.map((it) => {
            const applied = Boolean(st.repaired[it.id]);
            const shownNew = (applied && st.fixes[it.id]) ? String(st.fixes[it.id]).trim() : (it.model || '');
            const customOpen = Boolean(st.customUpOpen[it.id]);
            const customDraft = st.customUpDraft[it.id] != null ? st.customUpDraft[it.id] : (applied && st.fixes[it.id] ? st.fixes[it.id] : '');
            return `
              <article class="ig-up-card ${applied ? 'applied' : ''}" data-upgrade-id="${it.id}">
                <div class="ig-up-head">
                  <div class="ig-up-head-l">
                    <span class="ig-tag ig-tag-${esc(it.category)}">${esc(it.category)}</span>
                    <span class="ig-up-title">${esc(it.titleVi)}</span>
                  </div>
                  ${applied ? `<span class="ig-up-badge">${SVG.check} Đã đưa vào Bản 2</span>` : ''}
                </div>
                <div class="ig-up-diff">
                  <div class="ig-up-box">
                    <span class="ig-up-lbl">Em viết (đã đúng)</span>
                    <span class="ig-up-txt">"${esc(it.original)}"</span>
                  </div>
                  <div class="ig-up-arw" aria-hidden="true">→</div>
                  <div class="ig-up-box is-new">
                    <span class="ig-up-lbl">${applied && shownNew !== it.model ? 'Cách nâng cấp của em' : 'Gợi ý Band 7.5+'}</span>
                    <span class="ig-up-txt">"${esc(shownNew)}"</span>
                  </div>
                </div>
                ${(it.issueVi || it.formula) ? `
                  <div class="ig-up-note">
                    ${it.issueVi ? `<div>${fmtRich(it.issueVi, st.rid, st.activeTerm)}</div>` : ''}
                    ${it.formula ? `<span class="ig-up-formula">${esc(it.formula)}</span>` : ''}
                  </div>
                ` : ''}
                <div class="ig-up-foot">
                  <button type="button" class="ig-btn ig-up-apply ${applied ? 'on' : ''}" onclick="window.IeltsCoachUI._ui.toggleUpgrade('${st.rid}',${it.id})">
                    ${applied ? `${SVG.check}<span>Đã áp dụng · Bỏ chọn</span>` : '<span>+ Áp dụng vào Bản 2</span>'}
                  </button>
                  <button type="button" class="ig-btn ig-up-custom-btn" onclick="window.IeltsCoachUI._ui.toggleCustomUpgrade('${st.rid}',${it.id})">
                    ${customOpen ? 'Đóng ô tự viết' : 'Tự viết cách khác'}
                  </button>
                </div>
                ${customOpen ? `
                  <div class="ig-up-custom-row">
                    <input type="text" class="ig-up-input" value="${esc(customDraft)}" placeholder="Gõ cụm nâng cấp của em..." oninput="window.IeltsCoachUI._ui.draftCustomUpgrade('${st.rid}',${it.id},this.value)" onkeydown="if(event.key==='Enter'){event.preventDefault();window.IeltsCoachUI._ui.saveCustomUpgrade('${st.rid}',${it.id});}">
                    <button type="button" class="ig-btn ig-cta" onclick="window.IeltsCoachUI._ui.saveCustomUpgrade('${st.rid}',${it.id})">Lưu vào Bản 2</button>
                  </div>
                ` : ''}
              </article>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  function renderSideCompare(st, s1, s2, d1, d2) {
    const raw = getDisplayText(st.report);
    const v2 = st.v2Report;
    const totalDone = d1 + d2;
    const spans = st.items
      .filter((it) => !it.isGood && st.repaired[it.id] && it.start >= 0 && String(st.fixes[it.id] || '').trim())
      .sort((a, b) => a.start - b.start);

    let v1Html = '';
    let v2Html = '';
    let cur = 0;
    for (const sp of spans) {
      if (sp.start < cur) continue;
      if (sp.start > cur) {
        const plain = esc(raw.slice(cur, sp.start));
        v1Html += plain;
        v2Html += plain;
      }
      const orig = raw.slice(sp.start, sp.end);
      const next = String(st.fixes[sp.id]).trim();
      v1Html += `<span class="ig-v1-del" title="${esc(sp.stage === 2 ? 'Đã nâng cấp' : 'Đã sửa lỗi')}">${esc(orig)}</span>`;
      v2Html += `<span class="ig-v2-add ${sp.stage === 2 ? 'is-up' : ''}" title="${esc(sp.stage === 2 ? 'Nâng cấp 7.5+' : 'Đã sửa lỗi')}">${esc(next)}</span>`;
      cur = sp.end;
    }
    if (cur < raw.length) {
      const tail = esc(raw.slice(cur));
      v1Html += tail;
      v2Html += tail;
    }

    const barHtml = `
      <div class="ig-cmp-bar">
        <span>Đã sửa <strong>${d1}/${s1.length}</strong> lỗi · Đã áp dụng <strong>${d2}/${s2.length}</strong> nâng cấp</span>
        ${totalDone >= 1 && !v2 ? `
          <button type="button" class="ig-btn ig-cta" ${st.regrading ? 'disabled' : ''} onclick="window.IeltsCoachUI._ui.regradeV2('${st.rid}')">
            ${st.regrading ? 'Đang nghiệm thu Bản 2...' : 'Chấm lại Bản 2 & So điểm'}
          </button>
        ` : ''}
      </div>
      ${totalDone === 0 ? `
        <div class="ig-cmp-empty">
          Chưa có thay đổi nào — hãy sửa ít nhất 1 lỗi ở mục <strong>1. Sửa lỗi</strong> hoặc bấm <strong>Áp dụng vào Bản 2</strong> ở mục <strong>2. Nâng cấp 7.5+</strong> để xem so sánh và chấm lại điểm.
        </div>
      ` : ''}
    `;

    if (st.compareMode === 'inline') {
      let inl = '';
      let c2 = 0;
      for (const sp of spans) {
        if (sp.start < c2) continue;
        if (sp.start > c2) inl += esc(raw.slice(c2, sp.start));
        const orig = raw.slice(sp.start, sp.end);
        const next = String(st.fixes[sp.id]).trim();
        inl += `<span class="ig-diff-old">${esc(orig)}</span><span class="ig-v2-add ${sp.stage === 2 ? 'is-up' : ''}">${esc(next)}</span>`;
        c2 = sp.end;
      }
      if (c2 < raw.length) inl += esc(raw.slice(c2));
      return `${barHtml}<div class="ig-paper">${inl}</div>`;
    }

    return `
      ${barHtml}
      <div class="ig-cmp-grid">
        <div class="ig-cmp-col">
          <div class="ig-cmp-lbl">Bài gốc (V1)</div>
          <div class="ig-cmp-body">${v1Html}</div>
        </div>
        <div class="ig-cmp-col is-new">
          <div class="ig-cmp-lbl">Bài sau khi sửa (V2)</div>
          <div class="ig-cmp-body">${v2Html}</div>
        </div>
      </div>
    `;
  }

  function renderPaper(st, s1, s2, d1, d2) {
    if (st.stage === 2) return renderUpgradeCards(st);
    if (st.stage === 3) return renderSideCompare(st, s1, s2, d1, d2);

    const raw = getDisplayText(st.report);
    const isSpeaking = st.report?.skill === 'speaking';
    const stamps = Array.isArray(st.report?.telemetry?.wordStamps) ? st.report.telemetry.wordStamps : [];

    if (isSpeaking && stamps.length >= 3) {
      return `${renderFilterBar(st)}<div class="ig-paper">${renderSpeakingTokens(st)}</div>`;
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
    return `${renderFilterBar(st)}<div class="ig-paper">${out}</div>`;
  }

  function renderUnmatched(st) {
    if (st.stage !== 1) return '';
    const activeFilter = st.catFilter || 'ALL';
    const list = st.items.filter((it) => !it.isGood && it.start < 0 && it.stage === 1 && matchesCatFilter(it, activeFilter));
    if (!list.length) return '';
    return `
      <div class="ig-unmatched">
        ${list.map((it) => {
          const fx = Boolean(st.repaired[it.id]);
          return `
            <button type="button" class="ig-btn ig-unm-btn${fx ? ' done' : ''}" onclick="window.IeltsCoachUI._ui.open('${st.rid}',${it.id},event)">
              <span><span class="ig-tag ig-tag-${esc(it.category)}" style="margin-right:7px;">(${it.id}) ${esc(it.category)}</span>"${esc(it.original)}"</span>
              <strong style="color:${fx ? 'var(--ig-acc)' : 'var(--ig-ink)'};">${fx ? 'Đã sửa' : 'Sửa ›'}</strong>
            </button>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderPopover(st) {
    if (!st.openId || st.stage !== 1) return '';
    const it = st.items.find((x) => x.id === st.openId);
    if (!it) return '';
    const activeFilter = st.catFilter || 'ALL';
    const stageList = st.items.filter((x) => !x.isGood && x.stage === 1 && matchesCatFilter(x, activeFilter));
    const idx = stageList.findIndex((x) => x.id === it.id);
    const lvl = st.hintLvl[it.id] || 0;
    const isFlow = it.kind === 'flow';
    const hasT3 = Boolean(String(it.model || '').trim());
    const hintBtn = isFlow
      ? (lvl === 0 ? 'Xem gợi ý' : (lvl === 1 && hasT3 ? 'Xem Sample' : ''))
      : (lvl === 0 ? 'Xem quy tắc' : (lvl === 1 && hasT3 ? 'Xem Sample' : ''));
    const curVal = st.fixes[it.id] != null ? st.fixes[it.id] : '';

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
            ${(it.questionLines || []).map((ln) => `<div class="ig-diag-q">${fmtRich(ln, st.rid, st.activeTerm)}</div>`).join('')}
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
                ? `<div class="ig-diag-q">${fmtRich(ln, st.rid, st.activeTerm)}</div>`
                : `<div class="ig-diag-arrow"><span class="arw">→</span>${fmtRich(ln.replace(/^\s*→\s*/, ''), st.rid, st.activeTerm)}</div>`
            )).join('')}
          </div>

          ${!it.isGood && lvl >= 1 ? `
            <div class="ig-cues">
              <div class="ig-cue">
                <span class="ig-sec-lbl is-rule">Quy tắc:</span>
                <div class="ig-rule-lines">
                  ${(it.ruleLines || []).map((ln) => `<div>${fmtRich(ln, st.rid, st.activeTerm)}</div>`).join('')}
                </div>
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
    const opts = st.opts || {};
    const tel = rep.telemetry || {};
    const order = rep.skill === 'speaking' ? ['fc', 'lr', 'gra', 'pr'] : ['tr', 'cc', 'lr', 'gra'];
    const v2 = st.v2Report;
    const band = v2?.overall != null ? v2.overall : (rep.overall ?? rep.overallBand ?? 5.0);
    const delta = v2 && rep.overall != null ? Number((v2.overall - rep.overall).toFixed(1)) : 0;

    const meta = rep.skill === 'speaking'
      ? [
          `${tel.wpm || 0} WPM`,
          rep.deepPronunciation?.finalConsonantScore != null ? `Âm cuối ${rep.deepPronunciation.finalConsonantScore}/100` : '',
          tel.pitchVarianceSemitones ? `Ngữ điệu ${tel.pitchVarianceSemitones} st` : '',
        ].filter(Boolean).join(' · ')
      : `${tel.wordCount || 0} từ · ${tel.paragraphCount || 0} đoạn · ${tel.sentenceCount || 0} câu`;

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

    const critBands = order.map((k) => {
      const c = rep.criteria?.[k] || {};
      const v2c = v2?.criteria?.[k];
      const b = v2c?.band != null ? v2c.band : c.band;
      return b != null ? Number(b) : null;
    }).filter((b) => Number.isFinite(b));
    const minBand = critBands.length ? Math.min(...critBands) : null;

    const activeCaps = v2 ? (Array.isArray(v2.capsApplied) ? v2.capsApplied : []) : (Array.isArray(rep.capsApplied) ? rep.capsApplied : []);
    const activeBlocker = v2 ? (v2.nextBandBlockerVi || v2.overallCommentVi || '') : (rep.nextBandBlockerVi || rep.overallCommentVi || '');

    return `
      <div class="ig-head">
        <div class="ig-head-main">
          <h3 class="ig-title">${esc(opts.title || (rep.skill === 'speaking' ? 'Báo cáo chấm IELTS Speaking' : 'Báo cáo chấm IELTS Writing'))}</h3>
          <div class="ig-meta">${esc(meta)}</div>
          ${activeBlocker ? `<div class="ig-blocker">${(v2 ? v2.nextBandBlockerVi : rep.nextBandBlockerVi) ? '<strong>Điểm nghẽn #1:</strong> ' : ''}${esc(activeBlocker)}</div>` : ''}
          ${activeCaps.length ? `<div class="ig-caps">${activeCaps.map((c) => `<div>• ${esc(c)}</div>`).join('')}</div>` : ''}
        </div>
        <div class="ig-score-block">
          <div class="ig-band-row">
            <span class="ig-band-val ig-tabnum ${bandTone(band)}">${Number(band).toFixed(1)}</span>
            ${v2 && delta !== 0 ? `<span class="ig-band-delta ig-tabnum">${delta > 0 ? `+${delta.toFixed(1)}` : delta.toFixed(1)}</span>` : ''}
          </div>
          <div class="ig-crit-chips ig-tabnum">
            ${order.map((k) => {
              const c = rep.criteria?.[k] || {};
              const v2c = v2?.criteria?.[k];
              const b = v2c?.band != null ? v2c.band : c.band;
              const short = c.short || k.toUpperCase();
              const isWeak = minBand != null && b != null && Number(b) <= minBand && minBand < 7;
              return `<button type="button" class="ig-btn ig-crit-chip ${isWeak ? 'is-weak' : ''}" onclick="window.IeltsCoachUI._ui.focusCriterion('${st.rid}','${esc(short)}')" title="Bấm để soi lỗi hoặc xem nhận xét ${esc(short)}">${esc(short)} <strong>${b == null ? '—' : b}</strong></button>`;
            }).join('')}
          </div>
        </div>
      </div>

      <div id="ig-paper-${st.rid}" class="ig-paper-wrap">
        <div class="ig-bar">
          <div class="ig-bar-left">
            <span class="ig-sticky-band ig-tabnum ${bandTone(band)}">Band ${Number(band).toFixed(1)}${v2 && delta > 0 ? ` (+${delta.toFixed(1)})` : ''}</span>
            <div class="ig-steps" role="tablist" aria-label="Chế độ xem và tự sửa bài">
              ${hasPaper ? `
                <button type="button" id="ig-tab-${st.rid}-1" role="tab" aria-selected="${activeStage === 1 ? 'true' : 'false'}" class="ig-btn ig-step ${activeStage === 1 ? 'on' : (ok1 ? 'done' : '')}" onclick="window.IeltsCoachUI._ui.setStage('${st.rid}',1)">
                  ${ok1 ? SVG.check : ''}<span>1. Sửa lỗi (${d1}/${s1.length})</span>
                </button>
                <button type="button" id="ig-tab-${st.rid}-2" role="tab" aria-selected="${activeStage === 2 ? 'true' : 'false'}" class="ig-btn ig-step ${activeStage === 2 ? 'on' : (ok2 ? 'done' : '')}" onclick="window.IeltsCoachUI._ui.setStage('${st.rid}',2)">
                  ${ok2 ? SVG.check : ''}<span>2. Nâng cấp 7.5+ (${d2}/${s2.length})</span>
                </button>
                <button type="button" id="ig-tab-${st.rid}-3" role="tab" aria-selected="${activeStage === 3 ? 'true' : 'false'}" class="ig-btn ig-step ${activeStage === 3 ? 'on' : ''}" onclick="window.IeltsCoachUI._ui.setStage('${st.rid}',3)">
                  <span>3. So sánh V1 ↔ V2${totalDone > 0 ? ` (${totalDone})` : ''}</span>
                </button>
              ` : ''}
              <button type="button" id="ig-tab-${st.rid}-4" role="tab" aria-selected="${activeStage === 4 ? 'true' : 'false'}" class="ig-btn ig-step ${activeStage === 4 ? 'on' : ''}" onclick="window.IeltsCoachUI._ui.setStage('${st.rid}',4)">
                <span>4. Bảng 4 tiêu chí</span>
              </button>
            </div>
          </div>

          ${activeStage === 3 && hasPaper ? `
            <div class="ig-seg-switch">
              <button type="button" class="ig-btn ig-seg-btn ${st.compareMode === 'side' ? 'on' : ''}" onclick="window.IeltsCoachUI._ui.setCompare('${st.rid}','side')">2 cột</button>
              <button type="button" class="ig-btn ig-seg-btn ${st.compareMode === 'inline' ? 'on' : ''}" onclick="window.IeltsCoachUI._ui.setCompare('${st.rid}','inline')">Trên 1 cột</button>
            </div>
          ` : (activeStage === 1 && hasPaper && nextS1 ? `
            <button type="button" class="ig-btn ig-step-link" onclick="window.IeltsCoachUI._ui.startStage('${st.rid}')">
              <span>Sửa từ #${nextS1.id}</span>${SVG.arrow}
            </button>
          ` : (activeStage === 2 && hasPaper && totalDone > 0 ? `
            <button type="button" class="ig-btn ig-step-link" onclick="window.IeltsCoachUI._ui.setStage('${st.rid}',3)">
              <span>Xem so sánh V1 ↔ V2</span>${SVG.arrow}
            </button>
          ` : (activeStage === 4 && hasPaper ? `
            <button type="button" class="ig-btn ig-step-link" onclick="window.IeltsCoachUI._ui.setStage('${st.rid}',1)">
              <span>Quay về bài viết</span>${SVG.arrow}
            </button>
          ` : '')))}
        </div>

        ${st.lockNotice ? `<div class="ig-notice">${esc(st.lockNotice)}</div>` : ''}

        ${hasPaper && activeStage !== 4 ? `
          <div role="tabpanel" id="ig-panel-${st.rid}-${activeStage}" aria-labelledby="ig-tab-${st.rid}-${activeStage}">
            ${renderPaper(st, s1, s2, d1, d2)}
            ${renderUnmatched(st)}

            ${v2 ? `
              <div class="ig-v2-banner" style="flex-direction:column;align-items:stretch;gap:8px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                  <div><strong>Nghiệm thu Bản 2:</strong> Band ${Number(rep.overall ?? rep.overallBand ?? 0).toFixed(1)} → <strong>${Number(v2.overall ?? v2.overallBand ?? 0).toFixed(1)}</strong></div>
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

            ${activeStage === 1 ? `
              <div class="ig-paper-foot">
                <div class="ig-dots">
                  <span class="ig-dot"><i style="background:var(--ig-gra);"></i>Ngữ pháp & Dấu câu</span>
                  <span class="ig-dot"><i style="background:var(--ig-tr);"></i>${rep.skill === 'speaking' ? 'Âm cuối' : (rep.mode === 'task1' ? 'Số liệu' : 'Logic')}</span>
                  <span class="ig-dot"><i style="background:var(--ig-lr);"></i>Từ vựng</span>
                </div>
                ${totalDone >= 1 && !v2 ? `
                  <button type="button" class="ig-btn ig-cta" ${st.regrading ? 'disabled' : ''} onclick="window.IeltsCoachUI._ui.regradeV2('${st.rid}')">
                    ${st.regrading ? 'Đang nghiệm thu Bản 2...' : 'Chấm lại Bản 2 & So điểm'}
                  </button>
                ` : (v2 ? `<span style="font-size:12.5px;font-weight:600;color:var(--ig-acc);">Hoàn tất V1 → V2 · Chuyển đề mới để luyện tiếp</span>` : '')}
              </div>
            ` : (v2 ? `
              <div class="ig-paper-foot">
                <span style="font-size:12.5px;font-weight:600;color:var(--ig-acc);">Hoàn tất V1 → V2 · Chuyển đề mới để luyện tiếp</span>
              </div>
            ` : '')}
          </div>
        ` : ''}

        <div role="tabpanel" id="ig-panel-${st.rid}-4" aria-labelledby="ig-tab-${st.rid}-4"${activeStage === 4 ? '' : ' hidden'}>
          <div class="ig-matrix-panel">${renderMatrix(st)}</div>
        </div>

        ${hasPaper ? renderPopover(st) : ''}
      </div>
    `;
  }

  function positionPopover(st) {
    if (typeof document === 'undefined' || !st.openId) return;
    const pop = document.getElementById(`ig-pop-${st.rid}`);
    const wrap = document.getElementById(`ig-paper-${st.rid}`);
    const hl = document.getElementById(`ig-hl-${st.rid}-${st.openId}`);
    if (!pop || !wrap || !hl) return;
    if (typeof window !== 'undefined' && window.innerWidth <= 640) return;
    const wRect = wrap.getBoundingClientRect();
    const hRect = hl.getBoundingClientRect();
    const popW = pop.offsetWidth || 420;
    const popH = pop.offsetHeight || 240;
    const vh = typeof window !== 'undefined' ? (window.innerHeight || 900) : 900;
    const spaceBelow = vh - hRect.bottom;
    const placeTop = spaceBelow < popH + 16 && hRect.top > popH + 24;
    const top = placeTop
      ? Math.max(52, (hRect.top - wRect.top) - popH - 8)
      : Math.max(52, (hRect.bottom - wRect.top) + 8);
    let left = (hRect.left - wRect.left) + (hRect.width / 2) - (popW / 2);
    left = Math.max(14, Math.min(left, Math.max(14, wRect.width - popW - 14)));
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
    host.innerHTML = buildInnerHtml(st);
    if (st.openId && st.stage === 1) {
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
          const hl = document.getElementById(`ig-hl-${rid}-${s1Match.id}`);
          hl?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        }
        return;
      }
      st.stage = 4;
      st.openId = null;
      st.activeTerm = null;
      rerender(rid);
      if (typeof document !== 'undefined') {
        const card = document.getElementById(`ig-rcard-${rid}-${cat}`);
        card?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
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
    setCompare(rid, mode) {
      const st = _STORE[rid];
      if (!st) return;
      st.compareMode = mode === 'inline' ? 'inline' : 'side';
      st.openId = null;
      st.activeTerm = null;
      rerender(rid);
    },
    setSubTab(rid) {
      const st = _STORE[rid];
      if (!st) return;
      rerender(rid);
    },
    toggleUpgrade(rid, itemId) {
      const st = _STORE[rid];
      if (!st) return false;
      const it = st.items.find((x) => x.id === itemId && x.stage === 2);
      if (!it) return false;
      if (st.repaired[itemId]) {
        delete st.repaired[itemId];
      } else {
        if (!String(st.fixes[itemId] || '').trim()) {
          st.fixes[itemId] = String(it.model || '').trim();
        }
        st.repaired[itemId] = true;
      }
      rerender(rid);
      return Boolean(st.repaired[itemId]);
    },
    toggleCustomUpgrade(rid, itemId) {
      const st = _STORE[rid];
      if (!st) return;
      st.customUpOpen[itemId] = !st.customUpOpen[itemId];
      if (st.customUpOpen[itemId] && st.customUpDraft[itemId] == null) {
        st.customUpDraft[itemId] = st.fixes[itemId] || '';
      }
      rerender(rid);
    },
    draftCustomUpgrade(rid, itemId, val) {
      const st = _STORE[rid];
      if (!st) return;
      st.customUpDraft[itemId] = val;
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
      if (it.stage === 2) {
        st.stage = 2;
        st.openId = null;
        rerender(rid);
        return true;
      }
      st.stage = 1;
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
      const f = st.catFilter || 'ALL';
      const list = st.items.filter((x) => !x.isGood && x.stage === 1 && matchesCatFilter(x, f));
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
    toggleHint(rid, itemId) {
      return _ui.moreHint(rid, itemId);
    },
    save(rid, itemId) {
      const st = _STORE[rid];
      if (!st) return false;
      const item = st.items.find((x) => x.id === itemId);
      if (!item || item.isGood) return false;
      const val = String(st.fixes[itemId] || '').trim();
      if (val.length < 2) {
        st.popErr = 'Gõ bản sửa trước khi lưu.';
        rerender(rid);
        return false;
      }
      st.popErr = '';
      st.activeTerm = null;
      st.repaired[itemId] = true;

      if (item.stage === 1) {
        const f = st.catFilter || 'ALL';
        const rem = st.items.find((x) => !x.isGood && x.stage === 1 && matchesCatFilter(x, f) && !st.repaired[x.id]);
        st.openId = rem ? rem.id : null;
      } else {
        st.openId = null;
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
      const s2Target = st.items.find((x) => !x.isGood && x.stage === 2 && x.category === short);
      if (typeof document !== 'undefined') {
        const el = document.getElementById(`ig-paper-${rid}`);
        if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      if (s1Target) {
        st.stage = 1;
        st.catFilter = 'ALL';
        _ui.open(rid, s1Target.id);
      } else if (s2Target) {
        st.stage = 2;
        st.openId = null;
        rerender(rid);
      }
    },
    async regradeV2(rid) {
      const st = _STORE[rid];
      if (!st || st.regrading || st.v2Report || !global.IeltsGrader) return;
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
            prompt: ctx.prompt || '',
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
        st.lockNotice = `Không chấm lại được Bản 2: ${err?.message || 'lỗi kết nối'}`;
      } finally {
        st.regrading = false;
        rerender(rid);
      }
    },
  };

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function' && !global.__igV5DocBound) {
    global.__igV5DocBound = true;
    document.addEventListener('click', (e) => {
      if (e.target && e.target.closest && (e.target.closest('.ig-pop') || e.target.closest('.ig-hl'))) return;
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

    const st = {
      rid,
      report,
      opts,
      items,
      stage: hasPaper ? (hasS1 ? 1 : (hasS2 ? 2 : 3)) : 4,
      catFilter: 'ALL',
      compareMode: 'side',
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

    return `<div id="${rid}" class="ig-report">${buildInnerHtml(st)}</div>`;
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
