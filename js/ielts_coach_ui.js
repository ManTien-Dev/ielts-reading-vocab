/**
 * Totoro IELTS Master — V10 Visual Intelligence Studio (`js/ielts_coach_ui.js`)
 *
 * Pure UI / presentation & guided self-repair layer (zero grading-math changes).
 * Features:
 *   - Luminous Alabaster (#FFFFFF on #F1F4F2) + Botanical Emerald (#1B6B46) + Dark Mode
 *   - Smooth 60fps continuous zoom (55%..100%, Default 75%, 100% = Full Edge-to-Edge) via:
 *       (1) Left/Right sheet edge drag (`ew-resize`, dblclick -> 75%)
 *       (2) Topbar slim slider + `−` / `75%` / `+` buttons
 *       (3) `Ctrl + Mouse Wheel`
 *   - Single merged Prompt & Task 1 Chart toggle (`Thu gọn đề` <-> `Hiện đề & biểu đồ`, open by default on Task 1)
 *   - Enlarged SVG Semicircular Band Arc + 4-Axis Radar vs Target + 3 Telemetry Micro-Charts
 *   - 3 clean tabs:
 *       1) `1. Sửa lỗi`: inline highlights (no numbers on green strengths) + Notion × Grammarly floating popover
 *          anchored below sentence (`Gợi ý · Quy tắc/Mạch ý · Sample` switcher + integrated composer + pocket
 *          click-anchored Grammar Dictionary) + full 4-Criterion Examiner Matrix right below the essay
 *       2) `2. Nâng cấp`: inline 5-pillar upgrades on `Bài Fixed` (`Hướng dẫn · Gợi ý 7.5+`)
 *       3) `3. So sánh`: clean top prompt + `Tô chỗ đổi` (no chart toggle) + 2-column 50/50 LCS word-diff & Re-grade
 */
(function (global) {
  'use strict';

  const _STORE = Object.create(null);
  let _SEQ = 0;

  const MIN_PCT = 50;
  const MAX_PCT = 150;
  const DEF_PCT = 100;
  const BASE_SHEET_PX = 928;
  const ZOOM_STORAGE_KEY = 'totoro_ig_pct_v15';
  const pctToScale = (p) => Number((p / 100).toFixed(4));

  const SVG = {
    check: '<svg class="ig-ico-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
    close: '<svg class="ig-ico-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
    arrow: '<svg class="ig-ico-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>',
    prev: '<svg class="ig-ico-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>',
    chevR: '<svg class="ig-ico-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>',
    chevU: '<svg class="ig-ico-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m18 15-6-6-6 6"/></svg>',
    chevD: '<svg class="ig-ico-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
    minus: '<svg class="ig-ico-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"/></svg>',
    plus: '<svg class="ig-ico-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14"/><path d="M5 12h14"/></svg>',
    chart: '<svg class="ig-ico-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/></svg>',
    arrowUp: '<svg class="ig-ico-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 7-7 7 7"/><path d="M12 19V5"/></svg>',
  };

  /* Compact Pocket Grammar Dictionary (pops right above clicked term, 0 cost) */
  const TERMS = {
    'Countable': {
      viTitle: 'Danh từ đếm được',
      def: 'Danh từ có thể đếm bằng số (1, 2, 3...) với đủ dạng số ít và số nhiều. Số ít không đứng một mình.',
      formula: 'Số ít: a/an/the + N · Số nhiều: N-s/es',
      bad: '<b class="w-bad">Student</b> should learn more.',
      good: '<b class="w-good">Students</b> should learn more.',
    },
    'Countable noun': {
      viTitle: 'Danh từ đếm được',
      def: 'Danh từ có thể đếm bằng số (1, 2, 3...) với đủ dạng số ít và số nhiều. Số ít không đứng một mình.',
      formula: 'Số ít: a/an/the + N · Số nhiều: N-s/es',
      bad: '<b class="w-bad">Student</b> should learn more.',
      good: '<b class="w-good">Students</b> should learn more.',
    },
    'Uncountable': {
      viTitle: 'Danh từ không đếm được',
      def: 'Danh từ chỉ khái niệm/chất liệu không đếm từng đơn vị (information, advice, technology, water). Không dùng a/an, không thêm -s.',
      formula: 'Uncountable N + V (số ít)',
      bad: 'many <b class="w-bad">informations</b>',
      good: 'a great deal of <b class="w-good">information</b>',
    },
    'Uncountable noun': {
      viTitle: 'Danh từ không đếm được',
      def: 'Danh từ chỉ khái niệm/chất liệu không đếm từng đơn vị (information, advice, technology). Không dùng a/an, không thêm -s.',
      formula: 'Uncountable N + V (số ít)',
      bad: 'many <b class="w-bad">informations</b>',
      good: 'a great deal of <b class="w-good">information</b>',
    },
    'Singular countable noun': {
      viTitle: 'Danh từ đếm được số ít',
      def: 'Danh từ đếm được ở dạng số ít — luôn cần mạo từ (a, an, the) hoặc từ hạn định đứng trước.',
      formula: 'a / an / the / this + Singular N',
      bad: 'play <b class="w-bad">important role</b>',
      good: 'play <b class="w-good">an important role</b>',
    },
    'Plural noun': {
      viTitle: 'Danh từ số nhiều',
      def: 'Dạng số nhiều của danh từ đếm được (từ 2 đối tượng trở lên), thêm -s/-es sau số đếm > 1 hoặc many/several/different.',
      formula: 'Số đếm (>1) / many / several + N-s/es',
      bad: 'four different <b class="w-bad">kind</b> of jobs',
      good: 'four different <b class="w-good">kinds</b> of jobs',
    },
    'Article': {
      viTitle: 'Mạo từ (a / an / the)',
      def: 'Từ đứng trước danh từ để xác định tính cụ thể. So sánh nhất luôn bắt buộc có "the".',
      formula: 'the + so sánh nhất (the lowest / the highest)',
      bad: 'Healthcare <b class="w-bad">is lowest number</b>',
      good: 'Healthcare <b class="w-good">had the lowest figure</b>',
    },
    'Collocation': {
      viTitle: 'Cụm từ cố định học thuật',
      def: 'Cặp từ đi liền tự nhiên theo thói quen bản xứ (Tính từ + Danh từ, Động từ + Trạng từ) giúp nâng điểm LR.',
      formula: 'Adj + Noun · Verb + Adverb',
      bad: '<b class="w-bad">big gap</b> / <b class="w-bad">great rise</b>',
      good: '<b class="w-good">substantial gap</b> / <b class="w-good">steady rise</b>',
    },
    'Academic collocation': {
      viTitle: 'Cụm từ cố định học thuật',
      def: 'Cặp từ đi liền tự nhiên trong văn học thuật IELTS (play a pivotal role, pose a threat).',
      formula: 'Verb + Adj + Noun học thuật',
      bad: '<b class="w-bad">do a big impact</b>',
      good: '<b class="w-good">have a profound impact</b>',
    },
    'Final sound': {
      viTitle: 'Âm cuối của từ',
      def: 'Phụ âm cuối (/s/, /z/, /t/, /d/, /k/...) giúp người nghe phân biệt thì quá khứ và số ít/số nhiều.',
      formula: 'Bật rõ âm cuối trước khi nối sang từ sau',
      bad: 'worked → nghe thành <b class="w-bad">work</b>',
      good: 'worked → bật rõ <b class="w-good">/wɜːkt/</b>',
    },
    'Overgeneralization': {
      viTitle: 'Khẳng định quá tuyệt đối',
      def: 'Dùng từ tuyệt đối (always, everyone, immediately) thiếu rào đón học thuật (hedging).',
      formula: 'tend to / may / often + V',
      bad: 'Online learning <b class="w-bad">always</b> raises grades.',
      good: 'Online learning <b class="w-good">can help</b> raise grades.',
    },
    'Comma splice': {
      viTitle: 'Lỗi nối 2 mệnh đề bằng dấu phẩy',
      def: 'Hai câu hoàn chỉnh không được nối chỉ bằng dấu phẩy — cần tách chấm, dùng chấm phẩy hoặc thêm liên từ.',
      formula: 'S1 + V1, + and/but/so + S2 + V2',
      bad: 'It rose<b class="w-bad">,</b> the other fell.',
      good: 'It rose<b class="w-good">, whereas</b> the other fell.',
    },
    'Passive voice': {
      viTitle: 'Thể bị động',
      def: 'Dùng khi chủ ngữ chịu tác động hoặc cần văn phong khách quan trong học thuật.',
      formula: 'S + be (chia thì) + V3/ed',
      bad: 'Water <b class="w-bad">should provide</b> free.',
      good: 'Water <b class="w-good">should be provided</b> free.',
    },
    'Relative clause': {
      viTitle: 'Mệnh đề quan hệ',
      def: 'Mệnh đề bắt đầu bằng which, who, that... giúp nối 2 vế câu mượt mà và tránh lỗi gãy câu.',
      formula: 'Mệnh đề chính, + which + V (số ít)',
      bad: 'Water is dirty<b class="w-bad">. Can be</b> fatal.',
      good: 'Water is dirty<b class="w-good">, which can be</b> fatal.',
    },
    'Overview': {
      viTitle: 'Đoạn tổng quan (Task 1)',
      def: 'Đoạn 2–3 câu ngay sau Mở bài khái quát xu hướng lớn nhất của biểu đồ — không liệt kê số liệu chi tiết.',
      formula: 'Overall, while [Nhóm tăng] rose, [Nhóm giảm] fell.',
      bad: '<b class="w-bad">(Bỏ qua Overall, kể thẳng từng năm)</b>',
      good: '<b class="w-good">Overall, Healthcare & Retail surged...</b>',
    },
    'Thesis': {
      viTitle: 'Câu luận điểm chính (Task 2)',
      def: 'Câu chốt cuối Mở bài nêu rõ lập trường xuyên suốt toàn bài và định hướng 2 đoạn thân bài.',
      formula: 'While [X], I firmly believe that [Lập trường].',
      bad: '<b class="w-bad">This essay will discuss both views.</b>',
      good: '<b class="w-good">I contend that clean water should be free...</b>',
    },
  };

  function getSavedPct() {
    try {
      const v = Number(global.localStorage?.getItem(ZOOM_STORAGE_KEY));
      if (Number.isFinite(v) && v >= MIN_PCT && v <= MAX_PCT) return Math.round(v);
    } catch (_) {}
    return DEF_PCT;
  }

  function savePct(p) {
    try {
      global.localStorage?.setItem(ZOOM_STORAGE_KEY, String(Math.round(p)));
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
        const info = TERMS[t];
        if (!info) return `<strong style="color:var(--ig-ink);font-weight:750;">${t}</strong>`;
        const safeArg = t.replace(/&#39;/g, '').replace(/'/g, '');
        const isOpen = activeTerm === t;
        const card = isOpen ? `
          <span class="ig-dict-card" role="dialog" aria-label="${t}" onclick="event.stopPropagation()">
            <span class="ig-dict-hd">
              <span class="ig-dict-hd-l">
                <span class="ig-dict-hw">${t}</span>
                <span class="ig-dict-vi">${esc(info.viTitle)}</span>
              </span>
              <button type="button" class="ig-dict-close" onclick="window.IeltsCoachUI._ui.clearTerm('${rid}')" aria-label="Đóng">${SVG.close}</button>
            </span>
            <span class="ig-dict-def">${esc(info.def)}</span>
            <span class="ig-dict-form">${esc(info.formula)}</span>
            <span class="ig-dict-ex">
              <span class="ig-dict-ex-lbl">Ví dụ</span>
              <span class="ig-dict-ex-line">${info.bad} → ${info.good}</span>
            </span>
          </span>
        ` : '';
        return `<span class="ig-term-wrap${isOpen ? ' on' : ''}"><button type="button" class="ig-term-btn" onclick="window.IeltsCoachUI._ui.toggleTerm('${rid}','${safeArg}',event)">${t}</button>${card}</span>`;
      })
      .replace(/\*([^*]+)\*/g, '<em>$1</em>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');
  }

  function injectStyles() {
    if (typeof document === 'undefined') return;
    const prev = document.getElementById('ielts-coach-ui-css');
    if (prev && prev.dataset && prev.dataset.ver === 'v15f') return;
    if (prev && prev.remove) prev.remove();
    const style = document.createElement('style');
    style.id = 'ielts-coach-ui-css';
    if (style.dataset) style.dataset.ver = 'v15f';
    style.textContent = `
      .ig-report{
        --ig-ease:cubic-bezier(0.23,1,0.32,1);
        --ig-sans:"Plus Jakarta Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
        --ig-serif:"Source Serif 4",Georgia,"Times New Roman",Cambria,serif;
        --ig-mono:"JetBrains Mono",ui-monospace,SFMono-Regular,Consolas,monospace;
        --ig-canvas:#F2F4F3;
        --ig-bg:#FFFFFF;
        --ig-sub:#F7F9F8;
        --ig-muted:#E7EDE9;
        --ig-ink:#111815;
        --ig-ink2:#44524B;
        --ig-ink3:#6E7D75;
        --ig-bd:rgba(16,24,20,.085);
        --ig-bd2:rgba(16,24,20,.15);
        --ig-sheet-shadow:0 1px 3px rgba(16,24,20,.04),0 16px 40px -20px rgba(16,24,20,.11);
        --ig-pop-shadow:0 6px 20px -4px rgba(16,24,20,.09),0 22px 48px -12px rgba(16,24,20,.19);
        --ig-acc:#1B6B46;
        --ig-acc-hover:#145537;
        --ig-acc-bg:#E5F3EB;
        --ig-acc-ink:#FFFFFF;
        --ig-gra:#C2382B;
        --ig-gra-bg:rgba(194,56,43,.095);
        --ig-tr:#B45309;
        --ig-tr-bg:rgba(180,83,9,.095);
        --ig-lr:#0F766E;
        --ig-lr-bg:rgba(15,118,110,.095);
        --ig-cc:#1D5FA7;
        --ig-cc-bg:rgba(29,95,167,.09);
        --ig-dev:#7E3AF2;
        --ig-dev-bg:rgba(126,58,242,.085);
        --ig-pct:75;
        --ig-z:1;
        position:relative;background:var(--ig-canvas);color:var(--ig-ink);
        font-family:var(--ig-sans);text-align:left;line-height:1.56;
        -webkit-font-smoothing:antialiased;overflow:visible;
      }
      html[data-theme="dark"] .ig-report{
        --ig-canvas:#0C100E;--ig-bg:#131815;--ig-sub:#1A211D;--ig-muted:#25302A;
        --ig-ink:#EFF4F0;--ig-ink2:#B2C0B7;--ig-ink3:#829187;
        --ig-bd:rgba(239,244,240,.085);--ig-bd2:rgba(239,244,240,.16);
        --ig-sheet-shadow:0 2px 6px rgba(0,0,0,.30),0 22px 54px -20px rgba(0,0,0,.62);
        --ig-pop-shadow:0 8px 24px rgba(0,0,0,.48),0 24px 52px -12px rgba(0,0,0,.72);
        --ig-acc:#4CC38A;--ig-acc-hover:#63D09B;--ig-acc-bg:rgba(76,195,138,.14);--ig-acc-ink:#07140D;
        --ig-gra:#F8867C;--ig-gra-bg:rgba(248,134,124,.15);
        --ig-tr:#F5B55A;--ig-tr-bg:rgba(245,181,90,.15);
        --ig-lr:#5EEAD4;--ig-lr-bg:rgba(94,234,212,.14);
        --ig-cc:#7CB9F8;--ig-cc-bg:rgba(124,185,248,.15);
        --ig-dev:#C4A2FA;--ig-dev-bg:rgba(196,162,250,.15);
      }
      .ig-report *{box-sizing:border-box;}
      .ig-ico-sm{width:13px;height:13px;flex-shrink:0;display:inline-block;}
      .ig-btn{cursor:pointer;font-family:inherit;transition:transform 150ms var(--ig-ease),background-color 140ms var(--ig-ease),border-color 140ms var(--ig-ease),color 140ms var(--ig-ease);}
      .ig-btn:active:not(:disabled){transform:scale(0.97);}
      .ig-btn:focus-visible{outline:2px solid var(--ig-acc);outline-offset:2px;}
      .ig-btn:disabled{opacity:.42;cursor:not-allowed;transform:none;}
      .ig-tabnum{font-variant-numeric:tabular-nums;}

      /* 1. Unified Single Sticky Topbar with Embedded Actions, 3-Step Rail & Smooth Zoom */
      .ig-bar{
        position:sticky;top:0;z-index:30;padding:7px 16px;min-height:50px;
        border-bottom:1px solid var(--ig-bd);
        background:color-mix(in srgb,var(--ig-bg) 94%,transparent);
        backdrop-filter:blur(12px);
        display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;
      }
      .ig-bar-left{display:flex;align-items:center;gap:8px;min-width:0;flex:1 1 auto;flex-wrap:wrap;}
      .ig-bar-right{display:flex;align-items:center;gap:8px;flex-shrink:0;flex-wrap:wrap;}
      .ig-bar-sep{width:1px;height:20px;background:var(--ig-bd2);flex-shrink:0;margin:0 2px;}
      .ig-bar-act{
        display:inline-flex;align-items:center;gap:5px;padding:6px 12px;border-radius:9px;
        border:1px solid var(--ig-bd2);background:var(--ig-bg);color:var(--ig-ink);
        font-family:var(--ig-sans);font-size:12.8px;font-weight:700;white-space:nowrap;cursor:pointer;line-height:1.2;
        transition:background-color 140ms var(--ig-ease),border-color 140ms var(--ig-ease),color 140ms var(--ig-ease),transform 140ms var(--ig-ease);
      }
      .ig-bar-act svg{width:14px;height:14px;flex-shrink:0;}
      @media(hover:hover){.ig-bar-act:hover{background:var(--ig-sub);border-color:var(--ig-ink3);}}
      .ig-bar-act:active{transform:scale(.98);}
      .ig-bar-act-primary{
        background:var(--ig-acc);border-color:var(--ig-acc);color:var(--ig-acc-ink);
      }
      @media(hover:hover){.ig-bar-act-primary:hover{background:var(--ig-acc-hover);border-color:var(--ig-acc-hover);color:var(--ig-acc-ink);}}
      .ig-steps{
        display:inline-flex;align-items:center;gap:3px;padding:3.5px;border-radius:11px;
        background:var(--ig-sub);border:1px solid var(--ig-bd);
        overflow-x:auto;scrollbar-width:none;max-width:100%;
      }
      .ig-steps::-webkit-scrollbar{display:none;}
      .ig-step{
        flex:none;display:inline-flex;align-items:center;gap:6px;
        padding:5.5px 13px;border-radius:8px;border:none;
        background:transparent;color:var(--ig-ink2);font-size:12.8px;font-weight:650;white-space:nowrap;
      }
      @media(hover:hover){.ig-step:hover:not([aria-selected="true"]){color:var(--ig-ink);}}
      .ig-step[aria-selected="true"],.ig-step.on{
        background:var(--ig-bg);color:var(--ig-ink);
        box-shadow:0 1px 3px rgba(16,22,19,.08),0 0 0 1px var(--ig-bd);
      }
      .ig-step-num{
        width:18px;height:18px;border-radius:99px;font-size:11px;font-weight:750;
        display:inline-flex;align-items:center;justify-content:center;
        background:var(--ig-muted);color:var(--ig-ink2);
      }
      .ig-step[aria-selected="true"] .ig-step-num{background:var(--ig-acc);color:var(--ig-acc-ink);}
      .ig-step.done .ig-step-num{background:var(--ig-acc-bg);color:var(--ig-acc);}
      .ig-step-cnt{font-size:11.5px;font-weight:650;color:var(--ig-ink3);}
      .ig-step[aria-selected="true"] .ig-step-cnt{color:var(--ig-acc);font-weight:750;}

      .ig-zoom{
        display:inline-flex;align-items:center;gap:3px;padding:3px 6px;border-radius:9px;
        background:var(--ig-sub);border:1px solid var(--ig-bd);
      }
      .ig-zoom-btn{
        width:24px;height:24px;border:none;border-radius:6px;background:transparent;color:var(--ig-ink2);
        display:inline-flex;align-items:center;justify-content:center;padding:0;
      }
      @media(hover:hover){.ig-zoom-btn:hover:not(:disabled){background:var(--ig-bg);color:var(--ig-ink);}}
      .ig-z-range{-webkit-appearance:none;appearance:none;width:66px;height:18px;background:transparent;cursor:pointer;margin:0 2px;}
      .ig-z-range::-webkit-slider-runnable-track{height:3px;border-radius:99px;background:var(--ig-muted);}
      .ig-z-range::-webkit-slider-thumb{
        -webkit-appearance:none;appearance:none;width:12px;height:12px;border-radius:99px;margin-top:-4.5px;
        background:var(--ig-acc);border:2px solid var(--ig-bg);box-shadow:0 1px 3px rgba(0,0,0,.22);
      }
      .ig-z-range::-moz-range-track{height:3px;border-radius:99px;background:var(--ig-muted);}
      .ig-z-range::-moz-range-thumb{width:12px;height:12px;border-radius:99px;background:var(--ig-acc);border:2px solid var(--ig-bg);}
      .ig-zoom-val{
        border:none;background:var(--ig-bg);color:var(--ig-ink);border-radius:6px;
        min-width:39px;height:24px;padding:0 6px;font-size:11.8px;font-weight:700;
        box-shadow:0 1px 2px rgba(16,22,19,.06);
      }
      @media(hover:hover){.ig-zoom-val:hover{color:var(--ig-acc);}}

      .ig-sticky-band{
        flex-shrink:0;display:inline-flex;align-items:center;gap:4px;padding:4px 11px;border-radius:99px;
        background:var(--ig-acc-bg);color:var(--ig-acc);font-size:12.2px;font-weight:800;
      }
      .ig-sticky-band.is-mid{background:var(--ig-tr-bg);color:var(--ig-tr);}
      .ig-sticky-band.is-low{background:var(--ig-gra-bg);color:var(--ig-gra);}
      .ig-notice{padding:9px 20px;background:var(--ig-tr-bg);color:var(--ig-tr);font-size:13px;font-weight:600;border-bottom:1px solid var(--ig-bd);}

      /* 2. Gallery Canvas & V15.5 True 1:1 Google Docs / Word Proportional Document Zoom (50%..150%, Default 100%) */
      .ig-stage-wrap{padding:14px 16px 48px;overflow-x:auto;}
      .ig-sheet{
        font-size:calc(16px * var(--ig-z));
        width:58em;
        max-width:none;
        margin:0 auto;
        background:var(--ig-bg);
        border:1px solid var(--ig-bd);
        border-radius:1.05em;
        box-shadow:var(--ig-sheet-shadow);
        position:relative;overflow:visible;
        transition:width 140ms var(--ig-ease),font-size 140ms var(--ig-ease);
      }
      .ig-report.is-dragging .ig-sheet{transition:none!important;user-select:none;}

      .ig-edge-handle{
        position:absolute;top:0;bottom:0;width:18px;cursor:ew-resize;touch-action:none;user-select:none;
        z-index:25;display:flex;align-items:center;justify-content:center;
      }
      .ig-edge-handle.left{left:-12px;}
      .ig-edge-handle.right{right:-12px;}
      .ig-edge-grip{
        position:sticky;top:44vh;width:4px;height:42px;border-radius:99px;
        background:var(--ig-ink3);opacity:0;
        transition:opacity 150ms var(--ig-ease),height 180ms var(--ig-ease),background-color 140ms ease;
      }
      .ig-edge-handle:hover .ig-edge-grip,.ig-report.is-dragging .ig-edge-grip{opacity:1;height:70px;background:var(--ig-acc);}
      @media(max-width:680px){
        .ig-stage-wrap{padding:10px 0 36px;overflow-x:hidden;}
        .ig-sheet{width:100%;max-width:100%;min-width:0;border-radius:0;border-left:none;border-right:none;box-shadow:none;}
        .ig-edge-handle{display:none;}
      }

      /* 3. Doc Header: Single Merged Prompt + Task 1 Chart Plate + Visual Intelligence Hub */
      .ig-doc-header{padding:1.75em 2.8em 0;display:flex;flex-direction:column;gap:1.1em;}
      .ig-doc-meta{display:flex;align-items:center;justify-content:space-between;gap:1em;flex-wrap:wrap;}
      .ig-doc-meta-l{display:flex;align-items:center;gap:0.6em;flex-wrap:wrap;font-size:0.78em;font-weight:600;color:var(--ig-ink3);}
      .ig-task-badge{padding:0.24em 0.72em;border-radius:99px;background:var(--ig-acc-bg);color:var(--ig-acc);font-weight:750;}
      .ig-pill-btn{
        display:inline-flex;align-items:center;gap:0.36em;padding:0.34em 0.82em;border-radius:99px;
        border:1px solid var(--ig-bd2);background:var(--ig-bg);color:var(--ig-ink2);
        font-size:0.78em;font-weight:650;white-space:nowrap;
      }
      @media(hover:hover){.ig-pill-btn:hover{color:var(--ig-ink);background:var(--ig-sub);}}
      .ig-pill-btn.on{background:var(--ig-acc-bg);color:var(--ig-acc);border-color:color-mix(in srgb,var(--ig-acc) 35%,transparent);}
      .ig-prompt-h1{margin:0;font-size:1.16em;font-weight:700;letter-spacing:-0.016em;line-height:1.56;color:var(--ig-ink);}
      .ig-prompt-h1.is-col{font-size:0.98em;font-weight:500;color:var(--ig-ink2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
      .ig-t1-plate{
        padding:1.05em 1.2em;border-radius:0.9em;background:var(--ig-sub);border:1px solid var(--ig-bd);
        display:flex;flex-direction:column;align-items:center;gap:0.55em;
      }
      .ig-t1-plate img,.ig-t1-plate svg{max-width:100%;max-height:26em;height:auto;border-radius:0.6em;display:block;margin:0 auto;}

      /* Visual Intelligence Hub (Enlarged Band Arc + 4-Axis Radar + Telemetry!) */
      .ig-intel-hub{
        padding:1.35em 1.55em;border-radius:0.95em;background:var(--ig-sub);border:1px solid var(--ig-bd);
        display:grid;grid-template-columns:auto minmax(0,1fr);gap:1.65em;align-items:center;
      }
      @media(max-width:880px){.ig-intel-hub{grid-template-columns:1fr;gap:1.2em;}}
      .ig-intel-vis{
        display:flex;align-items:center;gap:1.3em;flex-shrink:0;
        padding-right:1.5em;border-right:1px solid var(--ig-bd);
      }
      @media(max-width:880px){.ig-intel-vis{border-right:none;padding-right:0;padding-bottom:1.05em;border-bottom:1px solid var(--ig-bd);justify-content:center;}}
      .ig-arc-svg{width:10.8em;height:6.8em;overflow:visible;display:block;}
      .ig-radar-svg{width:11.4em;height:10.2em;overflow:visible;display:block;}
      .ig-intel-r{display:flex;flex-direction:column;gap:0.84em;min-width:0;}
      .ig-blocker{display:flex;align-items:flex-start;gap:0.54em;font-size:0.87em;line-height:1.56;color:var(--ig-ink2);}
      .ig-blocker-dot{width:0.54em;height:0.54em;border-radius:99px;background:var(--ig-tr);flex-shrink:0;margin-top:0.46em;}
      .ig-blocker strong{color:var(--ig-ink);font-weight:750;}
      .ig-caps{
        padding:0.68em 0.92em;border-radius:0.68em;background:color-mix(in srgb,var(--ig-gra-bg) 68%,var(--ig-bg));
        border:1px solid color-mix(in srgb,var(--ig-gra) 18%,transparent);border-left:3px solid var(--ig-gra);
        font-size:0.82em;line-height:1.52;color:var(--ig-gra);display:flex;flex-direction:column;gap:0.22em;
      }

      .ig-tel-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0.72em;}
      @media(max-width:640px){.ig-tel-grid{grid-template-columns:1fr;}}
      .ig-tel-card{
        padding:0.66em 0.85em;border-radius:0.72em;background:var(--ig-bg);border:1px solid var(--ig-bd);
        display:flex;flex-direction:column;gap:0.38em;box-shadow:0 1px 2px rgba(16,24,20,.03);
      }
      .ig-tel-top{display:flex;align-items:baseline;justify-content:space-between;gap:0.4em;font-size:0.74em;color:var(--ig-ink3);font-weight:650;}
      .ig-tel-top strong{font-size:1.15em;font-weight:800;color:var(--ig-ink);}
      .ig-tel-top strong.ok{color:var(--ig-acc);}
      .ig-tel-top strong.warn{color:var(--ig-gra);}
      .ig-meter-track{position:relative;height:0.34em;border-radius:99px;background:var(--ig-muted);overflow:visible;}
      .ig-meter-fill{height:100%;border-radius:99px;transition:width 240ms var(--ig-ease);}
      .ig-meter-tick{position:absolute;top:-2px;bottom:-2px;width:2px;border-radius:99px;background:var(--ig-ink2);opacity:.55;}
      .ig-mix-bar{display:flex;gap:2.5px;height:0.36em;border-radius:99px;overflow:hidden;}
      .ig-mix-seg{border:none;padding:0;height:100%;border-radius:99px;cursor:pointer;}

      .ig-crit-chips{display:flex;align-items:center;gap:0.42em;flex-wrap:wrap;}
      .ig-crit-chip{
        display:inline-flex;align-items:center;gap:0.4em;padding:0.28em 0.7em;border-radius:99px;
        border:1px solid var(--ig-bd);background:var(--ig-bg);color:var(--ig-ink2);
        font-size:0.77em;font-weight:700;
      }
      @media(hover:hover){.ig-crit-chip:hover{border-color:var(--ig-acc);color:var(--ig-ink);}}
      .ig-crit-chip strong{font-size:1.1em;color:var(--ig-ink);font-weight:800;}
      .ig-crit-chip.is-weak strong{color:var(--ig-gra);}
      .ig-crit-dot{width:0.46em;height:0.46em;border-radius:99px;}

      /* 4. Filter Toolbar + Progress */
      .ig-filters-bar{
        padding:1.2em 2.8em 0.85em;border-bottom:1px solid var(--ig-bd);
        display:flex;align-items:center;justify-content:space-between;gap:0.85em;flex-wrap:wrap;
      }
      .ig-filters{display:flex;align-items:center;gap:0.36em;flex-wrap:wrap;}
      .ig-filter{
        display:inline-flex;align-items:center;gap:0.4em;padding:0.36em 0.88em;border-radius:99px;
        border:1px solid var(--ig-bd);background:var(--ig-bg);color:var(--ig-ink2);font-size:0.80em;font-weight:650;
      }
      @media(hover:hover){.ig-filter:hover:not(.on){background:var(--ig-sub);border-color:var(--ig-bd2);color:var(--ig-ink);}}
      .ig-filter.on{background:var(--ig-ink);border-color:var(--ig-ink);color:var(--ig-bg);font-weight:700;}
      .ig-filter.done{background:var(--ig-acc-bg);border-color:color-mix(in srgb,var(--ig-acc) 26%,transparent);color:var(--ig-acc);}
      .ig-filter.on.done{background:var(--ig-acc);border-color:var(--ig-acc);color:var(--ig-acc-ink);}
      .ig-filter.is-zero{opacity:.58;}
      .ig-filter-dot{width:0.46em;height:0.46em;border-radius:99px;flex-shrink:0;}
      .ig-tb-acts{display:flex;align-items:center;gap:0.8em;}
      .ig-prog-wrap{display:inline-flex;align-items:center;gap:0.48em;font-size:0.78em;font-weight:700;color:var(--ig-ink3);}
      .ig-prog-track{width:4.4em;height:0.32em;border-radius:99px;background:var(--ig-muted);overflow:hidden;}
      .ig-prog-fill{height:100%;border-radius:99px;background:var(--ig-acc);transition:width 240ms var(--ig-ease);}
      .ig-step-link{
        border:1px solid color-mix(in srgb,var(--ig-acc) 28%,transparent);background:color-mix(in srgb,var(--ig-acc-bg) 55%,transparent);
        color:var(--ig-acc);font-size:0.82em;font-weight:750;
        padding:0.34em 0.78em;border-radius:99px;display:inline-flex;align-items:center;gap:0.3em;white-space:nowrap;
      }
      @media(hover:hover){.ig-step-link:hover{background:var(--ig-acc);color:var(--ig-acc-ink);border-color:var(--ig-acc);}}
      .ig-filter-empty{margin:0.8em 2.8em 0;padding:0.7em 1em;border-radius:0.68em;background:var(--ig-acc-bg);color:var(--ig-acc);font-size:0.84em;font-weight:500;}
      .ig-ceil-bar{
        padding:0.74em 2.8em;border-bottom:1px solid var(--ig-bd);
        background:color-mix(in srgb,var(--ig-tr-bg) 38%,var(--ig-sub));
        display:flex;align-items:center;gap:0.5em 0.65em;flex-wrap:wrap;
      }
      .ig-ceil-bar.all-done{background:color-mix(in srgb,var(--ig-acc-bg) 45%,var(--ig-sub));}
      .ig-ceil-lbl{
        font-size:0.79em;font-weight:800;letter-spacing:-0.01em;color:var(--ig-ink);
        display:inline-flex;align-items:center;gap:0.35em;margin-right:0.2em;white-space:nowrap;
      }
      .ig-ceil-chip{
        display:inline-flex;align-items:center;gap:0.38em;padding:0.3em 0.8em;border-radius:99px;
        border:1px solid color-mix(in srgb,var(--ig-tr) 32%,var(--ig-bd));
        background:var(--ig-bg);color:var(--ig-ink);font-size:0.78em;font-weight:700;white-space:nowrap;
        box-shadow:0 1px 2px rgba(16,24,20,.04);
      }
      @media(hover:hover){.ig-ceil-chip:hover{border-color:var(--ig-acc);color:var(--ig-acc);background:var(--ig-acc-bg);}}
      .ig-ceil-chip.done{
        border-color:color-mix(in srgb,var(--ig-acc) 45%,transparent);
        background:var(--ig-acc-bg);color:var(--ig-acc);box-shadow:none;
      }
      .ig-unlock-pill{
        display:inline-flex;align-items:center;gap:0.28em;padding:0.22em 0.68em;border-radius:99px;
        background:var(--ig-tr-bg);border:1px solid color-mix(in srgb,var(--ig-tr) 24%,transparent);
        color:var(--ig-tr);font-family:var(--ig-sans);font-size:0.75em;font-weight:800;white-space:nowrap;line-height:1.25;
      }
      .ig-unlock-pill.done{background:var(--ig-acc-bg);border-color:color-mix(in srgb,var(--ig-acc) 28%,transparent);color:var(--ig-acc);}
      .ig-caps-cta{
        margin-top:0.36em;align-self:flex-start;display:inline-flex;align-items:center;gap:0.34em;
        border:1px solid color-mix(in srgb,var(--ig-acc) 32%,transparent);background:var(--ig-bg);
        padding:0.34em 0.84em;border-radius:99px;color:var(--ig-acc);font-size:0.93em;font-weight:750;cursor:pointer;
        box-shadow:0 1px 2px rgba(16,24,20,.04);
      }
      @media(hover:hover){.ig-caps-cta:hover{background:var(--ig-acc);color:var(--ig-acc-ink);border-color:var(--ig-acc);}}

      /* 5. Spacious Justified Editorial Essay Paper (V15.4 Larger Readable Typography) */
      .ig-paper-wrap{position:relative;overflow:visible;}
      .ig-paper{
        padding:1.85em 2.6em 2.4em;
        font-family:var(--ig-serif);font-size:1.32em;line-height:1.92;color:var(--ig-ink);
        word-break:break-word;text-align:justify;text-justify:inter-word;
      }
      .ig-paper.is-justified{text-align:justify;text-justify:inter-word;hyphens:none;-webkit-hyphens:none;}
      .ig-paper p{margin:0 0 1.15em;text-align:justify;text-justify:inter-word;}
      .ig-paper p:last-child{margin-bottom:0;}

      .ig-hl{
        cursor:pointer;padding:0.08em 0.28em;border-radius:0.34em;
        box-decoration-break:clone;-webkit-box-decoration-break:clone;
        transition:background-color 140ms var(--ig-ease),box-shadow 140ms var(--ig-ease);
      }
      @media(hover:hover){.ig-hl:not(.ig-hl-GOOD):hover{box-shadow:0 0 0 1.5px var(--ig-bd2);}}
      .ig-hl-GRA{background:var(--ig-gra-bg);border-bottom:1.8px solid color-mix(in srgb,var(--ig-gra) 68%,transparent);}
      .ig-hl-TR,.ig-hl-TA,.ig-hl-PR,.ig-pron-err{background:var(--ig-tr-bg);border-bottom:1.8px dashed color-mix(in srgb,var(--ig-tr) 78%,transparent);}
      .ig-hl-LR{background:var(--ig-lr-bg);border-bottom:1.8px solid color-mix(in srgb,var(--ig-lr) 68%,transparent);}
      .ig-hl-CC,.ig-hl-FC{background:var(--ig-cc-bg);border-bottom:1.8px dashed color-mix(in srgb,var(--ig-cc) 78%,transparent);}
      .ig-hl-GOOD{background:var(--ig-acc-bg);border-bottom:1.4px solid color-mix(in srgb,var(--ig-acc) 40%,transparent);cursor:default;}

      .ig-hl-P-IDEA{background:var(--ig-tr-bg);border-bottom:1.8px solid color-mix(in srgb,var(--ig-tr) 74%,transparent);}
      .ig-hl-P-DEV{background:var(--ig-dev-bg);border-bottom:1.8px solid color-mix(in srgb,var(--ig-dev) 74%,transparent);}
      .ig-hl-P-CC{background:var(--ig-cc-bg);border-bottom:1.8px dashed color-mix(in srgb,var(--ig-cc) 78%,transparent);}
      .ig-hl-P-LR{background:var(--ig-lr-bg);border-bottom:1.8px solid color-mix(in srgb,var(--ig-lr) 74%,transparent);}
      .ig-hl-P-GRA{background:var(--ig-gra-bg);border-bottom:1.8px solid color-mix(in srgb,var(--ig-gra) 74%,transparent);}

      .ig-hl.fixed{background:var(--ig-acc-bg);border-bottom:1.8px solid var(--ig-acc);}
      .ig-hl.open{box-shadow:0 0 0 2.5px color-mix(in srgb,var(--ig-acc) 55%,transparent);}
      .ig-hl-idx{
        display:inline-flex;align-items:center;justify-content:center;
        font-family:var(--ig-sans);font-size:0.55em;font-weight:800;
        min-width:1.52em;height:1.52em;padding:0 0.25em;border-radius:99px;
        margin-left:0.24em;vertical-align:0.34em;line-height:1;color:#FFFFFF;
      }
      .ig-u-chip{
        display:inline-flex;align-items:center;gap:0.2em;font-family:var(--ig-sans);
        font-size:0.57em;font-weight:800;letter-spacing:0.015em;padding:0.16em 0.62em;border-radius:99px;
        border:1px solid color-mix(in srgb,currentColor 22%,transparent);
        vertical-align:0.12em;margin-right:0.4em;line-height:1.2;
      }

      /* 5b. Inline Missing-Paragraph Insertion Slot (e.g. Missing Task 1 Overview) */
      .ig-insert-slot{
        margin:0.4em 0 1.25em;padding:0.78em 1.05em;border-radius:0.82em;
        border:1.5px dashed color-mix(in srgb,var(--ig-tr) 52%,var(--ig-bd2));
        background:color-mix(in srgb,var(--ig-tr-bg) 42%,var(--ig-sub));
        font-family:var(--ig-sans);cursor:pointer;
        display:flex;align-items:center;justify-content:space-between;gap:0.85em;flex-wrap:wrap;
        transition:border-color 150ms var(--ig-ease),background-color 150ms var(--ig-ease),box-shadow 150ms var(--ig-ease),transform 150ms var(--ig-ease);
      }
      @media(hover:hover){
        .ig-insert-slot:hover{
          border-color:var(--ig-acc);background:color-mix(in srgb,var(--ig-acc-bg) 38%,var(--ig-bg));
          box-shadow:0 3px 12px -4px rgba(16,24,20,.10);
        }
      }
      .ig-insert-slot.open{
        border-style:solid;border-color:var(--ig-acc);background:var(--ig-bg);
        box-shadow:0 0 0 3px color-mix(in srgb,var(--ig-acc) 18%,transparent);
      }
      .ig-insert-slot.fixed{
        border-style:solid;border-color:color-mix(in srgb,var(--ig-acc) 45%,transparent);
        background:color-mix(in srgb,var(--ig-acc-bg) 52%,var(--ig-bg));
        flex-direction:column;align-items:stretch;gap:0.45em;padding:0.86em 1.12em;
      }
      .ig-ins-l{display:flex;align-items:center;gap:0.55em;flex-wrap:wrap;min-width:0;flex:1 1 auto;}
      .ig-ins-badge{
        display:inline-flex;align-items:center;gap:0.25em;padding:0.22em 0.65em;border-radius:99px;
        background:var(--ig-tr);color:#FFFFFF;font-size:0.68em;font-weight:800;letter-spacing:0.015em;white-space:nowrap;
      }
      .ig-ins-badge.done{background:var(--ig-acc);color:var(--ig-acc-ink);}
      .ig-ins-title{font-size:0.80em;font-weight:750;color:var(--ig-ink);line-height:1.4;}
      .ig-ins-cta{
        display:inline-flex;align-items:center;gap:0.3em;padding:0.38em 0.85em;border-radius:99px;
        background:var(--ig-bg);border:1px solid color-mix(in srgb,var(--ig-acc) 36%,var(--ig-bd2));
        color:var(--ig-acc);font-size:0.74em;font-weight:750;white-space:nowrap;flex-shrink:0;
      }
      .ig-insert-slot:hover .ig-ins-cta,.ig-insert-slot.open .ig-ins-cta{background:var(--ig-acc);color:var(--ig-acc-ink);border-color:var(--ig-acc);}
      .ig-ins-done-hd{display:flex;align-items:center;justify-content:space-between;gap:0.6em;flex-wrap:wrap;}
      .ig-ins-done-l{display:flex;align-items:center;gap:0.5em;flex-wrap:wrap;}
      .ig-ins-edit{font-size:0.72em;font-weight:700;color:var(--ig-acc);opacity:.85;}
      .ig-ins-preview{font-family:var(--ig-serif);font-size:1em;line-height:1.82;color:var(--ig-ink);}
      .ig-diff-old{text-decoration:line-through;color:var(--ig-ink3);opacity:.65;margin-right:0.28em;}
      .ig-diff-new{color:var(--ig-acc);font-weight:600;}
      .ig-pause{color:var(--ig-tr);font-family:var(--ig-mono);font-weight:700;font-size:0.86em;letter-spacing:.08em;padding:0 2px;cursor:help;}
      .ig-pause.is-long{color:var(--ig-gra);}
      .ig-filler{color:var(--ig-ink3);font-style:italic;cursor:help;}
      .ig-stutter{color:var(--ig-lr);text-decoration:underline dotted;text-underline-offset:3px;cursor:help;}
      .ig-pron-low{border-bottom:1.2px dotted color-mix(in srgb,var(--ig-tr) 48%,transparent);cursor:help;}

      .ig-unmatched{padding:0 2.8em 1.4em;display:flex;flex-direction:column;gap:0.5em;}
      .ig-unm-btn{
        display:flex;align-items:center;justify-content:space-between;gap:0.7em;
        padding:0.62em 0.9em;border:1px solid var(--ig-bd);border-radius:0.68em;
        background:var(--ig-sub);color:var(--ig-ink);font-size:0.88em;text-align:left;
      }
      .ig-unm-btn.done{background:var(--ig-acc-bg);border-color:color-mix(in srgb,var(--ig-acc) 40%,transparent);}
      .ig-up-empty{margin:1.2em 2.8em;padding:1.4em 1.1em;text-align:center;font-size:0.90em;color:var(--ig-ink3);border:1px dashed var(--ig-bd2);border-radius:0.8em;}

      .ig-paper-foot{
        padding:0.95em 2.8em;border-top:1px solid var(--ig-bd);
        display:flex;align-items:center;justify-content:space-between;gap:0.9em;flex-wrap:wrap;
        font-size:0.79em;color:var(--ig-ink3);
      }
      .ig-dots{display:flex;align-items:center;gap:1.15em;flex-wrap:wrap;}
      .ig-dot{display:inline-flex;align-items:center;gap:0.4em;}
      .ig-dot i{width:0.52em;height:0.52em;border-radius:99px;display:inline-block;}
      .ig-cta{
        padding:0.52em 1.1em;border-radius:0.62em;border:none;background:var(--ig-acc);color:var(--ig-acc-ink);
        font-size:0.92em;font-weight:700;display:inline-flex;align-items:center;gap:0.35em;white-space:nowrap;
      }
      @media(hover:hover){.ig-cta:hover:not(:disabled){background:var(--ig-acc-hover);}}
      .ig-foot-actions{display:flex;flex-direction:column;align-items:flex-end;gap:0.45em;}
      .ig-cta-sub{
        padding:0.46em 1.05em;border-radius:0.62em;border:1px solid var(--ig-bd2);background:var(--ig-bg);color:var(--ig-ink);
        font-size:0.86em;font-weight:700;display:inline-flex;align-items:center;gap:0.35em;white-space:nowrap;
      }
      @media(hover:hover){.ig-cta-sub:hover:not(:disabled){border-color:var(--ig-acc);color:var(--ig-acc);background:var(--ig-acc-bg);}}
      .ig-s2-fixed-banner{
        margin:0 2.8em 0.65em;padding:0.55em 0.9em;border-radius:0.62em;
        background:var(--ig-acc-bg);border:1px solid rgba(45,106,79,.22);color:var(--ig-acc);
        font-size:0.79em;font-weight:600;display:flex;align-items:center;justify-content:space-between;gap:0.6em;flex-wrap:wrap;
      }
      .ig-s1-carried{
        background:rgba(45,106,79,.11);color:var(--ig-acc);border-bottom:1.5px solid rgba(45,106,79,.45);
        border-radius:3px;padding:0 2px;font-weight:600;
      }

      /* 6. V15 Pro Editorial Floating Popover (Generous 16px+ Typography, Clean Washi Hierarchy, Zero Clutter) */
      @keyframes igPopIn{
        from{opacity:0;transform:translateY(5px) scale(0.985);}
        to{opacity:1;transform:translateY(0) scale(1);}
      }
      .ig-pop{
        position:absolute;z-index:60;
        font-size:max(16px,1.02em);
        width:min(540px,calc(100% - 24px));
        background:var(--ig-bg);border:1px solid var(--ig-bd2);border-radius:16px;
        box-shadow:0 10px 28px -6px rgba(16,24,20,.12),0 28px 60px -16px rgba(16,24,20,.22),0 0 0 1px rgba(16,24,20,.03);
        padding:0;display:flex;flex-direction:column;
        overflow:visible;
        animation:igPopIn 160ms var(--ig-ease) both;
      }
      .ig-pop.is-s2{width:min(600px,calc(100% - 24px));}
      @media(max-width:640px){.ig-pop,.ig-pop.is-s2{position:fixed;left:10px!important;right:10px!important;top:auto!important;bottom:10px!important;width:auto!important;max-height:80vh;overflow-y:auto;}}
      .ig-pop-caret{
        position:absolute;top:-7px;left:var(--ig-caret-x,50%);
        width:13px;height:13px;margin-left:-6.5px;background:var(--ig-sub);
        border-top:1px solid var(--ig-bd2);border-left:1px solid var(--ig-bd2);
        transform:rotate(45deg);pointer-events:none;z-index:1;
      }
      @media(max-width:640px){.ig-pop-caret{display:none;}}
      .ig-pop-head{
        display:flex;align-items:center;justify-content:space-between;gap:12px;
        padding:13px 16px 12px 18px;background:var(--ig-sub);
        border-bottom:1px solid var(--ig-bd);border-radius:16px 16px 0 0;
      }
      .ig-pop-left{display:flex;align-items:center;gap:9px;min-width:0;flex-wrap:wrap;}
      .ig-pop-cat-pill{
        display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:99px;
        font-size:12.5px;font-weight:800;letter-spacing:0.03em;line-height:1.3;flex-shrink:0;
        background:color-mix(in srgb,currentColor 11%,var(--ig-bg));
        border:1px solid color-mix(in srgb,currentColor 22%,transparent);
      }
      .ig-pop-dot{width:7px;height:7px;border-radius:99px;flex-shrink:0;display:inline-block;}
      .ig-pop-cat{font-size:12.5px;font-weight:800;letter-spacing:0.03em;flex-shrink:0;}
      .ig-pop-mode-pill{
        display:inline-flex;align-items:center;padding:3px 10px;border-radius:99px;
        background:var(--ig-tr);color:#FFFFFF;font-size:12px;font-weight:800;letter-spacing:0.02em;flex-shrink:0;
      }
      .ig-pop-sep{color:var(--ig-bd2);font-size:14px;flex-shrink:0;}
      .ig-pop-sub{font-size:16.5px;font-weight:750;letter-spacing:-0.018em;color:var(--ig-ink);line-height:1.35;}
      .ig-pop-nav{display:flex;align-items:center;gap:3px;flex-shrink:0;}
      .ig-pop-cnt{font-size:13px;font-weight:700;color:var(--ig-ink3);padding:0 5px;}
      .ig-ico-btn{
        width:30px;height:30px;border-radius:8px;border:none;background:transparent;color:var(--ig-ink3);
        display:inline-flex;align-items:center;justify-content:center;padding:0;
      }
      @media(hover:hover){.ig-ico-btn:hover{background:var(--ig-muted);color:var(--ig-ink);}}

      .ig-pop-body{padding:15px 18px 16px;display:flex;flex-direction:column;gap:13px;}
      .ig-pop-ctx{
        display:flex;align-items:baseline;gap:7px;padding:9px 13px;border-radius:10px;
        background:var(--ig-sub);border:1px solid var(--ig-bd);font-size:13.5px;line-height:1.48;color:var(--ig-ink2);
      }
      .ig-pop-ctx.is-ins{background:color-mix(in srgb,var(--ig-acc-bg) 56%,var(--ig-bg));border-color:color-mix(in srgb,var(--ig-acc) 28%,transparent);color:var(--ig-acc);font-weight:550;}
      .ig-pop-ctx-lbl{font-weight:800;color:var(--ig-ink3);flex-shrink:0;}
      .ig-pop-ctx.is-ins .ig-pop-ctx-lbl{color:var(--ig-acc);}
      .ig-pop-ctx-q{color:var(--ig-ink);font-style:italic;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;}
      .ig-pop-toolbar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;}
      .ig-pop-toolbar-l{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}

      .ig-pop-tabs{
        display:inline-flex;align-items:center;gap:3px;padding:4px;border-radius:11px;
        background:var(--ig-sub);border:1px solid var(--ig-bd);width:fit-content;
      }
      .ig-pop-tab{
        border:none;background:transparent;color:var(--ig-ink3);
        padding:6px 14px;border-radius:8px;font-size:14px;font-weight:650;white-space:nowrap;line-height:1.25;
      }
      @media(hover:hover){.ig-pop-tab:hover:not(.on){color:var(--ig-ink);background:color-mix(in srgb,var(--ig-bg) 55%,transparent);}}
      .ig-pop-tab.on{background:var(--ig-bg);color:var(--ig-ink);font-weight:750;box-shadow:0 1px 3px rgba(16,24,20,.10),0 0 0 1px rgba(16,24,20,.04);}
      .ig-pop-tab.on.is-sample{color:var(--ig-acc);}

      .ig-pop-pane{font-size:18px;line-height:1.65;color:var(--ig-ink);display:flex;flex-direction:column;gap:11px;}
      .ig-flow-sum{
        padding:12px 14px;border-radius:0;background:var(--ig-sub);border:1px solid var(--ig-bd2);
        font-size:16px;line-height:1.48;
      }
      .ig-flow-sum.is-inline{display:flex;align-items:center;flex-wrap:wrap;gap:8px;}
      .ig-flow-sum.is-vertical{display:flex;flex-direction:column;gap:4px;}
      .ig-flow-node{
        display:inline-flex;align-items:center;gap:8px;min-width:0;
      }
      .ig-flow-sum.is-inline .ig-flow-node{
        padding:4px 10px 4px 6px;background:var(--ig-bg);border:1px solid var(--ig-bd);
      }
      .ig-flow-badge{
        flex-shrink:0;width:22px;height:22px;display:inline-flex;align-items:center;justify-content:center;
        font-family:var(--ig-sans);font-size:11.5px;font-weight:800;letter-spacing:0.02em;
        background:var(--ig-bg);border:1px solid var(--ig-bd2);color:var(--ig-ink2);
      }
      .ig-flow-badge.is-jump{background:var(--ig-gra-bg);border-color:color-mix(in srgb,var(--ig-gra) 38%,transparent);color:var(--ig-gra);}
      .ig-flow-badge.is-ok{background:var(--ig-acc-bg);border-color:color-mix(in srgb,var(--ig-acc) 38%,transparent);color:var(--ig-acc);}
      .ig-flow-sum-a{font-weight:650;color:var(--ig-ink);}
      .ig-flow-sum-c{font-weight:750;color:var(--ig-gra);}
      .ig-flow-sum-ok{font-weight:750;color:var(--ig-acc);}
      .ig-flow-arw{color:var(--ig-tr);font-weight:800;flex-shrink:0;}
      .ig-flow-vconn{
        margin-left:10px;height:12px;border-left:1.5px solid var(--ig-bd2);
        position:relative;display:block;
      }
      .ig-flow-vconn::after{
        content:"";position:absolute;left:-3.5px;bottom:-1px;
        border-left:3px solid transparent;border-right:3px solid transparent;border-top:4px solid var(--ig-ink3);
      }
      .ig-flow-vconn.is-jump{border-left-color:color-mix(in srgb,var(--ig-gra) 55%,transparent);}
      .ig-flow-vconn.is-jump::after{border-top-color:var(--ig-gra);}

      .ig-pop code{
        font-family:var(--ig-mono);font-size:0.92em;font-weight:700;
        padding:2px 7px;border-radius:6px;
        background:color-mix(in srgb,var(--ig-muted) 88%,var(--ig-bg));
        border:1px solid var(--ig-bd);color:var(--ig-ink);
      }

      /* Quiet Dotted Term Link + Click-Anchored Pocket Dictionary Card */
      .ig-term-wrap{position:relative;display:inline;}
      .ig-term-btn{
        display:inline;padding:0 1px;margin:0;border:none;
        border-bottom:1.5px dotted var(--ig-ink3);background:transparent;
        font:inherit;font-weight:650;color:var(--ig-ink2);cursor:pointer;
      }
      @media(hover:hover){.ig-term-btn:hover,.ig-term-wrap.on .ig-term-btn{color:var(--ig-acc);border-bottom-color:var(--ig-acc);border-bottom-style:solid;}}
      .ig-dict-card{
        position:absolute;left:50%;bottom:calc(100% + 10px);transform:translateX(-50%);
        z-index:95;width:360px;max-width:min(380px,86vw);
        padding:14px 16px;border-radius:13px;
        background:var(--ig-bg);color:var(--ig-ink);border:1px solid var(--ig-bd2);
        box-shadow:0 8px 22px rgba(16,22,19,.12),0 22px 48px -12px rgba(16,22,19,.24);
        font-family:var(--ig-sans);font-size:14px;font-weight:400;line-height:1.56;
        text-align:left;white-space:normal;display:flex;flex-direction:column;gap:8px;
      }
      .ig-dict-card::after{
        content:"";position:absolute;left:50%;bottom:-6px;width:11px;height:11px;margin-left:-5.5px;
        background:var(--ig-bg);border-right:1px solid var(--ig-bd2);border-bottom:1px solid var(--ig-bd2);
        transform:rotate(45deg);
      }
      .ig-dict-hd{display:flex;align-items:baseline;justify-content:space-between;gap:8px;}
      .ig-dict-hd-l{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;}
      .ig-dict-hw{font-family:var(--ig-serif);font-size:17px;font-weight:700;color:var(--ig-ink);}
      .ig-dict-vi{font-size:13.5px;font-weight:700;color:var(--ig-acc);}
      .ig-dict-close{
        border:none;background:transparent;color:var(--ig-ink3);width:26px;height:26px;
        border-radius:6px;padding:0;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;
      }
      .ig-dict-def{color:var(--ig-ink2);}
      .ig-dict-form{font-family:var(--ig-mono);font-size:13px;font-weight:650;color:var(--ig-ink);padding:7px 11px;border-radius:8px;background:var(--ig-sub);border:1px solid var(--ig-bd);}
      .ig-dict-ex{padding-top:8px;border-top:1px solid var(--ig-bd);display:flex;flex-direction:column;gap:4px;font-size:14px;}
      .ig-dict-ex-lbl{font-size:11.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:var(--ig-ink3);}
      .ig-dict-ex-line{color:var(--ig-ink2);line-height:1.55;}
      .ig-dict-ex-line .w-bad{color:var(--ig-gra);font-weight:800;text-decoration:underline wavy color-mix(in srgb,var(--ig-gra) 65%,transparent);text-underline-offset:2px;}
      .ig-dict-ex-line .w-good{color:var(--ig-acc);font-weight:800;}

      .ig-rule-item{display:flex;align-items:baseline;gap:8px;color:var(--ig-ink);line-height:1.65;}
      .ig-rule-dot{color:var(--ig-acc);font-weight:800;flex-shrink:0;}
      .ig-formula{
        font-family:var(--ig-sans);font-size:17.5px;font-weight:600;line-height:1.62;color:var(--ig-ink);
        padding:13px 16px;border-radius:0;background:var(--ig-sub);
        border:1px solid var(--ig-bd2);
        display:flex;flex-direction:column;gap:6px;width:100%;
      }
      .ig-formula-lbl{font-size:12px;font-weight:800;letter-spacing:0.07em;text-transform:uppercase;color:var(--ig-acc);}
      .ig-formula-txt{color:var(--ig-ink);word-break:break-word;}
      .ig-slot{
        display:inline-block;padding:2px 8px;margin:0 2px;border-radius:4px;
        background:var(--ig-acc-bg);color:var(--ig-acc);font-weight:750;font-size:0.94em;
      }
      .ig-flow-box{font-size:17.5px;line-height:1.64;color:var(--ig-ink);padding:13px 16px;border-radius:0;background:var(--ig-sub);border:1px solid var(--ig-bd2);}
      .ig-flow-box strong{color:var(--ig-acc);}
      .ig-vtip-list{display:flex;flex-wrap:wrap;gap:8px;margin-top:2px;}
      .ig-vtip-chip{font-family:var(--ig-sans);font-size:14.5px;font-weight:650;color:var(--ig-cc);background:var(--ig-cc-bg);padding:5px 12px;border-radius:99px;border:1px solid color-mix(in srgb,var(--ig-cc) 18%,transparent);}
      .ig-pairs{display:flex;flex-wrap:wrap;gap:8px 10px;font-size:16.5px;}
      .ig-pair-pill{display:inline-flex;align-items:center;gap:7px;padding:6px 12px;border-radius:0;background:var(--ig-sub);border:1px solid var(--ig-bd2);}
      .ig-pair-old{color:var(--ig-ink3);text-decoration:line-through;}
      .ig-pair-new{color:var(--ig-acc);font-weight:750;}
      .ig-model-box{
        padding:14px 16px;border-radius:0;background:color-mix(in srgb,var(--ig-acc-bg) 72%,var(--ig-bg));
        border:1px solid color-mix(in srgb,var(--ig-acc) 28%,transparent);
        font-family:var(--ig-serif);font-size:19.5px;line-height:1.7;color:var(--ig-ink);
      }
      .ig-model-why{
        padding:11px 14px;border-radius:0;background:var(--ig-sub);
        border:1px solid var(--ig-bd2);
        font-family:var(--ig-sans);font-size:16.5px;line-height:1.62;color:var(--ig-ink2);
      }
      .ig-model-why strong{color:var(--ig-acc);font-weight:750;}
      .ig-diff-arrow{color:var(--ig-ink3);font-family:var(--ig-sans);font-weight:700;margin:0 5px;}
      .ig-sev-pill{
        display:inline-flex;align-items:center;padding:3px 9px;border-radius:99px;
        background:color-mix(in srgb,var(--ig-gra-bg) 90%,var(--ig-bg));
        border:1px solid color-mix(in srgb,var(--ig-gra) 30%,transparent);
        color:var(--ig-gra);font-size:11.5px;font-weight:800;letter-spacing:0.02em;flex-shrink:0;
      }

      /* V15b Pro Stacked Studio Composer (17.5px Crisp Vietnamese Input + Elevated Primary CTA) */
      .ig-composer{
        display:flex;flex-direction:column;gap:8px;padding:12px 14px 10px 15px;
        border-radius:13px;background:var(--ig-sub);border:1.5px solid var(--ig-bd2);
        transition:border-color 150ms var(--ig-ease),background-color 150ms var(--ig-ease),box-shadow 150ms var(--ig-ease);
      }
      .ig-composer:focus-within{border-color:var(--ig-acc);background:var(--ig-bg);box-shadow:0 0 0 3.5px color-mix(in srgb,var(--ig-acc) 14%,transparent);}
      .ig-ta{
        width:100%;min-width:0;border:none;background:transparent;color:var(--ig-ink);
        font-family:var(--ig-sans);font-size:17.5px;line-height:1.58;padding:2px 0;resize:none;outline:none;
      }
      .ig-ta::placeholder{font-family:var(--ig-sans);color:var(--ig-ink3);opacity:.78;}
      .ig-ta:focus{outline:none!important;box-shadow:none!important;}
      .ig-comp-bar{
        display:flex;align-items:center;justify-content:space-between;gap:10px;
        padding-top:9px;border-top:1px solid var(--ig-bd);
      }
      .ig-comp-hint{font-size:12.5px;font-weight:600;color:var(--ig-ink3);}
      .ig-comp-acts{display:flex;align-items:center;gap:8px;flex-shrink:0;}
      .ig-send{
        flex-shrink:0;display:inline-flex;align-items:center;gap:6px;
        padding:8px 16px;border-radius:9px;border:none;
        background:var(--ig-acc);color:var(--ig-acc-ink);font-size:14.5px;font-weight:750;white-space:nowrap;
        box-shadow:0 2px 6px -2px color-mix(in srgb,var(--ig-acc) 45%,transparent);
      }
      @media(hover:hover){.ig-send:hover{background:var(--ig-acc-hover);transform:translateY(-1px);}}
      .ig-pop-err{font-size:13.5px;color:var(--ig-gra);font-weight:700;}
      .ig-hint-link{
        border:1px solid var(--ig-bd2);background:var(--ig-bg);color:var(--ig-ink2);
        font-size:13.5px;font-weight:650;padding:6px 13px;border-radius:9px;white-space:nowrap;
      }
      @media(hover:hover){.ig-hint-link:hover{color:var(--ig-acc);border-color:color-mix(in srgb,var(--ig-acc) 40%,transparent);background:var(--ig-acc-bg);}}

      /* 7. V15.3 Full 4-Criterion Examiner Matrix (Rich Detailed Cards — Clean Band Header + Sub-Score Bars + Full Examiner Breakdown) */
      .ig-rubric-sec{padding:2em 2.8em 2.6em;border-top:1px solid var(--ig-bd);background:color-mix(in srgb,var(--ig-sub) 55%,var(--ig-bg));border-radius:0 0 1.05em 1.05em;}
      .ig-rubric-head{display:flex;align-items:baseline;justify-content:space-between;gap:1em;margin-bottom:1.15em;flex-wrap:wrap;}
      .ig-rubric-head h3{margin:0;font-size:1.12em;font-weight:800;letter-spacing:-0.02em;color:var(--ig-ink);}
      .ig-rubric-overview{
        margin-bottom:1.15em;padding:1em 1.25em;background:var(--ig-bg);border:1px solid var(--ig-bd2);
        display:flex;flex-direction:column;gap:0.45em;font-size:0.95em;line-height:1.64;color:var(--ig-ink);
      }
      .ig-rubric-ov-lbl{font-size:0.78em;font-weight:800;letter-spacing:0.05em;text-transform:uppercase;color:var(--ig-acc);}
      .ig-rubric-ov-cal{font-size:0.92em;color:var(--ig-ink2);padding-top:0.4em;border-top:1px solid var(--ig-bd);}
      .ig-rubric-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1.15em;}
      @media(max-width:780px){.ig-rubric-grid{grid-template-columns:1fr;}}
      .ig-cell{
        padding:1.3em 1.45em;border-radius:0.88em;background:var(--ig-bg);border:1px solid var(--ig-bd2);
        box-shadow:0 1px 3px rgba(16,24,20,.04);display:flex;flex-direction:column;gap:0.92em;
      }
      .ig-cell-top{
        display:flex;align-items:center;justify-content:space-between;gap:0.7em;
        padding-bottom:0.75em;border-bottom:1px solid var(--ig-bd);
      }
      .ig-tag{font-size:0.78em;font-weight:800;padding:0.26em 0.68em;border-radius:0.45em;letter-spacing:.03em;flex-shrink:0;}
      .ig-tag-TR,.ig-tag-TA,.ig-tag-PR,.ig-tag-IDEA{background:var(--ig-tr-bg);color:var(--ig-tr);}
      .ig-tag-DEV{background:var(--ig-dev-bg);color:var(--ig-dev);}
      .ig-tag-CC,.ig-tag-FC{background:var(--ig-cc-bg);color:var(--ig-cc);}
      .ig-tag-LR{background:var(--ig-lr-bg);color:var(--ig-lr);}
      .ig-tag-GRA{background:var(--ig-gra-bg);color:var(--ig-gra);}
      .ig-tag-GOOD{background:var(--ig-acc-bg);color:var(--ig-acc);}
      .ig-cell-name{font-size:0.98em;font-weight:750;color:var(--ig-ink);}
      .ig-cell-score-wrap{display:inline-flex;align-items:baseline;gap:0.32em;flex-shrink:0;}
      .ig-cell-band-lbl{font-size:0.74em;font-weight:750;text-transform:uppercase;letter-spacing:0.05em;color:var(--ig-ink3);}
      .ig-cell-score{font-size:1.42em;font-weight:850;color:var(--ig-ink);line-height:1;}
      .ig-subs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0.7em 1.2em;}
      .ig-sub-top{display:flex;justify-content:space-between;font-size:0.86em;color:var(--ig-ink2);margin-bottom:0.28em;}
      .ig-sub-top strong{color:var(--ig-ink);font-weight:750;}
      .ig-sub-top strong.weak{color:var(--ig-gra);}
      .ig-sub-track{height:0.30em;border-radius:99px;background:var(--ig-muted);overflow:hidden;}
      .ig-sub-fill{height:100%;border-radius:99px;}
      .ig-cell-cmt{font-size:0.94em;line-height:1.64;color:var(--ig-ink);padding-top:0.1em;}
      .ig-cell-lists{display:flex;flex-direction:column;gap:0.65em;}
      .ig-cell-blk{display:flex;flex-direction:column;gap:0.32em;}
      .ig-cell-blk-hd{font-size:0.78em;font-weight:800;letter-spacing:0.04em;text-transform:uppercase;}
      .ig-cell-blk-hd.is-good{color:var(--ig-acc);}
      .ig-cell-blk-hd.is-fix{color:var(--ig-gra);}
      .ig-cell-ul{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:0.32em;font-size:0.90em;line-height:1.58;color:var(--ig-ink2);}
      .ig-cell-ul li{display:flex;align-items:baseline;gap:0.48em;}
      .ig-cell-ul .ic-good{color:var(--ig-acc);font-weight:800;flex-shrink:0;}
      .ig-cell-ul .ic-fix{color:var(--ig-gra);font-weight:800;flex-shrink:0;}
      .ig-cell-quote{
        padding:0.62em 0.85em;background:var(--ig-sub);border:1px solid var(--ig-bd);
        font-family:var(--ig-serif);font-size:0.90em;font-style:italic;line-height:1.56;color:var(--ig-ink2);
      }
      .ig-cell-quote-lbl{font-family:var(--ig-sans);font-style:normal;font-size:0.84em;font-weight:750;color:var(--ig-ink3);margin-right:0.35em;}
      .ig-cell-foot{
        margin-top:auto;display:flex;align-items:flex-start;justify-content:space-between;gap:0.85em;
        padding-top:0.82em;border-top:1px solid var(--ig-bd);font-size:0.88em;line-height:1.58;color:var(--ig-ink2);
      }
      .ig-cell-foot-txt{display:flex;flex-direction:column;gap:0.35em;min-width:0;}
      .ig-cell-foot strong{color:var(--ig-ink);font-weight:750;}
      .ig-cell-next{color:var(--ig-acc);font-weight:600;}
      .ig-cell-next strong{color:var(--ig-acc);}
      .ig-jump{
        flex-shrink:0;display:inline-flex;align-items:center;gap:0.28em;padding:0.4em 0.86em;border-radius:99px;
        border:1px solid var(--ig-bd2);background:var(--ig-bg);color:var(--ig-ink);font-size:0.90em;font-weight:700;white-space:nowrap;
      }
      @media(hover:hover){.ig-jump:hover{border-color:var(--ig-acc);color:var(--ig-acc);background:var(--ig-acc-bg);}}
      .ig-rubric-roadmap{
        margin-top:1.15em;padding:1em 1.25em;background:var(--ig-bg);border:1px solid var(--ig-bd2);
        display:flex;flex-direction:column;gap:0.5em;
      }
      .ig-rubric-roadmap ol{margin:0;padding-left:1.3em;display:flex;flex-direction:column;gap:0.38em;font-size:0.92em;line-height:1.6;color:var(--ig-ink2);}

      /* 8. Step 3 Clean Split Diff Studio (NO chart/prompt toggle clutter!) */
      .ig-cmp-full{background:var(--ig-bg);font-size:calc(15px * var(--ig-z));}
      .ig-cmp-top{
        padding:0.9em 2.2em;background:var(--ig-sub);border-bottom:1px solid var(--ig-bd);
        display:flex;align-items:center;justify-content:space-between;gap:1em;flex-wrap:wrap;
      }
      .ig-cmp-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));}
      @media(max-width:780px){.ig-cmp-grid{grid-template-columns:1fr;}}
      .ig-cmp-col{display:flex;flex-direction:column;min-width:0;}
      .ig-cmp-col + .ig-cmp-col{border-left:1px solid var(--ig-bd);}
      @media(max-width:780px){.ig-cmp-col + .ig-cmp-col{border-left:none;border-top:1px solid var(--ig-bd);}}
      .ig-cmp-head{
        padding:0.82em 2.2em;border-bottom:1px solid var(--ig-bd);background:var(--ig-bg);
        display:flex;align-items:center;justify-content:space-between;gap:0.8em;flex-wrap:wrap;
      }
      .ig-cmp-col.is-new .ig-cmp-head{background:color-mix(in srgb,var(--ig-acc-bg) 42%,var(--ig-bg));}
      .ig-seg-switch{display:inline-flex;gap:2px;padding:3px;border-radius:9px;background:var(--ig-sub);border:1px solid var(--ig-bd);}
      .ig-seg-btn{padding:4px 11px;border:none;border-radius:6.5px;background:transparent;color:var(--ig-ink2);font-size:0.82em;font-weight:700;}
      .ig-seg-btn.on{background:var(--ig-bg);color:var(--ig-ink);box-shadow:0 1px 2px rgba(16,22,19,.08);}
      .ig-band-line{display:inline-flex;align-items:baseline;gap:0.5em;font-size:0.82em;color:var(--ig-ink3);flex-wrap:wrap;}
      .ig-band-line b{color:var(--ig-ink);font-weight:750;}
      .ig-band-num{font-size:1.22em;font-weight:800;color:var(--ig-tr);line-height:1;}
      .ig-band-num.high{color:var(--ig-acc);}
      .ig-cmp-body{
        padding:1.75em 2.25em 2.5em;font-family:var(--ig-serif);font-size:1.24em;line-height:1.9;
        color:var(--ig-ink);word-break:break-word;text-align:justify;text-justify:inter-word;
      }
      .ig-cmp-body.is-justified{text-align:justify;text-justify:inter-word;hyphens:none;-webkit-hyphens:none;}
      .ig-cmp-body p{margin:0 0 1.12em;text-align:justify;text-justify:inter-word;}
      .ig-cmp-body p:last-child{margin-bottom:0;}
      .ig-v1-del{background:var(--ig-gra-bg);color:var(--ig-gra);text-decoration:line-through;padding:0.05em 0.24em;border-radius:0.26em;}
      .ig-v2-add{background:var(--ig-acc-bg);color:var(--ig-acc);font-weight:600;padding:0.05em 0.28em;border-radius:0.26em;}
      .ig-cmp-empty{margin:1em 2.2em;padding:0.8em 1.1em;border-radius:0.72em;border:1px dashed var(--ig-bd2);background:var(--ig-sub);font-size:0.88em;color:var(--ig-ink2);}
      .ig-v2-banner{margin:1em 2.2em 1.4em;padding:0.85em 1.1em;border-radius:0.78em;border:1px solid color-mix(in srgb,var(--ig-acc) 30%,transparent);background:var(--ig-acc-bg);font-size:0.88em;color:var(--ig-ink);display:flex;flex-direction:column;gap:0.45em;}

      @media(max-width:680px){
        .ig-doc-header,.ig-filters-bar,.ig-ceil-bar,.ig-paper,.ig-paper-foot,.ig-rubric-sec,.ig-unmatched{padding-inline:1.2em;}
        .ig-bar{padding:8px 12px;}
      }
      .ig-loading{
        display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;
        padding:10px 14px;border-radius:16px;
        background:var(--surface,#FDFBF6);
        border:1px solid color-mix(in srgb,var(--accent,#4E724D) 26%,var(--border,rgba(36,34,31,.12)));
        box-shadow:0 2px 0 var(--lip-btn,#D4D7CF),0 8px 20px -10px rgba(36,34,31,.12);
        font-family:'Plus Jakarta Sans',system-ui,sans-serif;font-size:13.2px;font-weight:650;color:var(--ink,#24221F);
      }
      .ig-loading-l{display:flex;align-items:center;gap:10px;min-width:0;}
      .ig-loading-mark{
        width:34px;height:34px;border-radius:11px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;overflow:hidden;
        background:var(--accent-soft,#E4EDE0);border:1px solid color-mix(in srgb,var(--accent,#4E724D) 22%,transparent);
        padding:2px;
      }
      .ig-loading-mark img{width:100%;height:100%;object-fit:contain;display:block;}
      .ig-loading-open{
        display:inline-flex;align-items:center;gap:5px;
        border:1px solid color-mix(in srgb,var(--accent,#4E724D) 32%,transparent);
        background:var(--accent-soft,#E4EDE0);color:var(--accent,#4E724D);
        font-family:inherit;font-size:12px;font-weight:750;padding:6px 13px;border-radius:99px;cursor:pointer;white-space:nowrap;
        transition:background-color 140ms ease,color 140ms ease,transform 140ms ease;
      }
      @media(hover:hover){.ig-loading-open:hover{background:var(--accent,#4E724D);color:var(--accent-ink,#FDFBF6);}}
      .ig-spin{width:14px;height:14px;border-radius:50%;border:2px solid color-mix(in srgb,var(--accent,#4E724D) 22%,transparent);border-top-color:var(--accent,#4E724D);animation:igSpin .85s linear infinite;flex-shrink:0;}
      @keyframes igSpin{to{transform:rotate(360deg);}}
      @keyframes igSceneBreath{0%,100%{transform:scale(1.01);}50%{transform:scale(1.055);}}
      @keyframes igTotoroBob{0%,100%{transform:translateY(0);}50%{transform:translateY(-3px);}}
      @keyframes igPulseDot{0%,100%{transform:scale(1);opacity:1;}50%{transform:scale(1.55);opacity:.38;}}
      @keyframes igScanBar{0%{transform:translateX(-100%);}100%{transform:translateX(220%);}}

      /* 9. V14 Studio Ghibli Washi Examiner Modal (100% Native to Totoro Theme) */
      dialog.ig-tgd{
        --tgd-bg:var(--surface,#FDFBF6);
        --tgd-sub:var(--surface-panel,#FAF7F0);
        --tgd-muted:var(--surface-muted,#EAE0D1);
        --tgd-ink:var(--ink,#24221F);
        --tgd-ink2:var(--ink-2,#524D45);
        --tgd-ink3:var(--ink-3,#766F64);
        --tgd-bd:var(--border,rgba(36,34,31,.115));
        --tgd-bd2:var(--border-strong,rgba(36,34,31,.2));
        --tgd-acc:var(--accent,#4E724D);
        --tgd-acc2:var(--accent-2,#72966E);
        --tgd-acc-bg:var(--accent-soft,#E4EDE0);
        --tgd-gold:var(--streak,#7D4E1D);
        margin:auto;padding:0;border:1px solid var(--tgd-bd);border-radius:24px;
        width:min(490px,calc(100vw - 26px));max-height:calc(100dvh - 28px);
        background:var(--tgd-bg);color:var(--tgd-ink);
        box-shadow:0 3px 0 var(--lip-card,#D1D4CC),0 28px 70px -16px rgba(24,22,18,.34),0 6px 18px rgba(24,22,18,.08);
        font-family:'Plus Jakarta Sans',system-ui,-apple-system,sans-serif;
        overflow:auto;
        opacity:0;
        transition-property:opacity,transform,display,overlay;
        transition-duration:280ms;
        transition-timing-function:cubic-bezier(.22,1,.36,1);
        transition-behavior:allow-discrete;
      }
      @media(prefers-reduced-motion:no-preference){
        dialog.ig-tgd{transform:translateY(14px) scale(.96);}
      }
      [data-theme="dark"] dialog.ig-tgd,body.dark-mode dialog.ig-tgd{
        --tgd-bg:var(--surface,#272520);
        --tgd-sub:var(--surface-panel,#1D1B17);
        --tgd-muted:var(--surface-muted,#2F2C26);
        --tgd-ink:var(--ink,#F5F1E9);
        --tgd-ink2:var(--ink-2,#C2BAAC);
        --tgd-ink3:var(--ink-3,#9C9486);
        --tgd-bd:var(--border,rgba(245,241,233,.14));
        --tgd-bd2:var(--border-strong,rgba(245,241,233,.22));
        --tgd-acc:var(--accent,#8AB886);
        --tgd-acc2:var(--accent-2,#A6D0A2);
        --tgd-acc-bg:rgba(138,184,134,.15);
        box-shadow:0 3px 0 rgba(0,0,0,.55),0 30px 76px -12px rgba(0,0,0,.72),0 0 0 1px rgba(138,184,134,.14);
      }
      dialog.ig-tgd:modal{overscroll-behavior:contain;}
      dialog.ig-tgd::backdrop{
        overflow:hidden;overscroll-behavior:contain;
        background-color:rgba(20,24,19,0);backdrop-filter:blur(0px);
        transition-property:background-color,backdrop-filter,display,overlay;
        transition-duration:280ms;transition-timing-function:ease-out;transition-behavior:allow-discrete;
      }
      dialog.ig-tgd[open]:not([data-closing]){display:flex;flex-direction:column;opacity:1;}
      @starting-style{dialog.ig-tgd[open]:not([data-closing]){opacity:0;}}
      @media(prefers-reduced-motion:no-preference){
        dialog.ig-tgd[open]:not([data-closing]){transform:translateY(0) scale(1);}
        @starting-style{dialog.ig-tgd[open]:not([data-closing]){transform:translateY(14px) scale(.96);}}
      }
      dialog.ig-tgd[open]:not([data-closing])::backdrop{background-color:rgba(20,24,19,.52);backdrop-filter:blur(8px);}
      @starting-style{dialog.ig-tgd[open]:not([data-closing])::backdrop{background-color:rgba(20,24,19,0);backdrop-filter:blur(0px);}}
      @media(prefers-reduced-motion:reduce){
        dialog.ig-tgd,dialog.ig-tgd::backdrop{transition-duration:100ms;}
        .ig-tgd-dot,.ig-tgd-hero-img,.ig-tgd-avatar-img,.ig-tgd-scan,.ig-spin{animation:none!important;}
        .ig-btn:active{transform:none;}
      }

      /* Ghibli Study Desk Hero Scene */
      .ig-tgd-hero{
        position:relative;width:100%;height:192px;overflow:hidden;flex-shrink:0;
        background:#2E362A;
      }
      .ig-tgd-hero-img{
        width:100%;height:100%;object-fit:cover;object-position:center 38%;display:block;
        animation:igSceneBreath 18s ease-in-out infinite;
      }
      .ig-tgd-hero-scrim{
        position:absolute;inset:0;pointer-events:none;
        background:
          linear-gradient(180deg,rgba(24,22,18,.34) 0%,rgba(24,22,18,.04) 36%,rgba(24,22,18,0) 60%,color-mix(in srgb,var(--tgd-bg) 96%,transparent) 100%);
      }
      .ig-tgd-top{
        position:absolute;top:13px;left:16px;right:16px;z-index:2;
        display:flex;align-items:center;justify-content:space-between;gap:10px;
      }
      .ig-tgd-eyebrow{
        display:inline-flex;align-items:center;gap:7px;padding:5px 11px;border-radius:99px;
        background:rgba(253,251,246,.88);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);
        border:1px solid rgba(36,34,31,.1);color:#355534;
        font-size:10.5px;font-weight:800;letter-spacing:.065em;text-transform:uppercase;
        box-shadow:0 2px 10px rgba(20,24,19,.12);
      }
      [data-theme="dark"] .ig-tgd-eyebrow,body.dark-mode .ig-tgd-eyebrow{
        background:rgba(28,26,22,.82);border-color:rgba(245,241,233,.16);color:#A6D0A2;
      }
      .ig-tgd-dot{width:6px;height:6px;border-radius:99px;background:currentColor;animation:igPulseDot 1.6s ease-in-out infinite;}
      .ig-tgd-time{
        font-family:'JetBrains Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;
        padding:5px 10px;border-radius:99px;
        background:rgba(253,251,246,.88);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);
        border:1px solid rgba(36,34,31,.1);color:#24221F;font-size:11.5px;font-weight:800;
        box-shadow:0 2px 10px rgba(20,24,19,.12);
      }
      [data-theme="dark"] .ig-tgd-time,body.dark-mode .ig-tgd-time{
        background:rgba(28,26,22,.82);border-color:rgba(245,241,233,.16);color:#F5F1E9;
      }

      /* Botanical Progress Rail right below Hero */
      .ig-tgd-rail{
        width:100%;height:3.5px;background:color-mix(in srgb,var(--tgd-acc) 14%,var(--tgd-sub));overflow:hidden;flex-shrink:0;
      }
      .ig-tgd-bar{
        height:100%;width:16%;border-radius:0 99px 99px 0;
        background:linear-gradient(90deg,var(--tgd-acc),var(--tgd-acc2));
        transition:width 720ms cubic-bezier(.22,1,.36,1);
      }

      /* Warm Washi Header with Totoro Professor Medallion */
      .ig-tgd-head{
        padding:16px 22px 10px;display:flex;align-items:center;gap:14px;text-align:left;
      }
      .ig-tgd-avatar{
        position:relative;width:58px;height:58px;border-radius:18px;flex-shrink:0;
        background:linear-gradient(155deg,var(--tgd-acc-bg),var(--tgd-sub));
        border:1.5px solid color-mix(in srgb,var(--tgd-acc) 32%,var(--tgd-bd));
        box-shadow:0 3px 0 color-mix(in srgb,var(--tgd-acc) 18%,transparent),0 8px 18px -6px rgba(36,34,31,.16);
        display:flex;align-items:center;justify-content:center;padding:4px;overflow:visible;
      }
      .ig-tgd-avatar-img{
        width:100%;height:100%;object-fit:contain;display:block;
        filter:drop-shadow(0 3px 5px rgba(36,34,31,.18));
        animation:igTotoroBob 3s ease-in-out infinite;
      }
      .ig-tgd-hd{display:flex;flex-direction:column;gap:3px;min-width:0;flex:1;}
      .ig-tgd-title{margin:0;font-size:17.5px;font-weight:800;letter-spacing:-0.024em;line-height:1.28;color:var(--tgd-ink);}
      .ig-tgd-sub{margin:0;font-size:12.6px;line-height:1.45;color:var(--tgd-ink2);font-weight:520;}

      .ig-tgd-body{padding:4px 22px 18px;display:flex;flex-direction:column;gap:14px;}
      .ig-tgd-crits{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;}
      .ig-tgd-crit{
        position:relative;overflow:hidden;padding:9px 6px;border-radius:13px;
        background:var(--tgd-sub);border:1px solid var(--tgd-bd);
        box-shadow:0 1.5px 0 var(--tgd-bd);
        display:flex;flex-direction:column;align-items:center;gap:2px;
        transition:border-color 220ms ease,background-color 220ms ease,transform 220ms ease;
      }
      .ig-tgd-crit-code{font-size:12px;font-weight:850;letter-spacing:.03em;color:var(--tgd-ink3);transition:color 200ms ease;}
      .ig-tgd-crit-lbl{font-size:10.2px;font-weight:600;color:var(--tgd-ink3);white-space:nowrap;}
      .ig-tgd-crit.is-active{
        background:var(--tgd-bg);border-color:var(--tgd-acc);transform:translateY(-1px);
        box-shadow:0 2px 0 color-mix(in srgb,var(--tgd-acc) 28%,transparent),0 8px 18px -6px color-mix(in srgb,var(--tgd-acc) 24%,transparent);
      }
      .ig-tgd-crit.is-active .ig-tgd-crit-code{color:var(--tgd-acc);}
      .ig-tgd-crit.is-active .ig-tgd-crit-lbl{color:var(--tgd-ink2);}
      .ig-tgd-crit.is-done{background:var(--tgd-acc-bg);border-color:color-mix(in srgb,var(--tgd-acc) 36%,transparent);}
      .ig-tgd-crit.is-done .ig-tgd-crit-code,.ig-tgd-crit.is-done .ig-tgd-crit-lbl{color:var(--tgd-acc);}
      .ig-tgd-scan{
        display:none;position:absolute;inset:auto 0 0 0;height:2.5px;width:52%;
        background:linear-gradient(90deg,transparent,var(--tgd-acc),transparent);
        animation:igScanBar 1.35s ease-in-out infinite;
      }
      .ig-tgd-crit.is-active .ig-tgd-scan{display:block;}

      .ig-tgd-steps{list-style:none;margin:0;padding:4px 2px 0;display:flex;flex-direction:column;gap:0;}
      .ig-tgd-step{
        position:relative;display:flex;align-items:center;gap:11px;padding:7px 0;
        font-size:12.8px;line-height:1.42;color:var(--tgd-ink3);font-weight:550;transition:color 200ms ease;
      }
      .ig-tgd-step:not(:last-child)::before{
        content:"";position:absolute;left:9.5px;top:27px;bottom:-7px;width:1.5px;background:var(--tgd-bd);
        transition:background-color 240ms ease;
      }
      .ig-tgd-step.is-done:not(:last-child)::before{background:color-mix(in srgb,var(--tgd-acc) 45%,transparent);}
      .ig-tgd-step.is-active{color:var(--tgd-ink);font-weight:720;}
      .ig-tgd-step.is-done{color:var(--tgd-ink2);font-weight:600;}
      .ig-tgd-ico{
        position:relative;z-index:1;width:20px;height:20px;border-radius:99px;
        display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;
        font-size:10.5px;font-weight:800;background:var(--tgd-bg);border:1.5px solid var(--tgd-bd2);color:var(--tgd-ink3);
      }
      .ig-tgd-step.is-done .ig-tgd-ico{background:var(--tgd-acc);border-color:var(--tgd-acc);color:#FDFBF6;}
      .ig-tgd-step.is-active .ig-tgd-ico{background:var(--tgd-acc-bg);border-color:var(--tgd-acc);}

      .ig-tgd-foot{
        padding:12px 22px 14px;border-top:1px solid var(--tgd-bd);background:var(--tgd-sub);
        display:flex;align-items:center;justify-content:space-between;gap:12px;
      }
      .ig-tgd-note{font-size:11.8px;color:var(--tgd-ink3);font-weight:550;min-width:0;}
      .ig-tgd-min{
        flex-shrink:0;display:inline-flex;align-items:center;gap:5px;
        border:1px solid var(--tgd-bd2);background:var(--tgd-bg);color:var(--tgd-ink2);
        box-shadow:0 1.5px 0 var(--tgd-bd);
        font-family:inherit;font-size:12px;font-weight:720;padding:6px 13px;border-radius:99px;cursor:pointer;white-space:nowrap;
        transition:border-color 140ms ease,color 140ms ease,background-color 140ms ease;
      }
      @media(hover:hover){.ig-tgd-min:hover{border-color:var(--tgd-acc);color:var(--tgd-acc);background:var(--tgd-acc-bg);}}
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

  function pillarMeta(pillar, isTask1, isSpeaking) {
    const p = String(pillar || 'LR').toUpperCase();
    const map = {
      IDEA: { key: 'IDEA', short: isSpeaking ? 'Góc nhìn' : (isTask1 ? 'Overview' : 'Ý tưởng'), label: isSpeaking ? 'Góc nhìn & Trọng tâm (FC)' : (isTask1 ? 'Overview & Ý chính (TA)' : 'Ý tưởng (Idea · TR)'), color: 'var(--ig-tr)', bg: 'var(--ig-tr-bg)' },
      DEV:  { key: 'DEV',  short: isSpeaking ? 'Mở rộng'  : (isTask1 ? 'Số liệu'  : 'Triển khai ý'), label: isSpeaking ? 'Mở rộng ý nói (FC)' : (isTask1 ? 'So sánh số liệu (TA)' : 'Triển khai ý (Develop · TR)'), color: 'var(--ig-dev)', bg: 'var(--ig-dev-bg)' },
      CC:   { key: 'CC',   short: isSpeaking ? 'Trôi chảy' : 'Mạch lạc', label: isSpeaking ? 'Trôi chảy & Liên kết (FC)' : 'Mạch lạc (Coherence · CC)', color: 'var(--ig-cc)', bg: 'var(--ig-cc-bg)' },
      LR:   { key: 'LR',   short: 'Từ vựng', label: 'Từ vựng (Lexical · LR)', color: 'var(--ig-lr)', bg: 'var(--ig-lr-bg)' },
      GRA:  { key: 'GRA',  short: 'Ngữ pháp', label: 'Ngữ pháp (Grammar · GRA)', color: 'var(--ig-gra)', bg: 'var(--ig-gra-bg)' },
    };
    return map[p] || map.LR;
  }

  function fmtFormulaHtml(formula) {
    const raw = String(formula || '').trim();
    if (!raw) return '';
    const highlighted = esc(raw).replace(/\[([^\]]{1,48})\]/g, '<span class="ig-slot">[$1]</span>');
    return `<div class="ig-formula"><span class="ig-formula-lbl">Khung mẫu</span><span class="ig-formula-txt">${highlighted}</span></div>`;
  }

  function inferPillar(u) {
    const raw = String(u?.pillar || '').toUpperCase().trim();
    if (['IDEA', 'DEV', 'CC', 'LR', 'GRA'].includes(raw)) return raw;
    const cat = String(u?.category || 'LR').toUpperCase();
    if (cat === 'GRA') return 'GRA';
    if (cat === 'FC') {
      const t = `${u?.titleVi || ''} ${u?.noteVi || ''}`.toLowerCase();
      if (/xã hội|khái quát|góc nhìn|cá nhân|part 3/.test(t)) return 'IDEA';
      if (/mở rộng|chiều sâu|ví dụ|p\.e\.e\.c|a\.r\.e/.test(t)) return 'DEV';
      return 'CC';
    }
    if (cat === 'CC') return 'CC';
    if (cat === 'TR' || cat === 'TA') {
      const t = `${u?.titleVi || ''} ${u?.noteVi || ''}`.toLowerCase();
      return /triển khai|develop|domino|so sánh|số liệu|dẫn chứng|ví dụ/.test(t) ? 'DEV' : 'IDEA';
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
    const isTask1 = report?.mode === 'task1' || String(report?.criteria?.tr?.short || '').toUpperCase() === 'TA';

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
            { label: 'Overview', score: cl(ck.hasTask1Overview === false ? Math.min(base, 5.5) : base + 0.5) },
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
    if (/\s/.test(needle) || /\.{2,}|…/.test(needle)) {
      try {
        const pattern = /\.{2,}|…/.test(needle)
          ? needle.split(/\s*(?:\.{2,}|…)\s*/).filter(Boolean).map((p) => escRe(p).replace(/\s+/g, '\\s+')).join('[\\s\\S]{0,75}?')
          : escRe(needle).replace(/\s+/g, '\\s+');
        const flexRe = new RegExp(pattern, 'gi');
        let fm;
        while ((fm = flexRe.exec(text)) !== null) {
          const s = fm.index;
          const e = s + fm[0].length;
          if (e - s <= 280 && !overlaps(s, e)) {
            usedList.push({ s, e });
            return { start: s, end: e, matchedOriginal: text.slice(s, e) };
          }
        }
      } catch (_) {}
    }
    return { start: -1, end: -1, matchedOriginal: needle };
  }

  function extractSentences(text) {
    const src = String(text || '').trim();
    if (!src) return [];
    const paras = src.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    const out = [];
    paras.forEach((p, pIdx) => {
      const chunks = p.match(/[^.!?\n]+(?:[.!?]+|$)/g) || [p];
      chunks.forEach((ch) => {
        const s = ch.trim();
        if (s.length >= 12) out.push({ text: s, paraIdx: pIdx, words: s.split(/\s+/).filter(Boolean).length });
      });
    });
    return out;
  }

  function pickAnchorByRole(text, role, avoidSet, candidates, avoidContains) {
    const src = String(text || '').trim();
    if (!src) return '';
    const avoid = avoidSet || new Set();
    const avoidSubs = Array.isArray(avoidContains) ? avoidContains.filter((s) => s && s.length >= 3) : [];
    const notUsed = (s) => s && s.length >= 3 && !avoid.has(s.toLowerCase());
    const noCollision = (s) => {
      const low = s.toLowerCase();
      return !avoidSubs.some((sub) => low.includes(sub) || sub.includes(low));
    };

    if (role === 'phrase' && Array.isArray(candidates) && candidates.length) {
      const low = src.toLowerCase();
      for (const cand of candidates) {
        const c = String(cand || '').trim();
        if (c.length < 3) continue;
        const idx = low.indexOf(c.toLowerCase());
        if (idx >= 0) {
          const verbatim = src.slice(idx, idx + c.length);
          if (notUsed(verbatim) && noCollision(verbatim)) return verbatim;
        }
      }
    }

    const sents = extractSentences(src);
    if (!sents.length) return '';
    const pickFirst = (list) => {
      const clean = list.find((s) => notUsed(s.text) && noCollision(s.text));
      if (clean) return clean.text;
      const fresh = list.find((s) => notUsed(s.text));
      return fresh ? fresh.text : (list[0] ? list[0].text : '');
    };

    if (role === 'opening') return pickFirst([sents[0], ...sents.slice(1)]);
    if (role === 'conclusion') return pickFirst([sents[sents.length - 1], ...sents.slice(0, -1).reverse()]);
    if (role === 'numeric') {
      const numBody = sents.filter((s, i) => i > 0 && /\d/.test(s.text));
      if (numBody.length) return pickFirst(numBody);
      const anyNum = sents.filter((s) => /\d/.test(s.text));
      if (anyNum.length) return pickFirst(anyNum);
    }
    if (role === 'personal') {
      const pers = sents.filter((s) => /\b(I|I'm|I've|I'd|my|me|myself)\b/i.test(s.text));
      if (pers.length) return pickFirst(pers);
    }
    if (role === 'simple') {
      const complexRe = /\b(although|though|even though|whereas|while|because|since|unless|despite|in spite of|which|who|whom|whose|provided that)\b/i;
      const simples = sents.filter((s) => s.words >= 7 && s.words <= 24 && !complexRe.test(s.text));
      if (simples.length) return pickFirst(simples);
    }
    if (role === 'mid') {
      const midIdx = Math.max(1, Math.min(sents.length - 1, Math.floor(sents.length / 2)));
      return pickFirst([sents[midIdx], ...sents.slice(midIdx + 1), ...sents.slice(0, midIdx).reverse()]);
    }
    // Default 'body': prefer paragraph 2+, else middle sentence
    const bodySents = sents.filter((s) => s.paraIdx >= 1);
    if (bodySents.length) return pickFirst(bodySents);
    const midIdx = Math.min(sents.length - 1, Math.max(0, Math.floor(sents.length / 2)));
    return pickFirst([sents[midIdx], ...sents]);
  }

  function applyCeilingBreakerUpgrades(report, rawText, rawUpgrades) {
    if (!rawText) return rawUpgrades;
    const isSpeaking = report?.skill === 'speaking';
    const isTask1 = !isSpeaking && (report?.mode === 'task1' || String(report?.criteria?.tr?.short || '').toUpperCase() === 'TA');
    const isBody = !isSpeaking && report?.mode === 'body';
    const ck = report?.checklist || {};
    const tel = report?.telemetry || {};
    const caps = Array.isArray(report?.capsApplied) ? report.capsApplied : [];
    const hasCap = (re) => caps.some((c) => re.test(String(c || '')));
    const words = Number(tel.wordCount || rawText.split(/\s+/).filter(Boolean).length);
    const paras = Number(tel.paragraphCount || rawText.split(/\n{2,}/).filter(Boolean).length || 1);
    const spPart = [1, 2, 3].includes(Number(tel.part)) ? Number(tel.part) : 2;

    const specs = [];

    if (!isSpeaking && isTask1) {
      // 1. Task 1 Missing / Weak Overview (TA <= 6.0 -> 7.0+) — inline insertion right after Paragraph 1!
      const taBand = Number(report?.criteria?.tr?.band ?? 9);
      const taBlocker = report?.criteria?.tr?.blockerVi || report?.nextBandBlockerVi || 'Thiếu đoạn Overview rõ ràng nên bị chặn ở trần TA ≤ 6.0.';
      const hasOverviewUp = (rawUpgrades || []).some((u) => inferPillar(u) === 'IDEA' || /overview|overall|tổng quan/i.test(`${u?.titleVi || ''} ${u?.noteVi || ''} ${u?.hintVi || ''}`));
      const missingOverview = ck.hasTask1Overview === false
        || !/\b(overall|in summary|in general|generally speaking|to sum up|to summari[sz]e|broadly speaking|in overview)\b/i.test(rawText)
        || (taBand <= 6 && (/overview|tổng quan|khái quát|xu hướng chính/i.test(taBlocker) || hasOverviewUp));
      if (missingOverview) {
        specs.push({
          id: 't1_overview',
          badge: 'Phá trần TA ≤ 6 → 7+',
          pillar: 'IDEA',
          category: 'TA',
          anchorRole: 'opening',
          isInsertion: true,
          insertAfterPara: 0,
          matches: (u) => inferPillar(u) === 'IDEA' || /overview|overall|tổng quan/i.test(`${u?.titleVi || ''} ${u?.noteVi || ''} ${u?.hintVi || ''}`),
          build: (anchor) => ({
            original: anchor,
            pillar: 'IDEA',
            category: 'TA',
            isInsertion: true,
            insertAfterPara: 0,
            titleVi: 'Thiếu đoạn Overview · Bổ sung ngay sau Mở bài',
            ruleLines: [
              `Bài đang vướng trần **TA ≤ 6.0** (thiếu Overview rõ ràng) — ${taBlocker}`,
              'Đoạn em viết ở ô dưới sẽ được **chèn tự động ngay sau Mở bài** (không xóa câu mở bài). Tóm tắt 2 xu hướng lớn nhất & điểm nổi bật nhất, không liệt kê số liệu vụn.',
            ],
            formula: 'Overall, while [Nhóm tăng] rose markedly, [Nhóm giảm] declined, with [Điểm cao/thấp nhất].',
            upgraded: 'Overall, while [nhóm tăng] rose markedly over the period, [nhóm giảm] experienced a downward trend, with [điểm cao/thấp nổi bật nhất].',
            noteVi: 'Có đoạn Overview rõ ràng giúp phá vỡ trần TA ≤ 6.0 để mở khóa Band 7.0+ theo chuẩn Cambridge May 2023.',
          }),
        });
      }

      // 2. Task 1 Data Accuracy / Comparison (TA <= 6.0 -> 7.0+)
      if (ck.task1DataAccurate === false || hasCap(/số liệu|chưa hoàn toàn chính xác/i)) {
        specs.push({
          id: 't1_data_compare',
          badge: 'Phá trần TA ≤ 6 → 7+',
          pillar: 'DEV',
          category: 'TA',
          anchorRole: 'numeric',
          matches: (u) => inferPillar(u) === 'DEV' || /số liệu|so sánh|chính xác|compar|data/i.test(`${u?.titleVi || ''} ${u?.noteVi || ''}`),
          build: (anchor) => ({
            original: anchor,
            pillar: 'DEV',
            category: 'TA',
            titleVi: 'Chuẩn hóa số liệu & nâng cấp câu so sánh',
            ruleLines: [
              'Trần **TA ≤ 6.0** xuất hiện khi số liệu hoặc phép so sánh chưa khớp hoàn toàn với biểu đồ gốc.',
              'Đối chiếu lại đúng mốc đơn vị/năm trên biểu đồ, rồi ghép 2 đối tượng bằng phép so sánh trực tiếp (`whereas`, `nearly double`, `by contrast`).',
            ],
            formula: 'Group A stood at [X], whereas Group B was significantly lower/higher at [Y] (nearly [N] times as high).',
            upgraded: `${anchor} — (đối chiếu lại số liệu biểu đồ và gộp thêm vế so sánh đối chiếu bằng "whereas / compared to")`,
            noteVi: 'Số liệu chính xác đi kèm so sánh sắc nét là điều kiện cốt lõi để vượt TA 6.0 lên 7.0+.',
          }),
        });
      }

      // 3. Task 1 Single-Block Paragraphing (CC <= 6.0 -> 7.0+)
      if (words >= 110 && paras < 2) {
        specs.push({
          id: 't1_para_block',
          badge: 'Phá trần CC ≤ 6 → 7+',
          pillar: 'CC',
          category: 'CC',
          anchorRole: 'mid',
          matches: (u) => inferPillar(u) === 'CC' && /đoạn|paragraph|tách|bố cục/i.test(`${u?.titleVi || ''} ${u?.noteVi || ''}`),
          build: (anchor) => ({
            original: anchor,
            pillar: 'CC',
            category: 'CC',
            titleVi: 'Tách đoạn rõ ràng (Intro · Overview · Body)',
            ruleLines: [
              'Bài Task 1 đang viết liền thành **1 khối duy nhất**, nên bị chặn ở trần **CC ≤ 6.0** theo May 2023.',
              'Xuống dòng tách thành 3–4 đoạn ngắn: `Mở bài (1 câu)` → `Overview (2 câu)` → `Body 1` → `Body 2` để giám khảo quét ý tức thì.',
            ],
            steps: ['Intro (paraphrase đề)', 'Overview (2 xu hướng lớn)', 'Body 1 (nhóm 1)', 'Body 2 (nhóm 2)'],
            formula: '[Kết thúc nhóm 1]. ↵↵ Turning to [Nhóm 2], ...',
            upgraded: `\n\nTurning to the remaining figures, ${anchor.charAt(0).toLowerCase()}${anchor.slice(1)}`,
            noteVi: 'Tách đoạn theo nhóm số liệu hợp lý giúp mở khóa CC Band 7.0–8.0.',
          }),
        });
      }

      // 4. Task 1 Underlength (< 130w when capped or genuinely short report >= 50w)
      if (hasCap(/quá ngắn|hơi ngắn|thiếu độ dài/i) || (words >= 50 && words < 130 && Number(report?.criteria?.tr?.band ?? 7) <= 6)) {
        specs.push({
          id: 't1_length',
          badge: `Phá trần TA (${words}/150w)`,
          pillar: 'DEV',
          category: 'TA',
          anchorRole: 'conclusion',
          matches: (u) => inferPillar(u) === 'DEV' && /ngắn|mở rộng|bổ sung số liệu/i.test(`${u?.titleVi || ''} ${u?.noteVi || ''}`),
          build: (anchor) => ({
            original: anchor,
            pillar: 'DEV',
            category: 'TA',
            titleVi: 'Bổ sung chi tiết so sánh vượt mốc 150 từ',
            ruleLines: [
              `Bài mới đạt **${words}/150 từ** nên thiếu dữ liệu minh họa để lên Band 7.0+.`,
              'Giữ nguyên câu này và viết thêm 1–2 câu nêu nhóm số liệu nổi bật hoặc mốc thay đổi lớn nhất còn thiếu.',
            ],
            formula: `${anchor} In addition, [Nhóm còn lại] experienced a notable shift from [X] to [Y].`,
            upgraded: `${anchor} In contrast, [nhóm còn lại] showed a marked change from [X] to [Y] over the same period.`,
            noteVi: 'Đủ độ sâu số liệu (≥ 150 từ) giúp xóa bỏ trần thiếu bằng chứng ở cả TA, LR và GRA.',
          }),
        });
      }
    }

    if (!isSpeaking && !isTask1 && !isBody) {
      // 1. Task 2 Missing Prompt Parts (TR <= 5.0 -> 6.5+)
      if (ck.answersAllPromptParts === false || hasCap(/đủ mọi vế đề/i)) {
        const missingLbl = tel.promptSpec?.label || 'cả hai vế của đề bài';
        specs.push({
          id: 't2_all_parts',
          badge: 'Phá trần TR ≤ 5 → 6.5+',
          pillar: 'IDEA',
          category: 'TR',
          anchorRole: 'opening',
          matches: (u) => inferPillar(u) === 'IDEA' && /vế đề|yêu cầu đề|both views|đủ ý/i.test(`${u?.titleVi || ''} ${u?.noteVi || ''}`),
          build: (anchor) => ({
            original: anchor,
            pillar: 'IDEA',
            category: 'TR',
            titleVi: 'Bổ sung đầy đủ mọi vế yêu cầu của đề',
            ruleLines: [
              `Bài đang vướng trần nặng **TR ≤ 5.0** vì chưa trả lời trọn vẹn **${missingLbl}**.`,
              'Hãy cập nhật câu Thesis ở Mở bài để bao quát ĐỦ mọi vế đề, và bảo đảm mỗi vế có một đoạn Body phân tích riêng.',
            ],
            formula: 'While [vế đề 1] has certain merits, I believe [vế đề 2 / lập trường chính] because [lý do cốt lõi].',
            upgraded: `${anchor} While [vế 1] warrants consideration, this essay contends that [vế 2 / quan điểm rõ ràng].`,
            noteVi: 'Trả lời đủ mọi vế của đề bài là bước đầu tiên để thoát ngay khỏi trần TR ≤ 5.0.',
          }),
        });
      }

      // 2. Task 2 Unclear Position Throughout (TR <= 6.0 -> 7.0+)
      if (ck.clearPositionThroughout === false || hasCap(/quan điểm|position/i)) {
        specs.push({
          id: 't2_position',
          badge: 'Phá trần TR ≤ 6 → 7+',
          pillar: 'IDEA',
          category: 'TR',
          anchorRole: ck.answersAllPromptParts === false ? 'conclusion' : 'opening',
          matches: (u) => inferPillar(u) === 'IDEA' && /quan điểm|lập trường|thesis|position/i.test(`${u?.titleVi || ''} ${u?.noteVi || ''}`),
          build: (anchor) => ({
            original: anchor,
            pillar: 'IDEA',
            category: 'TR',
            titleVi: 'Chốt lập trường sắc nét xuyên suốt bài',
            ruleLines: [
              'Chuẩn May 2023 Band 7 yêu cầu **clear position throughout the response** — nếu Mở bài/Kết bài trung lập sẽ bị chặn ở **TR ≤ 6.0**.',
              'Đừng chỉ viết "there are both advantages and disadvantages"; hãy khẳng định rõ em nghiêng về vế nào và vì sao.',
            ],
            formula: 'Although [mặt đối lập], I firmly contend that [lập trường rõ ràng] due to [lý do 1] and [lý do 2].',
            upgraded: `Although both perspectives hold merit, I firmly contend that [lập trường cụ thể của em] because [lý do chính].`,
            noteVi: 'Lập trường nhất quán từ Mở bài → Body → Kết bài giúp mở khóa trực tiếp TR Band 7.0+.',
          }),
        });
      }

      // 3. Task 2 Logic Gaps A -> B -> C (TR <= 6.0 -> 7.0+)
      if (ck.logicGapsFound === true || hasCap(/bước nhảy logic|A → B → C/i)) {
        specs.push({
          id: 't2_logic_abc',
          badge: 'Phá trần TR ≤ 6 → 7+',
          pillar: 'DEV',
          category: 'TR',
          anchorRole: 'body',
          matches: (u) => inferPillar(u) === 'DEV' || /logic|a\s*→\s*b|cơ chế|triển khai|giải thích/i.test(`${u?.titleVi || ''} ${u?.noteVi || ''}`),
          build: (anchor) => ({
            original: anchor,
            pillar: 'DEV',
            category: 'TR',
            titleVi: 'Chèn mắt xích giải thích cơ chế A → B → C',
            ruleLines: [
              'Bài đang bị chặn ở **TR ≤ 6.0** vì có bước nhảy logic từ nguyên nhân (`A`) thẳng sang kết quả (`C`) mà thiếu cơ chế giải thích (`B`).',
              'Giữ ý chính rồi thêm 1 câu giải thích *"tại sao / bằng cơ chế nào"* (`This is primarily because...`) trước khi chốt hệ quả (`Consequently,...`).',
            ],
            steps: ['A (Luận điểm gốc)', 'B (Cơ chế trung gian: vì sao xảy ra?)', 'C (Hệ quả thực tế)'],
            formula: '[Câu A]. This is primarily because [Cơ chế B], which inevitably leads to [Hệ quả C].',
            upgraded: `${anchor} This is primarily because [giải thích cơ chế B], which in turn leads to [hệ quả C].`,
            noteVi: 'Triển khai đủ mạch nhân quả A → B → C giúp bài đạt "well-extended and supported ideas" chuẩn TR Band 7.0+.',
          }),
        });
      }

      // 4. Task 2 Paragraphing < 3 (CC <= 5.0 / 6.0 -> 7.0+)
      if (words >= 120 && paras < 3) {
        const capLv = paras < 2 ? '5' : '6';
        specs.push({
          id: 't2_paragraphing',
          badge: `Phá trần CC ≤ ${capLv} → 7+`,
          pillar: 'CC',
          category: 'CC',
          anchorRole: 'mid',
          matches: (u) => inferPillar(u) === 'CC' && /đoạn|paragraph|bố cục|tách/i.test(`${u?.titleVi || ''} ${u?.noteVi || ''}`),
          build: (anchor) => ({
            original: anchor,
            pillar: 'CC',
            category: 'CC',
            titleVi: 'Chia lại bố cục 4 đoạn chuẩn IELTS Task 2',
            ruleLines: [
              `Bài mới có **${paras} đoạn**, đang bị khóa trần **CC ≤ ${capLv}.0** theo May 2023 (Band 7+ cần chia đoạn rõ ràng, mỗi đoạn 1 ý trung tâm).`,
              'Hãy tách thành 4 đoạn rõ rệt: `Mở bài` · `Body 1 (luận điểm 1)` · `Body 2 (luận điểm 2)` · `Kết bài` bằng 1 dòng trống giữa các đoạn.',
            ],
            steps: ['Mở bài (Paraphrase + Thesis)', 'Body 1 (Topic sentence + A→B→C)', 'Body 2 (Topic sentence + A→B→C)', 'Kết bài (Chốt lại lập trường)'],
            formula: '[Kết thúc Body 1]. ↵↵ On the other hand / Turning to the second point, [Topic sentence Body 2]...',
            upgraded: `\n\nTurning to the second major consideration, ${anchor.charAt(0).toLowerCase()}${anchor.slice(1)}`,
            noteVi: 'Chia đúng 4 đoạn với 1 chủ đề rõ ràng mỗi đoạn giúp phá vỡ ngay trần CC ≤ 6.0.',
          }),
        });
      }

      // 5. Task 2 Underlength (< 220w when capped or genuinely short essay >= 80w)
      if (hasCap(/quá ngắn|hơi ngắn|thiếu độ dài|chưa đủ độ dài/i) || (words >= 80 && words < 220 && Number(report?.criteria?.tr?.band ?? 7) <= 6)) {
        specs.push({
          id: 't2_length',
          badge: `Phá trần TR (${words}/250w)`,
          pillar: 'DEV',
          category: 'TR',
          anchorRole: 'conclusion',
          matches: (u) => inferPillar(u) === 'DEV' && /ngắn|mở rộng|dẫn chứng|ví dụ/i.test(`${u?.titleVi || ''} ${u?.noteVi || ''}`),
          build: (anchor) => ({
            original: anchor,
            pillar: 'DEV',
            category: 'TR',
            titleVi: 'Mở rộng luận điểm & ví dụ vượt mốc 250 từ',
            ruleLines: [
              `Bài mới đạt **${words}/250 từ**, làm hạn chế độ sâu triển khai ý ở tiêu chí TR.`,
              'Bổ sung 1 câu ví dụ thực tế cụ thể (`For instance, ...`) + 1 câu chốt hệ quả để vượt mốc `250+` từ.',
            ],
            formula: 'For instance, [ví dụ cụ thể], thereby demonstrating that [kết nối lại luận điểm chính].',
            upgraded: `For instance, [ví dụ thực tế gắn với luận điểm trên], which clearly illustrates this impact. ${anchor}`,
            noteVi: 'Đủ độ dài và chiều sâu phát triển ý giúp gỡ trần TR do thiếu bằng chứng.',
          }),
        });
      }
    }

    // Shared Writing Ceilings (Task 1 + Task 2 + Body): Register/Cliché LR & Complex Range GRA
    if (!isSpeaking) {
      const hasTemplateCap = ck.templateStuffingDetected === true || (tel.clicheHits && tel.clicheHits.length >= 2) || hasCap(/khuôn mẫu|template/i);
      const hasInformalCap = ck.informalToneDetected === true || Number(tel.informalCount || 0) >= 2 || hasCap(/văn nói|thân mật/i);
      if (hasTemplateCap || hasInformalCap) {
        const capLv = (hasTemplateCap || Number(tel.informalCount || 0) >= 4) ? '6' : '7';
        const candList = [...(tel.clicheHits || []), ...(tel.informalMatches || [])];
        specs.push({
          id: 'w_register_lr',
          badge: `Phá trần LR ≤ ${capLv} → 7.5+`,
          pillar: 'LR',
          category: 'LR',
          anchorRole: candList.length ? 'phrase' : 'body',
          candidates: candList,
          matches: (u) => inferPillar(u) === 'LR' && /văn phong|học thuật|khuôn mẫu|template|informal|thân mật|collocation/i.test(`${u?.titleVi || ''} ${u?.noteVi || ''} ${u?.hintVi || ''}`),
          build: (anchor) => ({
            original: anchor,
            pillar: 'LR',
            category: 'LR',
            titleVi: hasTemplateCap ? 'Thay cụm khuôn mẫu bằng collocation tự nhiên' : 'Nâng văn phong sang chuẩn học thuật (Formal)',
            ruleLines: [
              hasTemplateCap
                ? 'Bài có cụm khuôn mẫu học thuộc (`every coin has two sides / in a nutshell...`) làm chặn **CC & LR ≤ 6.0**.'
                : `Bài có cụm thân mật/văn nói (\`${anchor}\`) làm chặn **LR ≤ ${capLv}.0** theo May 2023.`,
              'Thay bằng cách diễn đạt học thuật tự nhiên, súc tích, đúng ngữ cảnh (tránh viết tắt `don\'t / kids / a lot of / stuff`).',
            ],
            pairs: hasTemplateCap
              ? [['every coin has two sides', 'this trend carries both benefits and drawbacks'], ['in a nutshell', 'in conclusion']]
              : [['a lot of / lots of', 'a substantial proportion of'], ['kids / guys', 'children / individuals'], ['get / big', 'obtain / significant']],
            formula: 'Tránh từ văn nói / sáo rỗng → Dùng cụm Danh từ / Collocation học thuật trực diện',
            upgraded: hasTemplateCap ? 'this issue entails both notable advantages and considerable drawbacks' : anchor,
            noteVi: 'Văn phong học thuật nhất quán và collocation tự nhiên giúp mở khóa LR Band 7.5–8.0.',
          }),
        });
      }

      const ccBandNum = Number(report?.criteria?.cc?.band ?? 9);
      const ccBlocker = String(report?.criteria?.cc?.blockerVi || '');
      const hasCcMechCap = ck.mechanicalLinkersHeavy === true
        || (ccBandNum <= 6 && /từ nối|liên kết|cơ học|chưa tự nhiên|rập khuôn|cohesion/i.test(ccBlocker));
      if (hasCcMechCap && !specs.some((sp) => sp.pillar === 'CC')) {
        const mechHit = extractSentences(rawText).find((s) => {
          const txt = typeof s === 'string' ? s : String(s?.text || '');
          return /^(then|meanwhile|furthermore|moreover|in addition|besides|firstly|secondly|to begin with),\s+/i.test(txt.trim());
        });
        const mechSent = mechHit ? (typeof mechHit === 'string' ? mechHit : String(mechHit.text || '')).trim() : '';
        specs.push({
          id: 'w_cc_cohesion',
          badge: 'Phá trần CC ≤ 6 → 7.5+',
          pillar: 'CC',
          category: 'CC',
          anchorRole: mechSent ? 'phrase' : 'body',
          candidates: mechSent ? [mechSent] : [],
          matches: (u) => inferPillar(u) === 'CC',
          build: (anchor) => ({
            original: anchor,
            pillar: 'CC',
            category: 'CC',
            titleVi: 'Nâng cấp mạch nối tự nhiên (bỏ từ nối cơ học đầu câu)',
            ruleLines: [
              'Chuẩn Cambridge May 2023 xếp kiểu lặp từ nối đầu câu (`Then, ... Meanwhile, ... Furthermore, ... Moreover, ...`) vào trần **CC 6.0** (*mechanical cohesion*).',
              'Thay vì ngắt câu rời bằng `Then, / Meanwhile, / Moreover,`, hãy nối mượt trực tiếp bằng mệnh đề quan hệ (`, which ...`), mệnh đề tương phản (`, whereas ...`), hoặc cụm phân từ (`before + V-ing / followed by ...`).',
            ],
            formula: '[Xu hướng/ý 1], before [V-ing / chuyển tiếp], whereas [đối tượng 2] [xu hướng đối lập].',
            upgraded: String(anchor || '').replace(/^(then|meanwhile|furthermore|moreover|in addition|besides|firstly|secondly|to begin with),\s+/i, 'Subsequently, '),
            noteVi: 'Liên kết mượt bên trong câu (intra-sentence cohesion) và quy chiếu chính xác (`those` thay cho số nhiều) giúp mở khóa CC Band 7.0–8.0.',
          }),
        });
      }

      const hasGraRangeCap = (tel.complexSentenceCount === 0 && Number(tel.sentenceCount || 0) >= 4) || hasCap(/câu phức|mệnh đề phụ/i);
      if (hasGraRangeCap) {
        specs.push({
          id: 'w_gra_complex',
          badge: 'Phá trần GRA ≤ 6 → 7+',
          pillar: 'GRA',
          category: 'GRA',
          anchorRole: 'simple',
          matches: (u) => inferPillar(u) === 'GRA',
          build: (anchor) => ({
            original: anchor,
            pillar: 'GRA',
            category: 'GRA',
            titleVi: 'Nâng cấp câu đơn thành câu phức học thuật',
            ruleLines: [
              'Bài đang thiếu cấu trúc câu phức / mệnh đề phụ, nên bị chặn ở trần **GRA ≤ 6.0** (Band 7+ yêu cầu *a variety of complex structures*).',
              'Ghép thêm 1 mệnh đề nhượng bộ (`Although / While ...`), mệnh đề quan hệ (`, which ...`), hoặc cụm phân từ (`V-ing / V-ed`) vào câu này.',
            ],
            formula: 'Although / While [vế 1], [mệnh đề chính], which [hệ quả / giải thích thêm].',
            upgraded: `While ${anchor.charAt(0).toLowerCase()}${anchor.slice(1).replace(/[.!?]+$/, '')}, [bổ sung vế đối chiếu/hệ quả để tạo câu phức].`,
            noteVi: 'Kết hợp linh hoạt câu phức sạch lỗi là chìa khóa phá trần GRA ≤ 6.0 lên 7.0+.',
          }),
        });
      }
    }

    // Speaking Ceilings (Part 1, 2, 3)
    if (isSpeaking) {
      // 1. Part 3 Too Personal (FC <= 6.0 -> 7.0+)
      if (spPart === 3 && (ck.part3AbstractDepth === 'too_personal' || (Number(tel.personalPronounRatio || 0) > 0.115 && words >= 60) || hasCap(/kể chuyện cá nhân|khái quát góc nhìn xã hội/i))) {
        specs.push({
          id: 'sp_p3_abstract',
          badge: 'Phá trần FC ≤ 6 → 7+',
          pillar: 'IDEA',
          category: 'FC',
          anchorRole: 'personal',
          matches: (u) => ['IDEA', 'CC'].includes(inferPillar(u)) || /xã hội|khái quát|cá nhân|part 3/i.test(`${u?.titleVi || ''} ${u?.noteVi || ''}`),
          build: (anchor) => ({
            original: anchor,
            pillar: 'IDEA',
            category: 'FC',
            titleVi: 'Chuyển từ chuyện cá nhân sang góc nhìn xã hội',
            ruleLines: [
              'Ở **Speaking Part 3**, kể chuyện cá nhân quá nhiều (`I / my...`) sẽ chặn **FC ≤ 6.0**.',
              'Hãy nâng tầm thành nhận định khái quát xã hội (`From a broader perspective, many people tend to...`) rồi mới lấy ví dụ ngắn.',
            ],
            formula: 'From a broader perspective, [nhóm người/xã hội] tend to..., whereas [nhóm khác]...',
            upgraded: `From a broader perspective, many people nowadays tend to experience this shift, whereas older generations often view it differently.`,
            noteVi: 'Tư duy phân tích xã hội & so sánh đa chiều mở khóa FC Band 7.0+ ở Part 3.',
          }),
        });
      }

      // 2. Speaking Short / Under-developed turns (FC <= 5/6 -> 7+)
      if (hasCap(/quá ngắn|còn hơi cụt|mở rộng thêm|chiều sâu phân tích|chưa đủ dài/i)) {
        const frame = spPart === 1 ? 'A.R.E. (Answer → Reason → Example)' : (spPart === 3 ? 'P.E.E.C. (Point → Explain → Example → Contrast)' : 'Bối cảnh → Cao trào → Cảm xúc');
        specs.push({
          id: 'sp_extend_fc',
          badge: 'Phá trần FC ≤ 6 → 7+',
          pillar: 'DEV',
          category: 'FC',
          anchorRole: 'conclusion',
          matches: (u) => inferPillar(u) === 'DEV' || /mở rộng|chiều sâu|p\.e\.e\.c|a\.r\.e/i.test(`${u?.titleVi || ''} ${u?.noteVi || ''}`),
          build: (anchor) => ({
            original: anchor,
            pillar: 'DEV',
            category: 'FC',
            titleVi: `Mở rộng câu trả lời theo khung ${spPart === 1 ? 'A.R.E.' : (spPart === 3 ? 'P.E.E.C.' : 'Story + Feeling')}`,
            ruleLines: [
              `Bài nói Part ${spPart} đang hơi ngắn nên bị chặn trần **FC ≤ 6.0**.`,
              `Nối thêm 1–2 câu theo khung **${frame}** để nói trôi chảy tự nhiên mà không cụt ý.`,
            ],
            formula: `${anchor} Mainly because [lý do], and for instance, [ví dụ cụ thể ngắn].`,
            upgraded: `${anchor} Mainly because [lý do thực tế], and for instance, [ví dụ ngắn gọn tự nhiên].`,
            noteVi: 'Mở rộng ý mạch lạc giúp kéo dài nhịp nói liên tục (MLR ≥ 8–10 từ/nhịp) để đạt FC 7.0+.',
          }),
        });
      }

      // 3. Speaking LR Paraphrase / Collocation / Cliché (LR <= 5/6 -> 7+)
      const spLrCap = ck.paraphraseSuccess === 'limited' || ck.paraphraseSuccess === 'mixed'
        || ck.collocationPrecision === 'basic_or_forced' || ck.memorizedTemplateDetected === true
        || hasCap(/paraphrase|collocation|nhồi nhét thành ngữ|guiraud/i);
      if (spLrCap) {
        const capLv = ck.paraphraseSuccess === 'limited' || hasCap(/LR ≤ 5/i) ? '5' : '6';
        const cands = Array.isArray(tel.speakingClicheHits) ? tel.speakingClicheHits : [];
        specs.push({
          id: 'sp_lr_natural',
          badge: `Phá trần LR ≤ ${capLv} → 7+`,
          pillar: 'LR',
          category: 'LR',
          anchorRole: cands.length ? 'phrase' : 'body',
          candidates: cands,
          matches: (u) => inferPillar(u) === 'LR',
          build: (anchor) => ({
            original: anchor,
            pillar: 'LR',
            category: 'LR',
            titleVi: 'Dùng collocation văn nói tự nhiên & paraphrase',
            ruleLines: [
              `Bài nói đang vướng trần **LR ≤ ${capLv}.0** do lặp từ cơ bản hoặc paraphrase chưa linh hoạt.`,
              'Thay từ quen thuộc bằng 1–2 cụm collocation tự nhiên đời sống (tránh nhồi idiom học thuộc gượng ép).',
            ],
            formula: 'Diễn đạt lại ý chính bằng cụm động từ / collocation tự nhiên (e.g. unwind, broaden horizons, strike a balance)',
            upgraded: anchor,
            noteVi: 'Collocation tự nhiên và khả năng paraphrase mượt mở khóa LR Band 7.0+.',
          }),
        });
      }

      // 4. Speaking GRA Grammar Families < 2 (GRA <= 5/6 -> 7+)
      const famCnt = tel.distinctGrammarFamilies != null ? Number(tel.distinctGrammarFamilies) : 9;
      if ((words >= 40 && famCnt < 2) || hasCap(/nhóm cấu trúc|câu đơn cơ bản/i)) {
        const capLv = famCnt === 0 ? '5' : '6';
        specs.push({
          id: 'sp_gra_range',
          badge: `Phá trần GRA ≤ ${capLv} → 7+`,
          pillar: 'GRA',
          category: 'GRA',
          anchorRole: 'simple',
          matches: (u) => inferPillar(u) === 'GRA',
          build: (anchor) => ({
            original: anchor,
            pillar: 'GRA',
            category: 'GRA',
            titleVi: 'Ghép thêm cấu trúc câu phức tự nhiên khi nói',
            ruleLines: [
              `Bài mới dùng **${famCnt} nhóm cấu trúc phức**, đang bị chặn ở **GRA ≤ ${capLv}.0** (Band 7+ cần ≥ 2–3 nhóm linh hoạt).`,
              'Thử mở rộng câu nói này bằng mệnh đề quan hệ (`, which makes...`), nhượng bộ (`even though...`) hoặc điều kiện (`if I had the chance...`).',
            ],
            formula: '[Ý chính], which really helps...  |  Even though [vế 1], I still find that...',
            upgraded: `${anchor.replace(/[.!?]+$/, '')}, which really makes a big difference in my daily life.`,
            noteVi: 'Đa dạng hóa ≥ 2–3 nhóm câu phức văn nói tự nhiên giúp mở khóa GRA Band 7.0+.',
          }),
        });
      }
    }

    const result = rawUpgrades.map((u) => ({ ...u }));
    const existingSubs = result.map((u) => String(u?.original || '').trim().toLowerCase()).filter(Boolean);
    const usedAnchors = new Set(existingSubs);
    const synthesized = [];

    const firstParaLow = String(rawText || '').split(/\n{2,}/)[0].trim().toLowerCase();
    specs.forEach((spec) => {
      const existing = result.find((u) => !u.ceilingId && spec.matches(u));
      if (existing) {
        existing.isCeilingBreaker = true;
        existing.unlockBadge = spec.badge;
        existing.ceilingId = spec.id;
        existing.anchorRole = existing.anchorRole || spec.anchorRole;
        if (spec.isInsertion) {
          const origStr = String(existing.original || '').trim();
          const origLow = origStr.toLowerCase();
          const isRealExistingOverview = /^(overall|in summary|in general|generally speaking|to sum up|to summari[sz]e|broadly speaking)/i.test(origStr);
          const targetsIntro = !isRealExistingOverview && (
            (firstParaLow && origLow && firstParaLow.includes(origLow))
            || /^the\s+(given\s+|provided\s+)?(graph|chart|line|bar|pie|table|map|diagram|figure|illustration)/i.test(origStr)
            || /^(overall|in summary|in general)/i.test(String(existing.upgraded || '').trim())
          );
          if (targetsIntro) {
            existing.isInsertion = true;
            existing.insertAfterPara = Number(spec.insertAfterPara ?? 0);
            if (!existing.titleVi || /^(nâng cấp\s+)?overview$/i.test(String(existing.titleVi).trim())) {
              existing.titleVi = 'Thiếu đoạn Overview · Bổ sung ngay sau Mở bài';
            }
            const upStr = String(existing.upgraded || '').trim();
            if (upStr && origStr && upStr.toLowerCase().startsWith(origLow) && /\n\n/.test(upStr)) {
              existing.upgraded = upStr.split(/\n{2,}/).slice(1).join('\n\n').trim();
            }
          }
        }
        return;
      }
      const anchor = pickAnchorByRole(rawText, spec.anchorRole, usedAnchors, spec.candidates, existingSubs);
      if (!anchor || anchor.length < 3) return;
      usedAnchors.add(anchor.toLowerCase());
      existingSubs.push(anchor.toLowerCase());
      synthesized.push({
        ...spec.build(anchor),
        isCeilingBreaker: true,
        unlockBadge: spec.badge,
        ceilingId: spec.id,
        anchorRole: spec.anchorRole,
        isInsertion: Boolean(spec.isInsertion),
        insertAfterPara: spec.isInsertion ? Number(spec.insertAfterPara ?? 0) : undefined,
      });
    });

    return [...synthesized, ...result];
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

    const isSpeaking = report?.skill === 'speaking';
    const isTask1 = !isSpeaking && (report?.mode === 'task1' || String(report?.criteria?.tr?.short || '').toUpperCase() === 'TA');

    (report?.errors || []).forEach((e) => {
      const rawCat = String(e?.category || 'GRA').toUpperCase();
      const cat = (isTask1 && rawCat === 'TR') ? 'TA' : rawCat;
      const rawTitle = String(e?.titleVi || '').trim();
      const rawSummarySteps = Array.isArray(e?.summarySteps) ? e.summarySteps.filter(Boolean) : [];
      const rawHintSteps = Array.isArray(e?.hintSteps) ? e.hintSteps.filter(Boolean) : [];
      const isGrammarTitle = /ngắt câu|quy chiếu|đại từ|chủ.?vị|mạo từ|dấu câu|chính tả|chia động từ|số ít|số nhiều|thì động từ|giới từ|word form|spelling|typo|punctuation|comma splice|article|sva/i.test(rawTitle);
      const canBeFlow = (cat === 'TR' || cat === 'CC') && !isGrammarTitle;
      const isFlow = canBeFlow && (e?.kind === 'flow' || (rawSummarySteps.length >= 2 && rawHintSteps.length >= 2));
      const summarySteps = isFlow ? rawSummarySteps : [];
      const hintSteps = isFlow ? rawHintSteps : [];
      const qLines = Array.isArray(e?.questionLines) && e.questionLines.length
        ? e.questionLines
        : [e.issueVi || 'Kiểm tra lại cụm/câu này cho đúng chuẩn IELTS.'];
      // Adaptive Scaffolding: if AI explicitly sent ruleLines: [] (e.g. typo/punctuation/Task 1 unit),
      // keep rLines empty instead of duplicating issueVi into a fake Quy tắc tab!
      const hasExplicitRulesField = Array.isArray(e?.ruleLines);
      const rLines = isFlow
        ? []
        : (hasExplicitRulesField
          ? e.ruleLines.filter(Boolean)
          : (e.hintVi && e.hintVi !== qLines[0] ? [e.hintVi] : []));
      const errPairs = isFlow ? [] : (Array.isArray(e?.pairs) ? e.pairs.filter((p) => Array.isArray(p) && p.length >= 2 && p[0] && p[1]) : []);
      const sevRaw = String(e?.severity || '').trim().toLowerCase();
      const severity = sevRaw === 'high' || sevRaw === 'major' ? 'high' : (sevRaw === 'minor' || sevRaw === 'low' ? 'minor' : '');

      queueStage1({
        stage: 1,
        category: cat,
        kind: isFlow ? 'flow' : 'lang',
        severity,
        titleVi: rawTitle || (isFlow ? 'Logic jump' : (cat === 'GRA' ? 'Ngữ pháp' : (cat === 'LR' ? 'Từ vựng' : cat))),
        original: e.original,
        summarySteps: isFlow ? (summarySteps.length ? summarySteps : [e.original]) : [],
        questionLines: qLines,
        ruleLines: rLines,
        pairs: errPairs,
        formula: isFlow ? '' : String(e?.formula || '').trim(),
        hintSteps: isFlow ? (hintSteps.length ? hintSteps : (e.hintVi ? [e.hintVi] : [])) : [],
        vocabTip: isFlow && Array.isArray(e?.vocabTip) ? e.vocabTip.filter(Boolean) : [],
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

    // STAGE 2: Ceiling-Breaker + 5-Pillar Upgrades (prioritize breaking active May 2023 ceilings first!)
    const rawUpgrades = applyCeilingBreakerUpgrades(report, rawText, Array.isArray(report?.upgrades) ? report.upgrades : []);

    // Ceiling-breakers ALWAYS claim their span first, then IDEA/DEV/CC structural upgrades before short LR word swaps
    const orderedUpgrades = rawUpgrades.sort((a, b) => {
      const ca = a?.isCeilingBreaker ? 0 : 1;
      const cb = b?.isCeilingBreaker ? 0 : 1;
      if (ca !== cb) return ca - cb;
      const rank = (u) => ({ IDEA: 0, DEV: 1, CC: 2, GRA: 3, LR: 4 }[inferPillar(u)] ?? 4);
      return rank(a) - rank(b);
    });

    const stage2Pending = [];
    orderedUpgrades.forEach((u) => {
      if (!String(u?.original || '').trim()) return;
      const pillar = inferPillar(u);
      const cat = String(u?.category || (pillar === 'IDEA' || pillar === 'DEV' ? (isSpeaking ? 'FC' : (isTask1 ? 'TA' : 'TR')) : pillar)).toUpperCase();
      const qLines = Array.isArray(u?.questionLines) && u.questionLines.length
        ? u.questionLines
        : [];
      const rLines = Array.isArray(u?.ruleLines) && u.ruleLines.length
        ? u.ruleLines
        : (qLines.length ? qLines : [u.noteVi || u.hintVi || 'Áp dụng hướng dẫn nâng cấp để tăng độ sắc và tự nhiên.']);
      const isIns = Boolean(u?.isInsertion);
      const span = isIns ? { start: -1, end: -1, matchedOriginal: '' } : findSpanInText(rawText, u.original, usedS2);
      stage2Pending.push({
        spec: {
          stage: 2,
          pillar,
          category: cat,
          kind: 'upgrade',
          titleVi: u.titleVi || pillarMeta(pillar, isTask1, isSpeaking).label,
          original: u.original,
          questionLines: qLines,
          ruleLines: rLines,
          steps: Array.isArray(u?.steps) ? u.steps.filter(Boolean) : [],
          pairs: Array.isArray(u?.pairs) ? u.pairs.filter((p) => Array.isArray(p) && p.length >= 2) : [],
          formula: String(u?.formula || '').trim(),
          model: u.upgraded || '',
          noteVi: String(u?.noteVi || '').trim(),
          issueVi: u.noteVi || u.hintVi || rLines[0] || '',
          isCeilingBreaker: Boolean(u?.isCeilingBreaker),
          unlockBadge: String(u?.unlockBadge || '').trim(),
          ceilingId: String(u?.ceilingId || '').trim(),
          anchorRole: String(u?.anchorRole || '').trim(),
          isInsertion: isIns,
          insertAfterPara: isIns ? Number(u?.insertAfterPara ?? 0) : undefined,
        },
        span,
        order: stage2Pending.length,
      });
    });

    stage2Pending
      .sort((a, b) => {
        const as = a.spec.isInsertion ? -1 : (a.span.start >= 0 ? a.span.start : 1e9);
        const bs = b.spec.isInsertion ? -1 : (b.span.start >= 0 ? b.span.start : 1e9);
        return as !== bs ? as - bs : a.order - b.order;
      })
      .forEach((entry) => pushMatched(entry.spec, entry.span));

    // STRENGTHS (NO superscript numbers!)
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

  function buildFixedTextMeta(st) {
    const raw = getDisplayText(st.report);
    if (!raw) return { text: '', fixedRanges: [] };
    const spans = st.items
      .filter((it) => !it.isGood && it.stage === 1 && st.repaired[it.id] && it.start >= 0 && String(st.fixes[it.id] || '').trim())
      .sort((a, b) => a.start - b.start);
    if (!spans.length) return { text: raw, fixedRanges: [] };
    let out = '';
    let cur = 0;
    const fixedRanges = [];
    for (const sp of spans) {
      if (sp.start < cur) continue;
      out += raw.slice(cur, sp.start);
      const repStr = String(st.fixes[sp.id]).trim();
      const fStart = out.length;
      out += repStr;
      fixedRanges.push({ id: sp.id, start: fStart, end: out.length, oldText: raw.slice(sp.start, sp.end), newText: repStr });
      cur = sp.end;
    }
    if (cur < raw.length) out += raw.slice(cur);
    return { text: out, fixedRanges };
  }

  function buildFixedText(st) {
    return buildFixedTextMeta(st).text;
  }

  function projectSpanWithStep1Fixes(st, raw, original) {
    if (!raw || !original) return '';
    const baseSp = findSpanInText(raw, original, []);
    if (baseSp.start < 0) return '';
    const overlappingS1 = st.items
      .filter((it) => !it.isGood && it.stage === 1 && st.repaired[it.id] && it.start >= baseSp.start && it.end <= baseSp.end && String(st.fixes[it.id] || '').trim())
      .sort((a, b) => a.start - b.start);
    if (!overlappingS1.length) return '';
    let out = '';
    let cur = baseSp.start;
    for (const s1 of overlappingS1) {
      if (s1.start < cur) continue;
      out += raw.slice(cur, s1.start) + String(st.fixes[s1.id]).trim();
      cur = s1.end;
    }
    if (cur < baseSp.end) out += raw.slice(cur, baseSp.end);
    return out;
  }

  function resolveStage2SpansOnFixed(st, fixedText) {
    const raw = getDisplayText(st.report);
    const used = [];
    const s2 = st.items.filter((x) => !x.isGood && x.stage === 2);
    return s2.map((it) => {
      if (it.isInsertion) return { item: it, start: -1, end: -1, isInsertion: true };
      let sp = findSpanInText(fixedText, it.original, used);
      if (sp.start < 0 && raw && fixedText) {
        const projected = projectSpanWithStep1Fixes(st, raw, it.original);
        if (projected) sp = findSpanInText(fixedText, projected, used);
      }
      if (sp.start < 0 && fixedText && (it.anchorRole || it.pillar === 'IDEA')) {
        const fbRole = it.anchorRole && it.anchorRole !== 'phrase' ? it.anchorRole : (it.pillar === 'IDEA' ? 'opening' : 'body');
        const fbText = pickAnchorByRole(fixedText, fbRole, null);
        if (fbText && fbText.length >= 10) sp = findSpanInText(fixedText, fbText, used);
      }
      return { item: it, start: sp.start, end: sp.end, isInsertion: false };
    });
  }

  function buildUpgradedText(st) {
    const fixed = buildFixedText(st);
    if (!fixed) return '';
    const resolved = resolveStage2SpansOnFixed(st, fixed)
      .filter((r) => !r.isInsertion && st.repaired[r.item.id] && r.start >= 0 && String(st.fixes[r.item.id] || '').trim())
      .sort((a, b) => a.start - b.start);
    let out = fixed;
    if (resolved.length) {
      let buf = '';
      let cur = 0;
      for (const r of resolved) {
        if (r.start < cur) continue;
        buf += fixed.slice(cur, r.start) + String(st.fixes[r.item.id]).trim();
        cur = r.end;
      }
      if (cur < fixed.length) buf += fixed.slice(cur);
      out = buf;
    }
    const insDone = st.items
      .filter((it) => !it.isGood && it.stage === 2 && it.isInsertion && st.repaired[it.id] && String(st.fixes[it.id] || '').trim())
      .sort((a, b) => Number(a.insertAfterPara ?? 0) - Number(b.insertAfterPara ?? 0));
    if (insDone.length) {
      const paras = out.split(/\n{2,}/);
      let offset = 0;
      insDone.forEach((it) => {
        const afterIdx = Math.max(0, Math.min(paras.length - 1, Number(it.insertAfterPara ?? 0) + offset));
        paras.splice(afterIdx + 1, 0, String(st.fixes[it.id]).trim());
        offset += 1;
      });
      out = paras.join('\n\n');
    }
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
    if (m * n > 260000) return { lHtml: esc(leftText), rHtml: esc(rightText) };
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
    let inlineHtml = '';
    let hasCommonWord = false;
    for (const s of merged) {
      const sp = /^[\s\n]+$/.test(s.v);
      if (s.t === 'eq') {
        const eTxt = esc(s.v);
        lHtml += eTxt;
        rHtml += eTxt;
        inlineHtml += eTxt;
        if (!sp && /[A-Za-z0-9]/.test(s.v)) hasCommonWord = true;
      } else if (s.t === 'del') {
        const dTxt = sp ? esc(s.v) : `<span class="ig-v1-del">${esc(s.v)}</span>`;
        lHtml += dTxt;
        inlineHtml += sp ? esc(s.v) : `<span class="ig-diff-old">${esc(s.v)}</span>`;
      } else {
        const aTxt = sp ? esc(s.v) : `<span class="ig-v2-add">${esc(s.v)}</span>`;
        rHtml += aTxt;
        inlineHtml += sp ? esc(s.v) : `<span class="ig-diff-new">${esc(s.v)}</span>`;
      }
    }
    return { lHtml, rHtml, inlineHtml, hasCommonWord };
  }

  function wrapParagraphs(htmlStr) {
    const parts = String(htmlStr || '').split(/\n{2,}/);
    if (parts.length <= 1) return `<p>${htmlStr.replace(/\n/g, '<br>')}</p>`;
    return parts.map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
  }

  /* Precision Enlarged SVG Semicircular Band Arc Gauge */
  function renderBandArcSvg(band, target) {
    const b = Number(band || 5.0);
    const tgt = Number(target || (b >= 7.0 ? Math.min(8.5, b + 0.5) : 7.0));
    const cx = 84, cy = 76, r = 60;
    const arcLen = Math.PI * r;
    const frac = Math.max(0, Math.min(1, b / 9));
    const dashOffset = (arcLen * (1 - frac)).toFixed(2);
    const col = b >= 7.0 ? 'var(--ig-acc)' : (b >= 5.5 ? 'var(--ig-tr)' : 'var(--ig-gra)');
    const tAngle = Math.PI * (1 - tgt / 9);
    const tx1 = (cx + (r - 7.5) * Math.cos(tAngle)).toFixed(1);
    const ty1 = (cy - (r - 7.5) * Math.sin(tAngle)).toFixed(1);
    const tx2 = (cx + (r + 7.5) * Math.cos(tAngle)).toFixed(1);
    const ty2 = (cy - (r + 7.5) * Math.sin(tAngle)).toFixed(1);

    return `
      <svg class="ig-arc-svg" viewBox="0 0 168 98" role="img" aria-label="Band ${b.toFixed(1)} trên 9.0">
        <path d="M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}" fill="none" stroke="var(--ig-muted)" stroke-width="10.5" stroke-linecap="round"/>
        <path d="M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}" fill="none" stroke="${col}" stroke-width="10.5" stroke-linecap="round" stroke-dasharray="${arcLen.toFixed(2)}" stroke-dashoffset="${dashOffset}"/>
        <line x1="${tx1}" y1="${ty1}" x2="${tx2}" y2="${ty2}" stroke="var(--ig-ink2)" stroke-width="2.4" stroke-linecap="round"/>
        <text x="${cx}" y="${cy - 11}" text-anchor="middle" font-family="Plus Jakarta Sans,sans-serif" font-size="32" font-weight="800" fill="${col}">${b.toFixed(1)}</text>
        <text x="${cx}" y="${cy + 9}" text-anchor="middle" font-family="Plus Jakarta Sans,sans-serif" font-size="10.5" font-weight="700" fill="var(--ig-ink3)">MỤC TIÊU ${tgt.toFixed(1)}</text>
      </svg>
    `;
  }

  /* Precision Enlarged 4-Axis SVG Radar Chart */
  function renderRadarSvg(st, critList, target) {
    const cx = 88, cy = 77, maxR = 52;
    const angles = [-Math.PI / 2, 0, Math.PI / 2, Math.PI];
    const pt = (val, i) => {
      const rad = (Math.max(1, Math.min(9, Number(val || 5))) / 9) * maxR;
      return [cx + rad * Math.cos(angles[i]), cy + rad * Math.sin(angles[i])];
    };
    const polyStr = (vals) => vals.map((v, i) => pt(v, i).map((n) => n.toFixed(1)).join(',')).join(' ');
    const gridRings = [3, 6, 9].map((lv) => `<polygon points="${polyStr([lv, lv, lv, lv])}" fill="none" stroke="var(--ig-bd2)" stroke-width="1"/>`).join('');
    const targetPoly = `<polygon points="${polyStr([target, target, target, target])}" fill="none" stroke="var(--ig-acc)" stroke-width="1.35" stroke-dasharray="3.5 2.5" opacity="0.7"/>`;
    const curPoly = `<polygon points="${polyStr(critList.map((c) => c.band))}" fill="color-mix(in srgb,var(--ig-acc) 22%,transparent)" stroke="var(--ig-acc)" stroke-width="2.2" stroke-linejoin="round"/>`;
    const axes = angles.map((a) => `<line x1="${cx}" y1="${cy}" x2="${(cx + maxR * Math.cos(a)).toFixed(1)}" y2="${(cy + maxR * Math.sin(a)).toFixed(1)}" stroke="var(--ig-bd)" stroke-width="1.1"/>`).join('');
    const lblPos = [
      [cx, cy - maxR - 11, 'middle'],
      [cx + maxR + 11, cy + 4, 'start'],
      [cx, cy + maxR + 17, 'middle'],
      [cx - maxR - 11, cy + 4, 'end'],
    ];
    const dots = critList.map((c, i) => {
      const [x, y] = pt(c.band, i);
      const [lx, ly, anchor] = lblPos[i];
      const weak = Number(c.band) <= 5;
      return `
        <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.5" fill="${weak ? 'var(--ig-gra)' : 'var(--ig-acc)'}" stroke="var(--ig-bg)" stroke-width="1.7" style="cursor:pointer;" onclick="window.IeltsCoachUI._ui.focusCriterion('${st.rid}','${esc(c.short)}')"/>
        <text x="${lx}" y="${ly}" text-anchor="${anchor}" font-family="Plus Jakarta Sans,sans-serif" font-size="11.2" font-weight="800" fill="${weak ? 'var(--ig-gra)' : 'var(--ig-ink2)'}" style="cursor:pointer;" onclick="window.IeltsCoachUI._ui.focusCriterion('${st.rid}','${esc(c.short)}')">${esc(c.short)} ${c.band == null ? '—' : c.band}</text>
      `;
    }).join('');

    return `
      <svg class="ig-radar-svg" viewBox="0 0 176 154" role="img" aria-label="Biểu đồ Radar 4 tiêu chí IELTS">
        ${gridRings}${axes}${targetPoly}${curPoly}${dots}
      </svg>
    `;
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
        tokens.push(`<span id="ig-hl-${st.rid}-${pronItem.id}" class="ig-hl ig-pron-err${fx ? ' fixed' : ''}${op ? ' open' : ''}" title="${esc(pronItem.issueVi)}" onclick="window.IeltsCoachUI._ui.open('${st.rid}',${pronItem.id},event)">${inner}<span class="ig-hl-idx ig-tabnum" style="background:${fx ? 'var(--ig-acc)' : 'var(--ig-tr)'};">${pronItem.id}</span></span>`);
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

  function renderEdgeHandles(rid) {
    return `
      <div class="ig-edge-handle left" data-ig-edge="left" data-ig-rid="${rid}" title="Kéo bằng chuột để thu phóng đồng bộ (50%–150%) · Nhấp đúp về 100%"><span class="ig-edge-grip"></span></div>
      <div class="ig-edge-handle right" data-ig-edge="right" data-ig-rid="${rid}" title="Kéo bằng chuột để thu phóng đồng bộ (50%–150%) · Nhấp đúp về 100%"><span class="ig-edge-grip"></span></div>
    `;
  }

  function formatEngineBadge(report) {
    const raw = String(report?.engine || '').trim();
    if (!raw) return null;
    const low = raw.toLowerCase();
    const hasVision = low.includes(':vision') || Boolean(report?.vision);
    const hasAudio = low.includes(':audio') || Boolean(report?.nativeAudio);
    const modeTag = hasVision ? ' · Vision' : (hasAudio ? ' · Audio' : '');

    if (low.includes('qwen3-vl-plus') || low.includes('qwen3.5-omni-plus') || low.includes('qwen3.8-omni-flash') || low.includes('xkiro:')) {
      const xLabel = low.includes('qwen3-vl-plus')
        ? 'Qwen3 VL Plus'
        : (low.includes('qwen3.5-omni-plus')
          ? 'Qwen3.5 Omni Plus'
          : (low.includes('qwen3.8-omni-flash') ? 'Qwen3.8 Omni Flash' : 'XKiro Qwen Flagship'));
      return { label: `${xLabel}${modeTag}`, isFallback: false, raw };
    }
    if (low.includes('cloudflare:')) {
      if (low.includes('llama-4-scout')) return { label: `Cloudflare Llama 4 Scout (dự phòng)${modeTag}`, isFallback: true, raw };
      if (low.includes('qwen3-30b')) return { label: `Cloudflare Qwen3 30B (dự phòng)${modeTag}`, isFallback: true, raw };
      return { label: `Cloudflare AI (dự phòng)${modeTag}`, isFallback: true, raw };
    }
    if (low.includes('gemini-3.5-flash-lite')) return { label: `Gemini 3.5 Lite (dự phòng)${modeTag}`, isFallback: true, raw };
    if (low.includes('gemini-3.5-flash')) return { label: `Gemini 3.5 Flash${modeTag}`, isFallback: false, raw };
    if (low.includes('gemini-3-flash')) return { label: `Gemini 3 Flash${modeTag}`, isFallback: false, raw };
    if (low.includes('gemini-2.5-pro') || low.includes('gemini-3-pro') || low.includes('gemini-3.1-pro')) return { label: `Gemini Pro${modeTag}`, isFallback: false, raw };
    if (low.includes('flash-lite') || low.includes('lite')) {
      return { label: `Gemini Flash Lite (dự phòng)${modeTag}`, isFallback: true, raw };
    }
    if (low.includes('gemini-2.5-flash')) return { label: `Gemini 2.5 Flash${modeTag}`, isFallback: false, raw };
    if (low.includes('groq:') && low.includes('qwen3.8')) return { label: 'Groq Qwen3.8 27B (dự phòng)', isFallback: true, raw };
    if (low.includes('groq:') && low.includes('qwen')) return { label: 'Groq Qwen3 (dự phòng)', isFallback: true, raw };
    if (low.includes('llama-3.3-70b')) return { label: 'Groq Llama 3.3 70B (dự phòng)', isFallback: true, raw };
    if (low.includes('groq')) return { label: 'Groq AI (dự phòng)', isFallback: true, raw };
    if (low.includes('cloudflare')) return { label: 'Cloudflare AI (dự phòng)', isFallback: true, raw };
    if (low.includes('local') || low.includes('offline')) return { label: 'Chấm offline (dự phòng)', isFallback: true, raw };
    return { label: raw.slice(0, 32), isFallback: false, raw };
  }

  function renderDocHeader(st, showIntel) {
    const rep = st.report || {};
    const tel = rep.telemetry || {};
    const ck = rep.checklist || {};
    const v2 = st.v2Report;
    const isSpeaking = rep.skill === 'speaking';
    const isTask1 = rep.mode === 'task1';
    const promptText = String(st.opts?.promptText || rep._regradeContext?.prompt || '').trim();
    const chartHtml = String(st.opts?.task1ChartHtml || '').trim();
    const hasChart = Boolean(chartHtml);
    const col = Boolean(st.promptCollapsed);

    const words = Number(tel.wordCount || (getDisplayText(rep).split(/\s+/).filter(Boolean).length));
    const minWords = isTask1 ? 150 : 250;
    const paras = Number(tel.paragraphCount || (getDisplayText(rep).split(/\n{2,}/).filter(Boolean).length) || 1);
    const tagLabel = isSpeaking
      ? `Speaking · Part ${tel.part || 2}`
      : (isTask1 ? 'Writing Task 1' : 'Writing Task 2');

    const order = isSpeaking ? ['fc', 'lr', 'gra', 'pr'] : ['tr', 'cc', 'lr', 'gra'];
    const band = v2?.overall != null ? v2.overall : (rep.overall ?? rep.overallBand ?? 5.0);
    const targetBand = band >= 7.0 ? Math.min(8.5, Math.ceil((band + 0.5) * 2) / 2) : 7.0;
    const critList = order.map((k) => {
      const c = rep.criteria?.[k] || {};
      const v2c = v2?.criteria?.[k];
      return { key: k, short: c.short || k.toUpperCase(), name: c.label || k.toUpperCase(), band: v2c?.band != null ? v2c.band : c.band };
    });
    const numericBands = critList.map((c) => Number(c.band)).filter((n) => Number.isFinite(n));
    const minB = numericBands.length ? Math.min(...numericBands) : 6;
    const activeCaps = v2 ? (Array.isArray(v2.capsApplied) ? v2.capsApplied : []) : (Array.isArray(rep.capsApplied) ? rep.capsApplied : []);
    const activeBlocker = v2 ? (v2.nextBandBlockerVi || v2.overallCommentVi || '') : (rep.nextBandBlockerVi || rep.overallCommentVi || '');

    const s1 = st.items.filter((x) => !x.isGood && x.stage === 1);
    const cbCount = st.items.filter((x) => !x.isGood && x.stage === 2 && x.isCeilingBreaker).length;
    const nGra = s1.filter((e) => e.category === 'GRA').length;
    const nLr = s1.filter((e) => e.category === 'LR').length;
    const nLogic = s1.filter((e) => ['TR', 'CC', 'TA', 'FC', 'PR'].includes(e.category)).length;
    const efrRaw = Number(ck.computedErrorFreeRatio ?? ck.errorFreeSentenceRatio);
    const efPct = Number.isFinite(efrRaw) ? Math.round(efrRaw * 100) : null;
    const wordOk = words >= minWords;
    const engBadge = formatEngineBadge(v2 || rep);

    return `
      <div class="ig-doc-header">
        <div class="ig-doc-meta">
          <div class="ig-doc-meta-l ig-tabnum">
            <span class="ig-task-badge">${esc(tagLabel)}</span>
            <span>${words} từ${!isSpeaking ? ` · ${paras} đoạn` : ''}</span>
            ${engBadge ? `<span style="opacity:.4;">·</span><span title="Engine: ${esc(engBadge.raw)}" style="${engBadge.isFallback ? 'color:var(--ig-tr);font-weight:750;' : 'opacity:.78;'}">${esc(engBadge.label)}</span>` : ''}
          </div>
          ${(promptText || hasChart) ? `
            <button type="button" class="ig-btn ig-pill-btn ${!col && hasChart ? 'on' : ''}" onclick="window.IeltsCoachUI._ui.togglePrompt('${st.rid}')">
              ${hasChart ? SVG.chart : ''}
              <span>${col ? (hasChart ? 'Hiện đề & biểu đồ' : 'Hiện đề') : 'Thu gọn đề'}</span>
              ${col ? SVG.chevD : SVG.chevU}
            </button>
          ` : ''}
        </div>

        ${promptText ? `<h1 class="ig-prompt-h1 ${col ? 'is-col' : ''}">${esc(promptText)}</h1>` : ''}
        ${hasChart && !col ? `<div class="ig-t1-plate">${chartHtml}</div>` : ''}

        ${showIntel ? `
          <div class="ig-intel-hub">
            <div class="ig-intel-vis">
              ${renderBandArcSvg(band, targetBand)}
              ${renderRadarSvg(st, critList, targetBand)}
            </div>
            <div class="ig-intel-r">
              ${activeBlocker ? `
                <div class="ig-blocker">
                  <span class="ig-blocker-dot" aria-hidden="true"></span>
                  <span><strong>Điểm nghẽn #1:</strong> ${esc(activeBlocker)}</span>
                </div>
              ` : ''}
              ${activeCaps.length ? `
                <div class="ig-caps">
                  ${activeCaps.map((c) => `<div>• ${esc(c)}</div>`).join('')}
                  ${cbCount > 0 ? `<button type="button" class="ig-caps-cta" onclick="window.IeltsCoachUI._ui.setStage('${st.rid}',2)">→ Sang Bước 2: Nâng cấp để phá vỡ ${cbCount} trần điểm này</button>` : ''}
                </div>
              ` : ''}

              ${!isSpeaking ? `
                <div class="ig-tel-grid ig-tabnum">
                  <div class="ig-tel-card" title="Vạch dọc là mốc câu sạch lỗi chuẩn Band 7.0 (70%)">
                    <div class="ig-tel-top"><span>Câu sạch lỗi</span><strong class="${efPct != null && efPct >= 70 ? 'ok' : 'warn'}">${efPct != null ? `${efPct}%` : '—'}</strong></div>
                    <div class="ig-meter-track">
                      <div class="ig-meter-fill" style="width:${efPct != null ? efPct : 50}%;background:${efPct != null && efPct >= 70 ? 'var(--ig-acc)' : 'var(--ig-gra)'};"></div>
                      <span class="ig-meter-tick" style="left:70%;"></span>
                    </div>
                  </div>
                  <div class="ig-tel-card">
                    <div class="ig-tel-top"><span>Độ dài bài</span><strong class="${wordOk ? 'ok' : 'warn'}">${words}/${minWords}w</strong></div>
                    <div class="ig-meter-track">
                      <div class="ig-meter-fill" style="width:${Math.min(100, Math.round((words / minWords) * 100))}%;background:${wordOk ? 'var(--ig-acc)' : 'var(--ig-tr)'};"></div>
                    </div>
                  </div>
                  <div class="ig-tel-card" title="Bấm vào đoạn màu để lọc ngay nhóm lỗi đó">
                    <div class="ig-tel-top"><span>Phân bổ lỗi</span><strong>${s1.length} lỗi</strong></div>
                    <div class="ig-mix-bar">
                      ${nGra > 0 ? `<button type="button" class="ig-mix-seg" style="flex:${nGra};background:var(--ig-gra);" onclick="window.IeltsCoachUI._ui.setCatFilter('${st.rid}','GRA')" title="Ngữ pháp: ${nGra} lỗi"></button>` : ''}
                      ${nLr > 0 ? `<button type="button" class="ig-mix-seg" style="flex:${nLr};background:var(--ig-lr);" onclick="window.IeltsCoachUI._ui.setCatFilter('${st.rid}','LR')" title="Từ vựng: ${nLr} lỗi"></button>` : ''}
                      ${nLogic > 0 ? `<button type="button" class="ig-mix-seg" style="flex:${nLogic};background:var(--ig-tr);" onclick="window.IeltsCoachUI._ui.setCatFilter('${st.rid}','LOGIC')" title="Logic & Ý: ${nLogic} lỗi"></button>` : ''}
                      ${s1.length === 0 ? `<span style="flex:1;background:var(--ig-acc);border-radius:99px;"></span>` : ''}
                    </div>
                  </div>
                </div>
              ` : ''}

              <div class="ig-crit-chips ig-tabnum">
                ${critList.map((c) => {
                  const isWeak = c.band != null && Number(c.band) <= minB && minB < 7;
                  return `<button type="button" class="ig-btn ig-crit-chip ${isWeak ? 'is-weak' : ''}" onclick="window.IeltsCoachUI._ui.focusCriterion('${st.rid}','${esc(c.short)}')"><span class="ig-crit-dot" style="background:${catColor(c.short)};"></span><span>${esc(c.short)}</span><strong>${c.band == null ? '—' : `${c.band}.0`}</strong></button>`;
                }).join('')}
              </div>
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderFilterRow(st, nextActionHtml) {
    const rep = st.report || {};
    const isSpeaking = rep.skill === 'speaking';
    const isTask1 = rep.mode === 'task1';
    const isTask2 = !isSpeaking && !isTask1;

    if (st.stage === 1) {
      const s1 = st.items.filter((x) => !x.isGood && x.stage === 1);
      const d1 = s1.filter((x) => st.repaired[x.id]).length;
      const pctDone = Math.round((d1 / Math.max(1, s1.length)) * 100);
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
        ? `<div class="ig-filter-empty">Bài viết không có lỗi nhảy cóc logic A → C nổi bật ở câu cụ thể — xem thêm nhận xét tiến triển ý ở bảng 4 tiêu chí bên dưới.</div>`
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
          <div class="ig-tb-acts">
            <div class="ig-prog-wrap ig-tabnum" title="Tiến độ sửa lỗi">
              <div class="ig-prog-track"><div class="ig-prog-fill" style="width:${pctDone}%;"></div></div>
              <span>${d1}/${s1.length}</span>
            </div>
            ${nextActionHtml}
          </div>
        </div>
        ${emptyNote}
      `;
    }

    if (st.stage === 2) {
      const s2 = st.items.filter((x) => !x.isGood && x.stage === 2);
      const d2 = s2.filter((x) => st.repaired[x.id]).length;
      const pctDone = Math.round((d2 / Math.max(1, s2.length)) * 100);
      const activeP = st.pillarFilter || 'ALL';
      const keys = ['IDEA', 'DEV', 'CC', 'LR', 'GRA'];
      const pills = [{ key: 'ALL', label: `Tất cả (${s2.length})`, dot: '', done: false }];
      keys.forEach((k) => {
        const list = s2.filter((u) => u.pillar === k);
        if (!list.length && s2.length > 0 && !['LR', 'GRA'].includes(k)) return;
        const meta = pillarMeta(k, isTask1, isSpeaking);
        const done = list.length > 0 && list.every((u) => st.repaired[u.id]);
        pills.push({ key: k, label: `${meta.short}${list.length ? ` (${list.length})` : ''}`, dot: meta.color, done, zero: list.length === 0 });
      });

      const cbItems = s2.filter((u) => u.isCeilingBreaker);
      const cbDone = cbItems.filter((u) => st.repaired[u.id]).length;
      const ceilBarHtml = cbItems.length ? `
        <div class="ig-ceil-bar${cbDone >= cbItems.length ? ' all-done' : ''}">
          <span class="ig-ceil-lbl">${cbDone >= cbItems.length ? '✓ Đã xử lý đủ mục tiêu phá trần:' : `Mục tiêu phá trần điểm (${cbDone}/${cbItems.length}):`}</span>
          ${cbItems.map((u) => {
            const pm = pillarMeta(u.pillar, isTask1, isSpeaking);
            const done = Boolean(st.repaired[u.id]);
            return `<button type="button" class="ig-btn ig-ceil-chip${done ? ' done' : ''}" onclick="window.IeltsCoachUI._ui.open('${st.rid}',${u.id},event)" title="${esc(u.titleVi)}">${done ? '✓ ' : `<span class="ig-filter-dot" style="background:${pm.color};"></span>`}<span>${esc(u.unlockBadge || pm.short)}</span></button>`;
          }).join('')}
        </div>
      ` : '';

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
          <div class="ig-tb-acts">
            <div class="ig-prog-wrap ig-tabnum">
              <div class="ig-prog-track"><div class="ig-prog-fill" style="width:${pctDone}%;"></div></div>
              <span>${d2}/${s2.length}</span>
            </div>
            ${nextActionHtml}
          </div>
        </div>
        ${ceilBarHtml}
      `;
    }

    return '';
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
      if (sp.isGood) {
        // NO superscript number on green strengths!
        out += `<span class="ig-hl ig-hl-GOOD" title="${esc(sp.issueVi || 'Điểm sáng — giữ nguyên')}">${esc(orig)}</span>`;
      } else {
        const fx = Boolean(st.repaired[sp.id]);
        const op = st.openId === sp.id;
        const fixTxt = String(st.fixes[sp.id] || '').trim();
        const inner = fx && fixTxt
          ? `<span class="ig-diff-old">${esc(orig)}</span><span class="ig-diff-new">${esc(fixTxt)}</span>`
          : esc(orig);
        out += `<span id="ig-hl-${st.rid}-${sp.id}" class="ig-hl ig-hl-${esc(sp.category)}${fx ? ' fixed' : ''}${op ? ' open' : ''}" onclick="window.IeltsCoachUI._ui.open('${st.rid}',${sp.id},event)">${inner}<span class="ig-hl-idx ig-tabnum" style="background:${fx ? 'var(--ig-acc)' : catColor(sp.category)};">${sp.id}</span></span>`;
      }
      cur = sp.end;
    }
    if (cur < raw.length) out += esc(raw.slice(cur));
    return `<div class="ig-paper is-justified">${wrapParagraphs(out)}</div>`;
  }

  function renderStep2Paper(st) {
    const { text: fixedText, fixedRanges } = buildFixedTextMeta(st);
    const isSpeaking = st.report?.skill === 'speaking';
    const isTask1 = !isSpeaking && st.report?.mode === 'task1';
    const activeP = st.pillarFilter || 'ALL';
    const resolved = resolveStage2SpansOnFixed(st, fixedText);
    const allS2 = st.items.filter((x) => !x.isGood && x.stage === 2);
    const allS1 = st.items.filter((x) => !x.isGood && x.stage === 1);
    const fixedS1Cnt = allS1.filter((x) => st.repaired[x.id]).length;

    if (!allS2.length) {
      return `<div class="ig-up-empty">Vốn từ, ngữ pháp & mạch ý của bài đã khá tự nhiên — chưa có mục nâng cấp thêm.</div>`;
    }

    const vis = resolved
      .filter((r) => !r.isInsertion && r.start >= 0 && matchesPillarFilter(r.item, activeP))
      .sort((a, b) => a.start - b.start);
    const insItems = allS2.filter((it) => it.isInsertion && matchesPillarFilter(it, activeP));

    // Render plain slice with subtle green carry-over highlights for Step 1 fixes applied by the student!
    const renderCarriedSlice = (startIdx, endIdx) => {
      if (endIdx <= startIdx) return '';
      const subRanges = fixedRanges
        .filter((fr) => fr.start >= startIdx && fr.end <= endIdx)
        .sort((a, b) => a.start - b.start);
      if (!subRanges.length) return esc(fixedText.slice(startIdx, endIdx));
      let sOut = '';
      let sCur = startIdx;
      for (const fr of subRanges) {
        if (fr.start < sCur) continue;
        if (fr.start > sCur) sOut += esc(fixedText.slice(sCur, fr.start));
        sOut += `<span class="ig-s1-carried" title="Đã sửa ở Bước 1: ${esc(fr.oldText)} → ${esc(fr.newText)}">${esc(fixedText.slice(fr.start, fr.end))}</span>`;
        sCur = fr.end;
      }
      if (sCur < endIdx) sOut += esc(fixedText.slice(sCur, endIdx));
      return sOut;
    };

    let out = '';
    let cur = 0;
    for (const r of vis) {
      if (r.start < cur) continue;
      if (r.start > cur) out += renderCarriedSlice(cur, r.start);
      const orig = fixedText.slice(r.start, r.end);
      const it = r.item;
      const pm = pillarMeta(it.pillar, isTask1, isSpeaking);
      const done = Boolean(st.repaired[it.id]);
      const op = st.openId === it.id;
      const val = String(st.fixes[it.id] || '').trim();
      const chipPrefix = done ? '✓ ' : (it.isCeilingBreaker ? '↑ ' : '');
      const badge = `<span class="ig-u-chip" style="background:${done ? 'var(--ig-acc-bg)' : pm.bg};color:${done ? 'var(--ig-acc)' : pm.color};" title="${esc(it.unlockBadge || pm.label)}">${chipPrefix}${esc(pm.short)}</span>`;
      const inner = done && val
        ? `${badge}<span class="ig-diff-old">${esc(orig)}</span><span class="ig-diff-new">${esc(val)}</span>`
        : `${badge}${esc(orig)}`;
      out += `<span id="ig-hl-${st.rid}-${it.id}" class="ig-hl ig-hl-P-${esc(it.pillar)}${done ? ' fixed' : ''}${op ? ' open' : ''}" onclick="window.IeltsCoachUI._ui.open('${st.rid}',${it.id},event)">${inner}</span>`;
      cur = r.end;
    }
    if (cur < fixedText.length) out += renderCarriedSlice(cur, fixedText.length);

    const renderInsertSlot = (it) => {
      const pm = pillarMeta(it.pillar, isTask1, isSpeaking);
      const done = Boolean(st.repaired[it.id]);
      const op = st.openId === it.id;
      const val = String(st.fixes[it.id] || '').trim();
      const kbd = `if(event.key==='Enter'||event.key===' '){event.preventDefault();window.IeltsCoachUI._ui.open('${st.rid}',${it.id},event);}`;
      if (done && val) {
        return `
          <div id="ig-hl-${st.rid}-${it.id}" class="ig-insert-slot fixed${op ? ' open' : ''}" role="button" tabindex="0" onclick="window.IeltsCoachUI._ui.open('${st.rid}',${it.id},event)" onkeydown="${kbd}">
            <div class="ig-ins-done-hd">
              <div class="ig-ins-done-l">
                <span class="ig-ins-badge done">✓ Đã bổ sung · ${esc(pm.short)}</span>
                ${it.unlockBadge ? `<span class="ig-unlock-pill done">✓ ${esc(it.unlockBadge)}</span>` : ''}
              </div>
              <span class="ig-ins-edit">Chỉnh sửa ›</span>
            </div>
            <div class="ig-ins-preview">${esc(val)}</div>
          </div>
        `;
      }
      return `
        <div id="ig-hl-${st.rid}-${it.id}" class="ig-insert-slot${op ? ' open' : ''}" role="button" tabindex="0" onclick="window.IeltsCoachUI._ui.open('${st.rid}',${it.id},event)" onkeydown="${kbd}">
          <div class="ig-ins-l">
            <span class="ig-ins-badge">+ Thiếu · ${esc(pm.short)}</span>
            <span class="ig-ins-title">${esc(it.titleVi)}</span>
            ${it.unlockBadge ? `<span class="ig-unlock-pill">${esc(it.unlockBadge)}</span>` : ''}
          </div>
          <span class="ig-ins-cta"><span>Viết bổ sung</span>${SVG.arrow}</span>
        </div>
      `;
    };

    const paraParts = String(out || '').split(/\n{2,}/);
    const paperBlocks = [];
    paraParts.forEach((p, idx) => {
      paperBlocks.push(`<p>${p.replace(/\n/g, '<br>')}</p>`);
      insItems
        .filter((it) => Math.min(paraParts.length - 1, Math.max(0, Number(it.insertAfterPara ?? 0))) === idx)
        .forEach((it) => paperBlocks.push(renderInsertSlot(it)));
    });

    const unmatched = resolved
      .filter((r) => !r.isInsertion && r.start < 0 && matchesPillarFilter(r.item, activeP))
      .map((r) => r.item);

    const unmHtml = unmatched.length ? `
      <div class="ig-unmatched">
        ${unmatched.map((it) => {
          const pm = pillarMeta(it.pillar, isTask1, isSpeaking);
          const done = Boolean(st.repaired[it.id]);
          return `
            <button type="button" id="ig-hl-${st.rid}-${it.id}" class="ig-btn ig-unm-btn${done ? ' done' : ''}" onclick="window.IeltsCoachUI._ui.open('${st.rid}',${it.id},event)">
              <span><span class="ig-tag ig-tag-${esc(it.pillar)}" style="margin-right:7px;">${esc(pm.short)}</span>${it.unlockBadge ? `<span class="ig-unlock-pill${done ? ' done' : ''}" style="margin-right:7px;">${esc(it.unlockBadge)}</span>` : ''}${esc(it.titleVi)}</span>
              <strong style="color:${done ? 'var(--ig-acc)' : 'var(--ig-ink)'};">${done ? '✓ Đã nâng' : 'Nâng cấp ›'}</strong>
            </button>
          `;
        }).join('')}
      </div>
    ` : '';

    const carriedBanner = fixedS1Cnt > 0
      ? `<div class="ig-s2-fixed-banner"><span>✓ Đang hiển thị <strong>Bài sau khi đã sửa ${fixedS1Cnt}/${allS1.length} lỗi</strong> ở Bước 1 (chữ tô xanh là các chỗ em vừa sửa)</span></div>`
      : '';

    return `${carriedBanner}<div class="ig-paper is-justified">${paperBlocks.join('')}</div>${unmHtml}`;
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
    const isSpeaking = st.report?.skill === 'speaking';
    const isTask1 = !isSpeaking && st.report?.mode === 'task1';
    const stageList = isS2
      ? st.items.filter((x) => !x.isGood && x.stage === 2 && matchesPillarFilter(x, st.pillarFilter || 'ALL'))
      : st.items.filter((x) => !x.isGood && x.stage === 1 && matchesCatFilter(x, st.catFilter || 'ALL'));
    const idx = stageList.findIndex((x) => x.id === it.id);
    const curVal = st.fixes[it.id] != null ? st.fixes[it.id] : '';

    const snip = (s, max = 72) => {
      const t = String(s || '').replace(/\s+/g, ' ').trim();
      return t.length > max ? `${t.slice(0, max - 1)}…` : t;
    };

    const renderFlowStepsHtml = (steps, mode) => {
      const list = (Array.isArray(steps) ? steps : []).map((s) => String(s || '').trim()).filter(Boolean);
      if (!list.length) return '';
      const isJump = mode === 'jump';
      const totalChars = list.reduce((sum, s) => sum + s.length, 0);
      const useInline = list.length <= 2 && totalChars <= 42;
      const boxCls = isJump
        ? `ig-flow-sum ${useInline ? 'is-inline' : 'is-vertical'}`
        : `ig-flow-sum ig-flow-box ${useInline ? 'is-inline' : 'is-vertical'}`;
      const badgeOf = (i, len) => {
        if (!isJump) return String(i + 1);
        if (len === 2) return i === 0 ? 'A' : 'C';
        return String.fromCharCode(65 + Math.min(i, 25));
      };
      if (useInline) {
        return `<div class="${boxCls}">${list.map((s, i) => {
          const isEnd = i === list.length - 1;
          const bCls = isEnd ? (isJump ? ' is-jump' : ' is-ok') : '';
          const tCls = isEnd ? (isJump ? 'ig-flow-sum-c' : 'ig-flow-sum-ok') : 'ig-flow-sum-a';
          const txt = isJump ? esc(s) : fmtRich(s, st.rid, st.activeTerm);
          return `<span class="ig-flow-node"><span class="ig-flow-badge${bCls}">${badgeOf(i, list.length)}</span><span class="${tCls}">${txt}</span></span>`;
        }).join('<span class="ig-flow-arw" aria-hidden="true">→</span>')}</div>`;
      }
      return `<div class="${boxCls}">${list.map((s, i) => {
        const isEnd = i === list.length - 1;
        const bCls = isEnd ? (isJump ? ' is-jump' : ' is-ok') : '';
        const tCls = isEnd ? (isJump ? 'ig-flow-sum-c' : 'ig-flow-sum-ok') : 'ig-flow-sum-a';
        const txt = isJump ? esc(s) : fmtRich(s, st.rid, st.activeTerm);
        const conn = i < list.length - 1
          ? `<span class="ig-flow-vconn${isJump && i === list.length - 2 ? ' is-jump' : ''}" aria-hidden="true"></span>`
          : '';
        return `<div class="ig-flow-node"><span class="ig-flow-badge${bCls}">${badgeOf(i, list.length)}</span><span class="${tCls}">${txt}</span></div>${conn}`;
      }).join('')}</div>`;
    };

    if (isS2) {
      const pm = pillarMeta(it.pillar, isTask1, isSpeaking);
      const doneS2 = Boolean(st.repaired[it.id]);
      const isIns = Boolean(it.isInsertion);
      const pane2 = (st.hintLvl[it.id] || 0) >= 1 ? 1 : 0;
      const hasModel = Boolean(String(it.model || '').trim());
      const fixedTextForPop = buildFixedText(st);
      const resPop = (!isIns && fixedTextForPop) ? resolveStage2SpansOnFixed(st, fixedTextForPop).find((r) => r.item.id === it.id) : null;
      const liveOrig = (resPop && resPop.start >= 0) ? fixedTextForPop.slice(resPop.start, resPop.end) : it.original;
      const s2Diff = (!isIns && liveOrig && hasModel) ? computeWordDiffHtml(liveOrig, it.model) : null;
      const s2ModelHtml = !hasModel
        ? ''
        : (isIns || !liveOrig
          ? esc(it.model)
          : (s2Diff && s2Diff.hasCommonWord
            ? s2Diff.inlineHtml
            : `<span class="ig-diff-old">${esc(liveOrig)}</span><span class="ig-diff-arrow">→</span><span class="ig-diff-new">${esc(it.model)}</span>`));
      const s2WhyHtml = it.noteVi
        ? `<div class="ig-model-why"><strong>Vì sao ghi điểm 7.5+:</strong> ${fmtRich(it.noteVi, st.rid, st.activeTerm)}</div>`
        : '';
      const pane2Html = pane2 === 0 ? `
        <div class="ig-pop-pane">
          <div style="color:var(--ig-ink2);display:flex;flex-direction:column;gap:0.32em;">${(it.ruleLines || []).map((ln) => `<div>${fmtRich(ln, st.rid, st.activeTerm)}</div>`).join('')}</div>
          ${it.steps && it.steps.length ? renderFlowStepsHtml(it.steps, 'domino') : ''}
          ${it.pairs && it.pairs.length ? `<div class="ig-pairs">${it.pairs.map(([a, b]) => `<span class="ig-pair-pill"><span class="ig-pair-old">${esc(a)}</span><span class="ig-pair-new">→ ${esc(b)}</span></span>`).join('')}</div>` : ''}
          ${it.formula ? fmtFormulaHtml(it.formula) : ''}
        </div>
      ` : `
        <div class="ig-pop-pane">
          <div class="ig-model-box">${s2ModelHtml}</div>
          ${s2WhyHtml}
        </div>
      `;

      const ctxHtml = isIns
        ? `<div class="ig-pop-ctx is-ins"><span class="ig-pop-ctx-lbl">Vị trí chèn:</span><span>Ngay sau Đoạn 1 (Mở bài) · Không xóa câu mở bài</span></div>`
        : '';

      return `
        <div id="ig-pop-${st.rid}" class="ig-pop is-s2" onclick="event.stopPropagation();window.IeltsCoachUI._ui.clearTerm('${st.rid}')" style="top:${st.popTop}px;left:${st.popLeft}px;">
          <span class="ig-pop-caret" aria-hidden="true"></span>
          <div class="ig-pop-head">
            <div class="ig-pop-left">
              ${isIns
                ? `<span class="ig-pop-mode-pill">+ Thiếu</span>`
                : `<span class="ig-pop-cat-pill" style="color:${pm.color};"><span class="ig-pop-dot" style="background:${pm.color};"></span>${esc(pm.short)}</span>`}
              <span class="ig-pop-sub">${esc(it.titleVi)}</span>
            </div>
            <div class="ig-pop-nav">
              ${stageList.length > 1 ? `
                <button type="button" class="ig-btn ig-ico-btn" onclick="window.IeltsCoachUI._ui.step('${st.rid}',-1)" aria-label="Mục trước">${SVG.prev}</button>
                <span class="ig-pop-cnt ig-tabnum">${Math.max(1, idx + 1)}/${stageList.length}</span>
                <button type="button" class="ig-btn ig-ico-btn" onclick="window.IeltsCoachUI._ui.step('${st.rid}',1)" aria-label="Mục sau">${SVG.chevR}</button>
              ` : ''}
              <button type="button" class="ig-btn ig-ico-btn" onclick="window.IeltsCoachUI._ui.close('${st.rid}')" aria-label="Đóng">${SVG.close}</button>
            </div>
          </div>

          <div class="ig-pop-body">
            ${ctxHtml}
            <div class="ig-pop-toolbar">
              <div class="ig-pop-toolbar-l">
                <div class="ig-pop-tabs" role="tablist">
                  <button type="button" class="ig-btn ig-pop-tab ${pane2 === 0 ? 'on' : ''}" onclick="window.IeltsCoachUI._ui.setHintPane('${st.rid}',${it.id},0)">Hướng dẫn</button>
                  ${hasModel ? `<button type="button" class="ig-btn ig-pop-tab is-sample ${pane2 === 1 ? 'on' : ''}" onclick="window.IeltsCoachUI._ui.setHintPane('${st.rid}',${it.id},1)">Gợi ý 7.5+</button>` : ''}
                </div>
                ${it.unlockBadge ? `<span class="ig-unlock-pill${doneS2 ? ' done' : ''}">${doneS2 ? '✓ ' : ''}${esc(it.unlockBadge)}</span>` : ''}
              </div>
              ${hasModel ? `<button type="button" class="ig-btn ig-hint-link" onclick="window.IeltsCoachUI._ui.fillUpgradeModel('${st.rid}',${it.id})">Điền thử mẫu</button>` : ''}
            </div>

            ${pane2Html}

            <div class="ig-composer">
              <textarea id="ig-ta-${st.rid}" class="ig-ta" rows="${isIns ? 3 : 2}" placeholder="${isIns ? 'Viết đoạn Overview mới tại đây (Overall, ...)' : 'Viết bản nâng cấp của em tại đây...'}" oninput="window.IeltsCoachUI._ui.draft('${st.rid}',${it.id},this.value)" onkeydown="if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();window.IeltsCoachUI._ui.save('${st.rid}',${it.id});}">${esc(curVal)}</textarea>
              <div class="ig-comp-bar">
                <span class="ig-comp-hint">Enter để lưu · Shift+Enter xuống dòng</span>
                <div class="ig-comp-acts">
                  <button type="button" class="ig-btn ig-send" onclick="window.IeltsCoachUI._ui.save('${st.rid}',${it.id})"><span>${isIns ? 'Chèn vào bài' : 'Lưu nâng cấp'}</span>${SVG.arrow}</button>
                </div>
              </div>
            </div>
            ${st.popErr ? `<div class="ig-pop-err">${esc(st.popErr)}</div>` : ''}
          </div>
        </div>
      `;
    }

    // Step 1 Popover (V15 Adaptive Scaffolding — hides Quy tắc tab when error has no systemic rule!)
    const isFlow = it.kind === 'flow';
    const hasT2 = isFlow
      ? Boolean((it.hintSteps && it.hintSteps.length) || (it.vocabTip && it.vocabTip.length))
      : Boolean((it.ruleLines && it.ruleLines.length) || String(it.formula || '').trim() || (it.pairs && it.pairs.length));
    const hasT3 = Boolean(String(it.model || '').trim());
    let pane = st.hintLvl[it.id] || 0; // 0 = Gợi ý, 1 = Quy tắc/Mạch ý/Phân biệt (adaptive!), 2 = Sample
    if (pane === 1 && !hasT2) pane = 0;
    if (pane === 2 && !hasT3) pane = 0;
    const t2Label = isFlow
      ? 'Mạch ý'
      : ((it.category === 'LR' && it.pairs && it.pairs.length && !it.formula) ? 'Phân biệt' : 'Quy tắc');
    const col = catColor(it.category);
    const qHtml = (it.questionLines || []).map((ln) => `<div>${fmtRich(ln, st.rid, st.activeTerm)}</div>`).join('');

    let paneHtml = '';
    if (pane === 0) {
      paneHtml = isFlow ? `
        <div class="ig-pop-pane">
          ${it.summarySteps && it.summarySteps.length ? renderFlowStepsHtml(it.summarySteps, 'jump') : ''}
          ${qHtml}
        </div>
      ` : `<div class="ig-pop-pane">${qHtml}</div>`;
    } else if (pane === 1) {
      paneHtml = isFlow ? `
        <div class="ig-pop-pane">
          ${it.hintSteps && it.hintSteps.length ? renderFlowStepsHtml(it.hintSteps, 'domino') : ''}
          ${it.vocabTip && it.vocabTip.length ? `<div class="ig-vtip-list">${it.vocabTip.map((v) => `<span class="ig-vtip-chip">${esc(v)}</span>`).join('')}</div>` : ''}
        </div>
      ` : `
        <div class="ig-pop-pane">
          ${(it.ruleLines || []).map((ln) => `<div class="ig-rule-item"><span class="ig-rule-dot">•</span><span>${fmtRich(ln, st.rid, st.activeTerm)}</span></div>`).join('')}
          ${it.pairs && it.pairs.length ? `<div class="ig-pairs">${it.pairs.map(([a, b]) => `<span class="ig-pair-pill"><span class="ig-pair-old">${esc(a)}</span><span class="ig-pair-new">→ ${esc(b)}</span></span>`).join('')}</div>` : ''}
          ${it.formula ? fmtFormulaHtml(it.formula) : ''}
        </div>
      `;
    } else {
      paneHtml = `<div class="ig-pop-pane"><div class="ig-model-box">${esc(it.model)}</div></div>`;
    }

    return `
      <div id="ig-pop-${st.rid}" class="ig-pop" onclick="event.stopPropagation();window.IeltsCoachUI._ui.clearTerm('${st.rid}')" style="top:${st.popTop}px;left:${st.popLeft}px;">
        <span class="ig-pop-caret" aria-hidden="true"></span>
        <div class="ig-pop-head">
          <div class="ig-pop-left">
            <span class="ig-pop-cat-pill" style="color:${col};"><span class="ig-pop-dot" style="background:${col};"></span>${esc(it.category)}</span>
            <span class="ig-pop-sub">${esc(it.titleVi)}</span>
            ${it.severity === 'high' ? `<span class="ig-sev-pill">Ưu tiên</span>` : ''}
          </div>
          <div class="ig-pop-nav">
            ${stageList.length > 1 ? `
              <button type="button" class="ig-btn ig-ico-btn" onclick="window.IeltsCoachUI._ui.step('${st.rid}',-1)" aria-label="Lỗi trước">${SVG.prev}</button>
              <span class="ig-pop-cnt ig-tabnum">${Math.max(1, idx + 1)}/${stageList.length}</span>
              <button type="button" class="ig-btn ig-ico-btn" onclick="window.IeltsCoachUI._ui.step('${st.rid}',1)" aria-label="Lỗi sau">${SVG.chevR}</button>
            ` : ''}
            <button type="button" class="ig-btn ig-ico-btn" onclick="window.IeltsCoachUI._ui.close('${st.rid}')" aria-label="Đóng">${SVG.close}</button>
          </div>
        </div>

        <div class="ig-pop-body">
          <div class="ig-pop-toolbar">
            <div class="ig-pop-toolbar-l">
              <div class="ig-pop-tabs" role="tablist">
                <button type="button" class="ig-btn ig-pop-tab ${pane === 0 ? 'on' : ''}" onclick="window.IeltsCoachUI._ui.setHintPane('${st.rid}',${it.id},0)">Gợi ý</button>
                ${hasT2 ? `<button type="button" class="ig-btn ig-pop-tab ${pane === 1 ? 'on' : ''}" onclick="window.IeltsCoachUI._ui.setHintPane('${st.rid}',${it.id},1)">${t2Label}</button>` : ''}
                ${hasT3 ? `<button type="button" class="ig-btn ig-pop-tab is-sample ${pane === 2 ? 'on' : ''}" onclick="window.IeltsCoachUI._ui.setHintPane('${st.rid}',${it.id},2)">Sample</button>` : ''}
              </div>
            </div>
            ${(!isFlow && !hasT2 && hasT3) ? `<button type="button" class="ig-btn ig-hint-link" onclick="window.IeltsCoachUI._ui.fillQuickFix('${st.rid}',${it.id})">Điền nhanh</button>` : ''}
          </div>

          ${paneHtml}

          <div class="ig-composer">
            <textarea id="ig-ta-${st.rid}" class="ig-ta" rows="2" placeholder="Gõ bản sửa của em tại đây..." oninput="window.IeltsCoachUI._ui.draft('${st.rid}',${it.id},this.value)" onkeydown="if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();window.IeltsCoachUI._ui.save('${st.rid}',${it.id});}">${esc(curVal)}</textarea>
            <div class="ig-comp-bar">
              <span class="ig-comp-hint">Enter để lưu · Shift+Enter xuống dòng</span>
              <div class="ig-comp-acts">
                <button type="button" class="ig-btn ig-send" onclick="window.IeltsCoachUI._ui.save('${st.rid}',${it.id})"><span>Lưu sửa</span>${SVG.arrow}</button>
              </div>
            </div>
          </div>
          ${st.popErr ? `<div class="ig-pop-err">${esc(st.popErr)}</div>` : ''}
        </div>
      </div>
    `;
  }

  function renderStep3Compare(st, s1, s2, d1, d2) {
    const rep = st.report || {};
    const v2 = st.v2Report;
    const order = rep.skill === 'speaking' ? ['fc', 'lr', 'gra', 'pr'] : ['tr', 'cc', 'lr', 'gra'];
    const promptText = String(st.opts?.promptText || rep._regradeContext?.prompt || '').trim();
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
        <div class="ig-cmp-top">
          <div style="display:flex;align-items:baseline;gap:0.7em;flex:1;min-width:240px;">
            ${promptText ? `<span class="ig-task-badge" style="font-size:0.74em;">Đề bài</span><strong style="font-size:0.93em;line-height:1.5;color:var(--ig-ink);">${esc(promptText)}</strong>` : '<strong style="font-size:0.94em;color:var(--ig-ink);">So sánh trước &amp; sau khi sửa</strong>'}
          </div>
          <button type="button" class="ig-btn ig-pill-btn ${st.cmpDiff ? 'on' : ''}" onclick="window.IeltsCoachUI._ui.toggleCmpDiff('${st.rid}')">
            ${st.cmpDiff ? SVG.check : ''}<span>${st.cmpDiff ? 'Đang tô chỗ đổi' : 'Tô chỗ đổi'}</span>
          </button>
        </div>

        ${totalDone === 0 ? `
          <div class="ig-cmp-empty">
            Chưa có chỉnh sửa nào — hãy sửa lỗi ở mục <strong>1. Sửa lỗi</strong> hoặc nâng cấp ở mục <strong>2. Nâng cấp</strong> để đối chiếu và chấm lại điểm.
          </div>
        ` : ''}

        <div class="ig-cmp-grid">
          <div class="ig-cmp-col">
            <div class="ig-cmp-head">
              <div class="ig-seg-switch" role="tablist" aria-label="Chọn bài so sánh cột trái">
                <button type="button" class="ig-btn ig-seg-btn ${leftMode === 'old' ? 'on' : ''}" onclick="window.IeltsCoachUI._ui.setCmpLeft('${st.rid}','old')">Bài cũ</button>
                <button type="button" class="ig-btn ig-seg-btn ${leftMode === 'fixed' ? 'on' : ''}" onclick="window.IeltsCoachUI._ui.setCmpLeft('${st.rid}','fixed')">Bài Fixed (${d1}/${s1.length})</button>
              </div>
              <div class="ig-band-line ig-tabnum">
                ${leftMode === 'old'
                  ? `<span class="ig-band-num">Band ${Number(v1Band).toFixed(1)}</span><span>${critLine(rep)}</span>`
                  : `<span style="font-weight:700;color:var(--ig-ink2);">${d1 > 0 ? `Đã sửa ${d1}/${s1.length} lỗi` : 'Chưa sửa lỗi'}</span>`}
              </div>
            </div>
            <div class="ig-cmp-body is-justified">${wrapParagraphs(diff.lHtml)}</div>
          </div>

          <div class="ig-cmp-col is-new">
            <div class="ig-cmp-head">
              <strong style="font-size:0.94em;color:var(--ig-acc);">Bài Nâng cấp</strong>
              <div style="display:flex;align-items:center;gap:0.8em;flex-wrap:wrap;">
                <div class="ig-band-line ig-tabnum">
                  ${v2
                    ? `<span class="ig-band-num high">Band ${Number(v2Band).toFixed(1)}${delta !== 0 ? ` (${delta > 0 ? `+${delta.toFixed(1)}` : delta.toFixed(1)})` : ''}</span><span>${critLine(v2)}</span>`
                    : `<span style="font-weight:650;color:var(--ig-ink3);">${totalDone > 0 ? 'Chưa chấm lại' : 'Chưa nâng cấp'}</span>`}
                </div>
                ${totalDone >= 1 ? `
                  <button type="button" class="ig-btn ${v2 ? 'ig-pill-btn' : 'ig-cta'}" style="padding:0.4em 0.92em;font-size:0.82em;" ${st.regrading ? 'disabled' : ''} onclick="window.IeltsCoachUI._ui.regradeV2('${st.rid}')">
                    ${st.regrading ? 'Đang chấm...' : (v2 ? 'Chấm lại' : `<span>Chấm lại</span>${SVG.arrow}`)}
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
              <span style="font-size:0.86em;font-weight:700;color:var(--ig-acc);">Đã chốt vòng sửa V1 → V2</span>
            </div>
            ${Array.isArray(v2.revisionAudit) && v2.revisionAudit.length ? `
              <div style="display:flex;flex-direction:column;gap:4px;">
                ${v2.revisionAudit.map((ra) => `
                  <div>
                    <strong style="color:${ra.passed ? 'var(--ig-acc)' : 'var(--ig-tr)'};">${ra.passed ? '✓ Đạt' : '△ Chỉnh thêm'}</strong>
                    <span class="ig-tag ig-tag-${esc(ra.category)}" style="margin:0 5px;">${esc(ra.category)}</span>
                    <span>${esc(ra.noteVi || ra.studentFix)}</span>
                  </div>
                `).join('')}
              </div>
            ` : (v2.overallCommentVi ? `<div style="color:var(--ig-ink2);">${esc(v2.overallCommentVi)}</div>` : '')}
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderMatrix(st) {
    const rep = st.report;
    const tel = rep.telemetry || {};
    const order = rep.skill === 'speaking' ? ['fc', 'lr', 'gra', 'pr'] : ['tr', 'cc', 'lr', 'gra'];
    const v2 = st.v2Report;
    const words = Number(tel.wordCount || (getDisplayText(rep).split(/\s+/).filter(Boolean).length));
    const engBadge = formatEngineBadge(v2 || rep);

    const ovComment = String((v2 || rep).overallCommentVi || rep.overallCommentVi || '').trim();
    const calCheck = String((v2 || rep).calibrationCheck || rep.calibrationCheck || '').trim();
    const topUpgrades = Array.isArray((v2 || rep).topUpgradesVi) && (v2 || rep).topUpgradesVi.length
      ? (v2 || rep).topUpgradesVi
      : (Array.isArray(rep.topUpgradesVi) ? rep.topUpgradesVi : []);
    const evObj = (v2 || rep).evidence || rep.evidence || {};

    return `
      <section id="ig-rubric-${st.rid}" class="ig-rubric-sec">
        <div class="ig-rubric-head">
          <h3>Phân tích chi tiết 4 tiêu chí &amp; Chỉ số phụ</h3>
          <span class="ig-tabnum" style="font-size:0.84em;color:var(--ig-ink3);font-weight:600;">Chuẩn Cambridge May 2023 · ${words} từ${engBadge ? ` · <span title="Engine: ${esc(engBadge.raw)}" style="${engBadge.isFallback ? 'color:var(--ig-tr);font-weight:750;' : ''}">${esc(engBadge.label)}</span>` : ''}</span>
        </div>
        ${(ovComment || calCheck) ? `
          <div class="ig-rubric-overview">
            <span class="ig-rubric-ov-lbl">Nhận xét tổng quát của Giám khảo</span>
            ${ovComment ? `<div>${fmtRich(ovComment, st.rid, st.activeTerm)}</div>` : ''}
            ${calCheck ? `<div class="ig-rubric-ov-cal"><strong>Đối chiếu thang Cambridge:</strong> ${fmtRich(calCheck, st.rid, st.activeTerm)}</div>` : ''}
          </div>
        ` : ''}
        <div class="ig-rubric-grid">
          ${order.map((k) => {
            const c = rep.criteria?.[k] || {};
            const v2c = v2?.criteria?.[k];
            const srcC = v2c || c;
            const short = c.short || k.toUpperCase();
            const b = v2c?.band != null ? v2c.band : c.band;
            const cl = catColor(short);
            const subs = buildSubScores(rep, k, srcC);
            const errCnt = st.items.filter((x) => !x.isGood && x.stage === 1 && x.category === short).length;
            const upCnt = st.items.filter((x) => !x.isGood && x.stage === 2 && x.category === short).length;
            const comment = String(srcC.commentVi || c.commentVi || '').trim();
            const goodList = (Array.isArray(srcC.goodVi) && srcC.goodVi.length ? srcC.goodVi : (Array.isArray(c.goodVi) ? c.goodVi : [])).filter(Boolean);
            const fixList = (Array.isArray(srcC.fixVi) && srcC.fixVi.length ? srcC.fixVi : (Array.isArray(c.fixVi) ? c.fixVi : [])).filter(Boolean);
            const blocker = String(srcC.blockerVi || c.blockerVi || '').trim();
            const nextStep = String(srcC.nextStepVi || c.nextStepVi || '').trim();
            const rawQuote = String(k === 'pr' ? (evObj.prObservation || '') : (evObj[`${k}Quote`] || '')).trim();
            const quote = (rawQuote && !/^(none|no_audio|n\/a|-+)$/i.test(rawQuote)) ? rawQuote : '';
            const jumpBtn = errCnt > 0
              ? `<button type="button" class="ig-btn ig-jump" onclick="window.IeltsCoachUI._ui.jumpCat('${st.rid}','${esc(short)}')"><span>Soi ${errCnt} lỗi</span>${SVG.arrowUp}</button>`
              : (upCnt > 0
                ? `<button type="button" class="ig-btn ig-jump" onclick="window.IeltsCoachUI._ui.jumpCat('${st.rid}','${esc(short)}')"><span>Xem ${upCnt} nâng cấp</span>${SVG.arrowUp}</button>`
                : '');
            return `
              <article id="ig-rcard-${st.rid}-${esc(short)}" class="ig-cell">
                <div class="ig-cell-top">
                  <div style="display:flex;align-items:center;gap:0.55em;min-width:0;">
                    <span class="ig-tag ig-tag-${esc(short)}">${esc(short)}</span>
                    <span class="ig-cell-name">${esc(c.label || short)}</span>
                  </div>
                  <span class="ig-cell-score-wrap">
                    <span class="ig-cell-band-lbl">Band</span>
                    <span class="ig-cell-score ig-tabnum">${b == null ? '—' : (v2c && c.band != null && v2c.band !== c.band ? `${c.band}→${v2c.band}` : `${b}.0`)}</span>
                  </span>
                </div>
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
                ${comment ? `<div class="ig-cell-cmt">${fmtRich(comment, st.rid, st.activeTerm)}</div>` : ''}
                ${(goodList.length || fixList.length) ? `
                  <div class="ig-cell-lists">
                    ${goodList.length ? `
                      <div class="ig-cell-blk">
                        <span class="ig-cell-blk-hd is-good">Điểm làm tốt</span>
                        <ul class="ig-cell-ul">${goodList.map((g) => `<li><span class="ic-good">✓</span><span>${fmtRich(g, st.rid, st.activeTerm)}</span></li>`).join('')}</ul>
                      </div>
                    ` : ''}
                    ${fixList.length ? `
                      <div class="ig-cell-blk">
                        <span class="ig-cell-blk-hd is-fix">Cần khắc phục</span>
                        <ul class="ig-cell-ul">${fixList.map((f) => `<li><span class="ic-fix">×</span><span>${fmtRich(f, st.rid, st.activeTerm)}</span></li>`).join('')}</ul>
                      </div>
                    ` : ''}
                  </div>
                ` : ''}
                ${quote ? `<div class="ig-cell-quote"><span class="ig-cell-quote-lbl">${k === 'pr' ? 'Ghi nhận audio:' : 'Trích dẫn:'}</span>"${esc(quote)}"</div>` : ''}
                ${(blocker || nextStep || jumpBtn) ? `
                  <div class="ig-cell-foot">
                    <div class="ig-cell-foot-txt">
                      ${blocker ? `<div><strong>Rào cản +0.5:</strong> ${fmtRich(blocker, st.rid, st.activeTerm)}</div>` : ''}
                      ${nextStep ? `<div class="ig-cell-next"><strong>→ Hướng bứt band:</strong> ${fmtRich(nextStep, st.rid, st.activeTerm)}</div>` : ''}
                    </div>
                    ${jumpBtn}
                  </div>
                ` : ''}
              </article>
            `;
          }).join('')}
        </div>
        ${topUpgrades.length ? `
          <div class="ig-rubric-roadmap">
            <span class="ig-rubric-ov-lbl">Chiến lược ưu tiên để lên +0.5 / +1.0 Band</span>
            <ol>${topUpgrades.map((u) => `<li>${fmtRich(u, st.rid, st.activeTerm)}</li>`).join('')}</ol>
          </div>
        ` : ''}
      </section>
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
    const hasPaper = Boolean(String(tel.originalText || tel.rawText || '').trim()) || (Array.isArray(tel.wordStamps) && tel.wordStamps.length >= 3);
    const activeStage = hasPaper ? (st.stage === 4 ? 1 : st.stage) : 1;

    const activeFilter = st.catFilter || 'ALL';
    const nextS1 = st.items.find((x) => !x.isGood && x.stage === 1 && matchesCatFilter(x, activeFilter) && !st.repaired[x.id])
      || st.items.find((x) => !x.isGood && x.stage === 1 && matchesCatFilter(x, activeFilter));
    const activeP = st.pillarFilter || 'ALL';
    const nextS2 = st.items.find((x) => !x.isGood && x.stage === 2 && matchesPillarFilter(x, activeP) && !st.repaired[x.id])
      || st.items.find((x) => !x.isGood && x.stage === 2 && matchesPillarFilter(x, activeP));

    const nextBtnHtml = activeStage === 1 && nextS1
      ? `<button type="button" class="ig-btn ig-step-link" onclick="window.IeltsCoachUI._ui.startStage('${st.rid}')"><span>Sửa từ #${nextS1.id}</span>${SVG.arrow}</button>`
      : (activeStage === 2 && nextS2
        ? `<button type="button" class="ig-btn ig-step-link" onclick="window.IeltsCoachUI._ui.open('${st.rid}',${nextS2.id},event)"><span>Nâng cấp tiếp</span>${SVG.arrow}</button>`
        : (activeStage === 2 ? `<button type="button" class="ig-btn ig-step-link" onclick="window.IeltsCoachUI._ui.setStage('${st.rid}',3)"><span>Sang So sánh</span>${SVG.arrow}</button>` : ''));

    const topBarLeftHtml = String(st.opts?.topBarLeftHtml || '').trim();
    const topBarRightHtml = String(st.opts?.topBarRightHtml || '').trim();
    const showStickyBand = !(st.opts?.hideStickyBand || topBarRightHtml);

    return `
      <div class="ig-bar">
        <div class="ig-bar-left">
          ${topBarLeftHtml ? `${topBarLeftHtml}<span class="ig-bar-sep" aria-hidden="true"></span>` : ''}
          <div class="ig-steps" role="tablist" aria-label="Chế độ xem và tự sửa bài">
            <button type="button" id="ig-tab-${st.rid}-1" role="tab" aria-selected="${activeStage === 1 ? 'true' : 'false'}" class="ig-btn ig-step ${activeStage === 1 ? 'on' : (ok1 ? 'done' : '')}" onclick="window.IeltsCoachUI._ui.setStage('${st.rid}',1)">
              <span class="ig-step-num">${ok1 ? SVG.check : '1'}</span>
              <span>Sửa lỗi</span>
              <span class="ig-step-cnt ig-tabnum">${d1}/${s1.length}</span>
            </button>
            ${hasPaper ? `
              <button type="button" id="ig-tab-${st.rid}-2" role="tab" aria-selected="${activeStage === 2 ? 'true' : 'false'}" class="ig-btn ig-step ${activeStage === 2 ? 'on' : (ok2 ? 'done' : '')}" onclick="window.IeltsCoachUI._ui.setStage('${st.rid}',2)">
                <span class="ig-step-num">${ok2 ? SVG.check : '2'}</span>
                <span>Nâng cấp</span>
                <span class="ig-step-cnt ig-tabnum">${d2}/${s2.length}</span>
              </button>
              <button type="button" id="ig-tab-${st.rid}-3" role="tab" aria-selected="${activeStage === 3 ? 'true' : 'false'}" class="ig-btn ig-step ${activeStage === 3 ? 'on' : ''}" onclick="window.IeltsCoachUI._ui.setStage('${st.rid}',3)">
                <span class="ig-step-num">3</span>
                <span>So sánh</span>
              </button>
            ` : ''}
          </div>
        </div>
        <div class="ig-bar-right">
          <div class="ig-zoom" role="group" aria-label="Thu phóng tài liệu">
            <button id="ig-zm-${st.rid}" type="button" class="ig-btn ig-zoom-btn" ${st.pct <= MIN_PCT ? 'disabled' : ''} onclick="window.IeltsCoachUI._ui.stepZoom('${st.rid}',-10)" title="Thu nhỏ 10%" aria-label="Thu nhỏ 10%">${SVG.minus}</button>
            <input id="ig-zr-${st.rid}" class="ig-z-range" type="range" min="${MIN_PCT}" max="${MAX_PCT}" step="1" value="${st.pct}" oninput="window.IeltsCoachUI._ui.setPct('${st.rid}',this.value)" aria-label="Kéo thu phóng tài liệu từ 50% đến 150%" />
            <button id="ig-zv-${st.rid}" type="button" class="ig-btn ig-zoom-val ig-tabnum" onclick="window.IeltsCoachUI._ui.resetZoom('${st.rid}')" title="Về chuẩn 100%">${st.pct}%</button>
            <button id="ig-zp-${st.rid}" type="button" class="ig-btn ig-zoom-btn" ${st.pct >= MAX_PCT ? 'disabled' : ''} onclick="window.IeltsCoachUI._ui.stepZoom('${st.rid}',10)" title="Phóng to 10%" aria-label="Phóng to 10%">${SVG.plus}</button>
          </div>
          ${showStickyBand ? `<span class="ig-sticky-band ig-tabnum ${bandTone(band)}">Band ${Number(band).toFixed(1)}${v2 && delta > 0 ? ` (+${delta.toFixed(1)})` : ''}</span>` : ''}
          ${topBarRightHtml}
        </div>
      </div>

      ${st.lockNotice ? `<div class="ig-notice">${esc(st.lockNotice)}</div>` : ''}

      <div id="ig-paper-${st.rid}" class="ig-paper-wrap">
        ${hasPaper && activeStage === 3 ? `
          <div role="tabpanel" id="ig-panel-${st.rid}-3" aria-labelledby="ig-tab-${st.rid}-3">
            ${renderStep3Compare(st, s1, s2, d1, d2)}
          </div>
        ` : `
          <div role="tabpanel" id="ig-panel-${st.rid}-${activeStage}" aria-labelledby="ig-tab-${st.rid}-${activeStage}" class="ig-stage-wrap">
            <div class="ig-sheet">
              ${renderEdgeHandles(st.rid)}
              ${renderDocHeader(st, activeStage === 1)}
              ${hasPaper ? renderFilterRow(st, nextBtnHtml) : ''}
              ${hasPaper ? (activeStage === 1 ? renderStep1Paper(st) : renderStep2Paper(st)) : ''}
              ${hasPaper && activeStage === 1 ? renderUnmatchedS1(st) : ''}
              ${hasPaper ? (activeStage === 1 ? `
                <div class="ig-paper-foot">
                  <div class="ig-dots">
                    <span class="ig-dot"><i style="background:var(--ig-gra);"></i>Ngữ pháp &amp; Dấu câu</span>
                    <span class="ig-dot"><i style="background:var(--ig-tr);"></i>${rep.skill === 'speaking' ? 'Âm cuối' : (rep.mode === 'task1' ? 'Số liệu & Overview' : 'Logic & Ý')}</span>
                    <span class="ig-dot"><i style="background:var(--ig-lr);"></i>Từ vựng</span>
                    <span class="ig-dot"><i style="background:var(--ig-acc);"></i>Điểm sáng</span>
                  </div>
                  <div class="ig-foot-actions">
                    <button type="button" class="ig-btn ig-cta" onclick="window.IeltsCoachUI._ui.setStage('${st.rid}',${s2.length > 0 ? 2 : 3})">
                      <span>${s2.length > 0 ? 'Sang Bước 2: Nâng cấp' : 'Sang Bước 3: So sánh'}</span>${SVG.arrow}
                    </button>
                    <button type="button" class="ig-btn ig-cta-sub" ${st.regrading ? 'disabled' : ''} onclick="window.IeltsCoachUI._ui.regradeV2('${st.rid}')" title="Nộp lại ngay bài đã sửa lỗi để chấm điểm (không cần qua Bước 2)">
                      <span>${st.regrading ? 'Đang chấm lại...' : (d1 > 0 ? `✓ Nộp lại chấm điểm (${d1}/${s1.length} lỗi đã sửa)` : '✓ Nộp lại chấm điểm ngay (không cần Nâng cấp)')}</span>
                    </button>
                  </div>
                </div>
              ` : `
                <div class="ig-paper-foot">
                  <span>Bấm trực tiếp vào các cụm có nhãn màu trên <strong>Bài Fixed</strong> để nâng cấp ngay trong mạch văn.</span>
                  <div class="ig-foot-actions">
                    <button type="button" class="ig-btn ig-cta" onclick="window.IeltsCoachUI._ui.setStage('${st.rid}',3)">
                      <span>Sang Bước 3: So sánh</span>${SVG.arrow}
                    </button>
                    <button type="button" class="ig-btn ig-cta-sub" ${st.regrading ? 'disabled' : ''} onclick="window.IeltsCoachUI._ui.regradeV2('${st.rid}')">
                      <span>${st.regrading ? 'Đang chấm lại...' : '✓ Nộp lại chấm điểm ngay (V2)'}</span>
                    </button>
                  </div>
                </div>
              `) : ''}
              ${activeStage === 1 ? renderMatrix(st) : ''}
              ${renderPopover(st)}
            </div>
          </div>
        `}
      </div>
    `;
  }

  function applyPctLive(rid, nextPct) {
    const st = _STORE[rid];
    if (!st) return;
    const p = Math.max(MIN_PCT, Math.min(MAX_PCT, Math.round(Number(nextPct) || DEF_PCT)));
    st.pct = p;
    savePct(p);
    if (typeof document === 'undefined') return;
    const host = document.getElementById(rid);
    if (host && host.style) {
      host.style.setProperty('--ig-pct', String(p));
      host.style.setProperty('--ig-z', String(pctToScale(p)));
    }
    const slider = document.getElementById(`ig-zr-${rid}`);
    if (slider && Number(slider.value) !== p) slider.value = String(p);
    const valBtn = document.getElementById(`ig-zv-${rid}`);
    if (valBtn) valBtn.textContent = `${p}%`;
    const minus = document.getElementById(`ig-zm-${rid}`);
    const plus = document.getElementById(`ig-zp-${rid}`);
    if (minus) minus.disabled = p <= MIN_PCT;
    if (plus) plus.disabled = p >= MAX_PCT;
    if (st.openId && (st.stage === 1 || st.stage === 2)) positionPopover(st, false);
  }

  function findScrollParent(el) {
    if (!el || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return null;
    let cur = el.parentElement;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      const ov = window.getComputedStyle(cur).overflowY;
      if ((ov === 'auto' || ov === 'scroll') && cur.scrollHeight > cur.clientHeight + 4) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  function positionPopover(st, ensureVisible) {
    if (typeof document === 'undefined' || !st.openId) return;
    const pop = document.getElementById(`ig-pop-${st.rid}`);
    const hl = document.getElementById(`ig-hl-${st.rid}-${st.openId}`);
    const sheet = pop?.closest?.('.ig-sheet') || document.getElementById(`ig-paper-${st.rid}`);
    if (!pop || !sheet || !hl) return;
    if (typeof window !== 'undefined' && window.innerWidth <= 640) return;

    const sRect = sheet.getBoundingClientRect();
    const hRect = hl.getBoundingClientRect();
    const rects = typeof hl.getClientRects === 'function' ? hl.getClientRects() : null;
    const lastRect = rects && rects.length ? rects[rects.length - 1] : hRect;
    const popW = pop.offsetWidth || (st.stage === 2 ? 560 : 460);

    // Always place cleanly BELOW the highlighted sentence so it never covers the text
    const top = Math.max(12, (lastRect.bottom - sRect.top) + 12);
    const anchorCenterX = (lastRect.left - sRect.left) + (lastRect.width / 2);
    let left = anchorCenterX - (popW / 2);
    left = Math.max(16, Math.min(left, Math.max(16, sRect.width - popW - 16)));
    const caretX = Math.max(22, Math.min(popW - 22, anchorCenterX - left));

    st.popTop = Math.round(top);
    st.popLeft = Math.round(left);
    pop.style.top = `${st.popTop}px`;
    pop.style.left = `${st.popLeft}px`;
    pop.style.setProperty('--ig-caret-x', `${Math.round(caretX)}px`);

    if (ensureVisible && typeof window !== 'undefined') {
      const pr = pop.getBoundingClientRect();
      const overflow = pr.bottom - ((window.innerHeight || 900) - 28);
      if (overflow > 0) {
        const scroller = findScrollParent(sheet);
        if (scroller && typeof scroller.scrollBy === 'function') scroller.scrollBy({ top: overflow, behavior: 'smooth' });
        else if (typeof window.scrollBy === 'function') window.scrollBy({ top: overflow, behavior: 'smooth' });
      }
    }
  }

  function rerender(rid) {
    const st = _STORE[rid];
    if (!st || typeof document === 'undefined') return;
    const host = document.getElementById(rid);
    if (!host) return;

    // Preserve scroll position so clicking terms or popover tabs NEVER jerks the screen
    const scroller = findScrollParent(host);
    const prevScrollTop = scroller ? scroller.scrollTop : (typeof window !== 'undefined' ? window.scrollY : 0);

    if (host.style) {
      host.style.setProperty('--ig-pct', String(st.pct));
      host.style.setProperty('--ig-z', String(pctToScale(st.pct)));
    }
    host.innerHTML = buildInnerHtml(st);

    if (scroller) scroller.scrollTop = prevScrollTop;
    else if (typeof window !== 'undefined' && prevScrollTop > 0 && typeof window.scrollTo === 'function') window.scrollTo(0, prevScrollTop);

    if (st.openId && (st.stage === 1 || st.stage === 2)) {
      const shouldEnsure = Boolean(st.justOpenedPop);
      st.justOpenedPop = false;
      positionPopover(st, shouldEnsure);
      const ta = document.getElementById(`ig-ta-${rid}`);
      if (ta) {
        const autoGrow = () => {
          ta.style.height = 'auto';
          ta.style.height = `${Math.min(160, Math.max(28, ta.scrollHeight))}px`;
        };
        if (ta.style) autoGrow();
        if (!st.activeTerm && typeof ta.focus === 'function') {
          try { ta.focus({ preventScroll: true }); } catch (_) { ta.focus(); }
          try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (_) {}
        }
      }
    }
  }

  const _ui = {
    getState(rid) { return _STORE[rid] || null; },
    setStage(rid, targetStage) {
      const st = _STORE[rid];
      if (!st) return false;
      const t = [1, 2, 3].includes(Number(targetStage)) ? Number(targetStage) : 1;
      st.lockNotice = '';
      st.stage = t;
      st.openId = null;
      st.activeTerm = null;
      rerender(rid);
      return true;
    },
    setPct(rid, val) { applyPctLive(rid, val); },
    stepZoom(rid, delta) {
      const st = _STORE[rid];
      if (!st) return;
      const d = Math.abs(Number(delta || 0)) <= 2 ? Number(delta || 0) * 5 : Number(delta || 0);
      applyPctLive(rid, st.pct + d);
    },
    resetZoom(rid) { applyPctLive(rid, DEF_PCT); },
    togglePrompt(rid) {
      const st = _STORE[rid];
      if (!st) return;
      st.promptCollapsed = !st.promptCollapsed;
      rerender(rid);
    },
    toggleChart(rid) { _ui.togglePrompt(rid); },
    focusCriterion(rid, short) {
      const st = _STORE[rid];
      if (!st) return;
      const cat = String(short || '').toUpperCase();
      if (st.stage !== 1) {
        st.stage = 1;
        st.openId = null;
        st.activeTerm = null;
        rerender(rid);
      }
      if (typeof document !== 'undefined') {
        document.getElementById(`ig-rcard-${rid}-${cat}`)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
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
    setHintPane(rid, itemId, paneIdx) {
      const st = _STORE[rid];
      if (!st) return 0;
      st.hintLvl[itemId] = Math.max(0, Math.min(2, Number(paneIdx || 0)));
      st.activeTerm = null;
      rerender(rid);
      return st.hintLvl[itemId];
    },
    toggleUpgradeModel(rid, itemId) {
      const st = _STORE[rid];
      if (!st) return;
      st.hintLvl[itemId] = (st.hintLvl[itemId] || 0) >= 1 ? 0 : 1;
      st.activeTerm = null;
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
    fillQuickFix(rid, itemId) {
      const st = _STORE[rid];
      if (!st) return;
      const it = st.items.find((x) => x.id === itemId && x.stage === 1);
      if (!it || !it.model) return;
      st.fixes[itemId] = it.model;
      st.hintLvl[itemId] = 2;
      rerender(rid);
    },
    open(rid, itemId, ev) {
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      const st = _STORE[rid];
      if (!st) return false;
      const it = st.items.find((x) => x.id === itemId);
      if (!it || it.isGood) return false;
      st.stage = it.stage === 2 ? 2 : 1;
      if (st.stage === 2 && st.pillarFilter && st.pillarFilter !== 'ALL' && !matchesPillarFilter(it, st.pillarFilter)) {
        st.pillarFilter = 'ALL';
      }
      if (st.stage === 1 && st.catFilter && st.catFilter !== 'ALL' && !matchesCatFilter(it, st.catFilter)) {
        st.catFilter = 'ALL';
      }
      st.lockNotice = '';
      st.popErr = '';
      st.openId = itemId;
      st.activeTerm = null;
      st.justOpenedPop = true;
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
      if (typeof document !== 'undefined') {
        const ta = document.getElementById(`ig-ta-${rid}`);
        if (ta && ta.style) {
          ta.style.height = 'auto';
          ta.style.height = `${Math.min(160, Math.max(28, ta.scrollHeight))}px`;
        }
      }
    },
    moreHint(rid, itemId) {
      const st = _STORE[rid];
      if (!st) return 0;
      st.hintLvl[itemId] = Math.min(2, (st.hintLvl[itemId] || 0) + 1);
      st.activeTerm = null;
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
        st.popErr = item.isInsertion ? 'Viết đoạn bổ sung trước khi chèn vào bài.' : (item.stage === 2 ? 'Gõ bản nâng cấp trước khi lưu.' : 'Gõ bản sửa trước khi lưu.');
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
        st.justOpenedPop = Boolean(rem);
      } else {
        const pf = st.pillarFilter || 'ALL';
        const rem = st.items.find((x) => !x.isGood && x.stage === 2 && matchesPillarFilter(x, pf) && !st.repaired[x.id]);
        st.openId = rem ? rem.id : null;
        st.justOpenedPop = Boolean(rem);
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
      if (s1Target) {
        st.stage = 1;
        st.catFilter = 'ALL';
        _ui.open(rid, s1Target.id);
        if (typeof document !== 'undefined') {
          document.getElementById(`ig-hl-${rid}-${s1Target.id}`)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        }
      } else if (s2Target) {
        st.stage = 2;
        st.pillarFilter = 'ALL';
        _ui.open(rid, s2Target.id);
        if (typeof document !== 'undefined') {
          document.getElementById(`ig-hl-${rid}-${s2Target.id}`)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        }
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
      showGradingModal('Giám khảo Totoro đang chấm lại Bản Nâng cấp V2 & nghiệm thu từng lỗi đã sửa...', { force: true, mode: st.report?.skill === 'speaking' ? 'speaking' : (st.report?.mode === 'task1' ? 'task1' : 'task2') });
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
        hideGradingModal();
        st.regrading = false;
        rerender(rid);
      }
    },
  };

  /* Global Delegated Events: Click-away, Esc/Alt+Arrow, Edge Drag Resize (60fps), Ctrl+Wheel Zoom */
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function' && !global.__igV10Bound) {
    global.__igV10Bound = true;

    document.addEventListener('click', (e) => {
      if (e.target && e.target.closest && (e.target.closest('.ig-pop') || e.target.closest('.ig-hl') || e.target.closest('.ig-unm-btn'))) return;
      Object.keys(_STORE).forEach((rid) => {
        if (_STORE[rid]?.openId) _ui.close(rid);
      });
    });

    document.addEventListener('keydown', (e) => {
      const openRid = Object.keys(_STORE).find((rid) => _STORE[rid]?.openId);
      if (!openRid) return;
      const st = _STORE[openRid];
      if (e.key === 'Escape') {
        e.preventDefault();
        if (st.activeTerm) _ui.clearTerm(openRid);
        else _ui.close(openRid);
      } else if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        _ui.step(openRid, 1);
      } else if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        _ui.step(openRid, -1);
      }
    });

    document.addEventListener('pointerdown', (e) => {
      const handle = e.target?.closest?.('[data-ig-edge]');
      if (!handle) return;
      const rid = handle.dataset.igRid;
      const side = handle.dataset.igEdge;
      const host = document.getElementById(rid);
      if (!host) return;
      e.preventDefault();
      const pid = e.pointerId;
      host.classList.add('is-dragging');
      try { handle.setPointerCapture(pid); } catch (_) {}

      const onMove = (ev) => {
        if (ev.pointerId !== pid) return;
        const rect = host.getBoundingClientRect();
        const center = rect.left + Math.max(320, rect.width || window.innerWidth) / 2;
        const half = side === 'right' ? (ev.clientX - center) : (center - ev.clientX);
        applyPctLive(rid, ((half * 2) / BASE_SHEET_PX) * 100);
      };
      const onUp = (ev) => {
        if (ev.pointerId !== pid) return;
        host.classList.remove('is-dragging');
        try { handle.releasePointerCapture(pid); } catch (_) {}
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });

    document.addEventListener('dblclick', (e) => {
      const handle = e.target?.closest?.('[data-ig-edge]');
      if (handle && handle.dataset.igRid) applyPctLive(handle.dataset.igRid, DEF_PCT);
    });

    document.addEventListener('wheel', (e) => {
      if (!e.ctrlKey) return;
      const host = e.target?.closest?.('.ig-report');
      if (!host || !host.id || !_STORE[host.id]) return;
      e.preventDefault();
      applyPctLive(host.id, _STORE[host.id].pct + (e.deltaY < 0 ? 4 : -4));
    }, { passive: false });
  }

  /* =========================================================================
     EXAMINER TOTORO GRADING MODAL (Native <dialog> Top-Layer + Smooth Exit)
     ========================================================================= */
  const MODAL_ID = 'ig-totoro-grading-dialog';
  let _modalTimer = null;
  let _modalStartMs = 0;
  let _modalMinimized = false;
  let _modalLastLabel = '';
  let _modalCheckInline = false;
  let _modalSeq = 0;
  let _supportsDisplayTransition;

  function canTransitionDisplay() {
    if (_supportsDisplayTransition !== undefined) return _supportsDisplayTransition;
    if (typeof window === 'undefined' || !window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document?.body) {
      return false;
    }
    try {
      const probe = document.createElement('div');
      probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
      document.body.appendChild(probe);
      window.getComputedStyle(probe).display;
      probe.style.display = 'none';
      _supportsDisplayTransition = window.getComputedStyle(probe).display === 'block';
      probe.remove();
      return _supportsDisplayTransition;
    } catch (_) {
      return false;
    }
  }

  function supportsTopLayerExit() {
    return typeof window !== 'undefined' && Boolean(window.CSS?.supports?.('overlay', 'auto')) && canTransitionDisplay();
  }

  async function closeTopLayerDialog(dlg) {
    if (!dlg || !dlg.open) return;
    if (!supportsTopLayerExit()) {
      dlg.setAttribute('data-closing', '');
      const anims = typeof dlg.getAnimations === 'function' ? dlg.getAnimations({ subtree: true }) : [];
      if (anims.length > 0) {
        await Promise.race([
          Promise.allSettled(anims.map((a) => a.finished)),
          new Promise((r) => setTimeout(r, 340)),
        ]);
      }
      if (!dlg.hasAttribute('data-closing')) return;
      dlg.removeAttribute('data-closing');
    }
    try { dlg.close(); } catch (_) {}
  }

  const TOTORO_MINI_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.6 8.2 6.8 3.6c-.1-.5.5-.8.9-.4l3.1 2.9a7.2 7.2 0 0 1 2.4 0l3.1-2.9c.4-.4 1-.1.9.4l-.8 4.6a7.2 7.2 0 0 1 3.1 5.9c0 3.7-3.3 6.4-7.5 6.4S4.5 17.8 4.5 14.1a7.2 7.2 0 0 1 3.1-5.9Z"/><circle cx="9.2" cy="12.6" r="2.2"/><circle cx="14.8" cy="12.6" r="2.2"/><path d="M11.4 12.6h1.2"/><path d="M10.8 16.5l1.2-1 1.2 1"/></svg>`;
  const STEP_CHK_SVG = `<svg width="11" height="11" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.6 7.4 5.6 10.4 11.4 3.8"/></svg>`;
  const CHEV_DOWN_SVG = `<svg width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 5.2 7 9l3.8-3.8"/></svg>`;

  function renderTotoroEmblemSvg() {
    const circ = (2 * Math.PI * 46).toFixed(1);
    return `
      <svg class="ig-tgd-svg" viewBox="0 0 112 112" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="igTgdGrad" x1="14" y1="14" x2="98" y2="98" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="var(--tgd-acc)"/>
            <stop offset="100%" stop-color="var(--tgd-acc2)"/>
          </linearGradient>
          <linearGradient id="igTgdBody" x1="56" y1="24" x2="56" y2="86" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="var(--tgd-acc)" stop-opacity="0.14"/>
            <stop offset="100%" stop-color="var(--tgd-acc)" stop-opacity="0.04"/>
          </linearGradient>
        </defs>
        <g class="ig-tgd-orbit">
          <circle cx="56" cy="56" r="53" stroke="var(--tgd-bd2)" stroke-width="1" stroke-dasharray="2.5 5.5"/>
          <circle cx="56" cy="3" r="2" fill="var(--tgd-acc)"/>
          <circle cx="109" cy="56" r="1.5" fill="var(--tgd-bd2)"/>
          <circle cx="56" cy="109" r="1.5" fill="var(--tgd-bd2)"/>
          <circle cx="3" cy="56" r="1.5" fill="var(--tgd-bd2)"/>
        </g>
        <circle cx="56" cy="56" r="46" stroke="var(--tgd-bd)" stroke-width="2.2"/>
        <circle class="ig-tgd-arc" data-ig-tgd-arc cx="56" cy="56" r="46" stroke="url(#igTgdGrad)" stroke-width="2.6" stroke-linecap="round"
          stroke-dasharray="${circ}" stroke-dashoffset="${(Number(circ) * 0.86).toFixed(1)}" transform="rotate(-90 56 56)"/>
        <circle cx="56" cy="56" r="38" fill="var(--tgd-bg)" stroke="var(--tgd-bd)" stroke-width="1"/>
        <path d="M40.5 41.2 38.2 28.4c-.3-1.4 1.3-2.3 2.4-1.3l8.1 7.2a19.8 19.8 0 0 1 14.6 0l8.1-7.2c1.1-1 2.7-.1 2.4 1.3l-2.3 12.8c4.9 4.5 7.7 10.6 7.7 17.3 0 12.8-10.2 21.7-23.2 21.7s-23.2-8.9-23.2-21.7c0-6.7 2.8-12.8 7.7-17.3Z"
          fill="url(#igTgdBody)" stroke="var(--tgd-acc)" stroke-width="2" stroke-linejoin="round"/>
        <circle cx="46.6" cy="53.6" r="6.8" fill="var(--tgd-bg)" stroke="var(--tgd-ink)" stroke-width="1.9"/>
        <circle cx="65.4" cy="53.6" r="6.8" fill="var(--tgd-bg)" stroke="var(--tgd-ink)" stroke-width="1.9"/>
        <path d="M53.4 53.6h5.2" stroke="var(--tgd-ink)" stroke-width="1.9" stroke-linecap="round"/>
        <circle cx="46.8" cy="53.8" r="2.1" fill="var(--tgd-ink)"/>
        <circle cx="65.2" cy="53.8" r="2.1" fill="var(--tgd-ink)"/>
        <path d="M43.8 50.6l1.6-1.4M62.6 50.6l1.6-1.4" stroke="var(--tgd-acc)" stroke-width="1.3" stroke-linecap="round" opacity=".75"/>
        <path d="M34.5 55.2l-6.2-.8M35 58.6l-5.6 1.2M77.5 55.2l6.2-.8M77 58.6l5.6 1.2" stroke="var(--tgd-acc)" stroke-width="1.4" stroke-linecap="round" opacity=".7"/>
        <path d="M47 67.2l2.6-2.4 2.6 2.4M53.4 66.2l2.6-2.4 2.6 2.4M59.8 67.2l2.6-2.4 2.6 2.4" stroke="var(--tgd-acc)" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
        <g class="ig-tgd-nib">
          <circle cx="88" cy="86" r="13.5" fill="var(--tgd-acc)" stroke="var(--tgd-bg)" stroke-width="2.6"/>
          <path d="M84.2 90.2l2.2-6.8 5.4-3.6-3.6 5.4-6.8 2.2M87.4 86.6l2.4-2.4" stroke="#FFFFFF" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/>
        </g>
      </svg>
    `;
  }

  function inferModalCrits(label, modeHint) {
    const raw = `${modeHint || ''} ${label || ''}`.toLowerCase();
    if (/speaking|fc\s*\/\s*lr/.test(raw)) {
      return [
        { code: 'FC', lbl: 'Trôi chảy' },
        { code: 'LR', lbl: 'Từ vựng' },
        { code: 'GRA', lbl: 'Ngữ pháp' },
        { code: 'PR', lbl: 'Phát âm' },
      ];
    }
    if (/task\s*1|ta\s*\/\s*cc/.test(raw)) {
      return [
        { code: 'TA', lbl: 'Số liệu' },
        { code: 'CC', lbl: 'Mạch lạc' },
        { code: 'LR', lbl: 'Từ vựng' },
        { code: 'GRA', lbl: 'Ngữ pháp' },
      ];
    }
    return [
      { code: 'TR', lbl: 'Lập luận' },
      { code: 'CC', lbl: 'Mạch lạc' },
      { code: 'LR', lbl: 'Từ vựng' },
      { code: 'GRA', lbl: 'Ngữ pháp' },
    ];
  }

  function inferModalSteps(label, modeHint) {
    const raw = `${modeHint || ''} ${label || ''}`.toLowerCase();
    if (/speaking|fc\s*\/\s*lr/.test(raw)) {
      return [
        'Nghe bản ghi & đọc toàn bộ bài nói của bạn',
        'Chấm độc lập 4 tiêu chí Cambridge (FC · LR · GRA · PR)',
        'Soi lỗi phát âm, ngữ pháp & gợi ý nâng Band 7.5+',
      ];
    }
    if (/full\s*test|part\s*1\s*ta/.test(raw)) {
      return [
        'Đọc bài làm Part 1 & Part 2 cùng yêu cầu đề',
        'Chấm độc lập 4 tiêu chí & tính trọng số 1/3 + 2/3',
        'Soi lỗi từng câu & tổng hợp gợi ý phá trần điểm',
      ];
    }
    if (/task\s*1|ta\s*\/\s*cc/.test(raw)) {
      return [
        'Đọc bài làm & đối chiếu xu hướng, số liệu trên biểu đồ gốc',
        'Chấm độc lập 4 tiêu chí Cambridge May 2023 (TA · CC · LR · GRA)',
        'Soi lỗi từng câu & thiết kế gợi ý phá trần điểm',
      ];
    }
    return [
      'Đọc toàn văn bài viết & đối chiếu yêu cầu đề bài',
      'Chấm độc lập 4 tiêu chí Cambridge May 2023 (TR · CC · LR · GRA)',
      'Soi lỗi từng câu & thiết kế gợi ý phá trần điểm',
    ];
  }

  function updateGradingModalProgress(dlg) {
    if (!dlg || !dlg.open) return;
    const elapsedSec = Math.max(0, Math.floor((Date.now() - _modalStartMs) / 1000));
    const timeEl = dlg.querySelector('[data-ig-tgd-time]');
    if (timeEl) timeEl.textContent = `${String(elapsedSec).padStart(2, '0')}s`;

    const activeIdx = elapsedSec < 4 ? 0 : (elapsedSec < 10 ? 1 : 2);
    const pct = elapsedSec < 4
      ? Math.min(34, 14 + elapsedSec * 5)
      : (elapsedSec < 10 ? Math.min(68, 36 + (elapsedSec - 4) * 5) : Math.min(92, 70 + Math.floor((elapsedSec - 10) * 1.4)));
    const barEl = dlg.querySelector('[data-ig-tgd-bar]');
    if (barEl) {
      barEl.style.width = `${pct}%`;
    }

    const critIdx = elapsedSec < 3 ? 0 : (elapsedSec < 7 ? 1 : (elapsedSec < 11 ? 2 : 3));
    const critEls = dlg.querySelectorAll('[data-ig-tgd-crit]');
    critEls.forEach((el, idx) => {
      el.classList.toggle('is-done', idx < critIdx);
      el.classList.toggle('is-active', idx === critIdx);
    });

    const stepEls = dlg.querySelectorAll('[data-ig-tgd-step]');
    stepEls.forEach((el, idx) => {
      const ico = el.querySelector('.ig-tgd-ico');
      el.classList.toggle('is-done', idx < activeIdx);
      el.classList.toggle('is-active', idx === activeIdx);
      if (ico) {
        ico.innerHTML = idx < activeIdx
          ? STEP_CHK_SVG
          : (idx === activeIdx ? '<span class="ig-spin" style="width:10px;height:10px;border-width:2px;" aria-hidden="true"></span>' : String(idx + 1));
      }
    });

    if (_modalCheckInline && elapsedSec >= 2 && typeof document !== 'undefined' && !document.querySelector('.ig-loading')) {
      hideGradingModal();
    }
  }

  function ensureGradingDialog() {
    if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') return null;
    injectStyles();
    let dlg = document.getElementById(MODAL_ID);
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = MODAL_ID;
      dlg.className = 'ig-tgd';
      dlg.setAttribute('aria-labelledby', 'ig-tgd-title');
      dlg.setAttribute('closedby', 'none');
      dlg.addEventListener('cancel', (ev) => {
        ev.preventDefault();
        _modalMinimized = true;
        closeTopLayerDialog(dlg);
      });
      dlg.addEventListener('close', () => {
        if (_modalTimer) { clearInterval(_modalTimer); _modalTimer = null; }
      });
      document.body.appendChild(dlg);
    }
    return dlg;
  }

  function showGradingModal(label, opts = {}) {
    if (typeof document === 'undefined' || !document.body) return false;
    if (_modalMinimized && !opts.force) return false;
    const dlg = ensureGradingDialog();
    if (!dlg || typeof dlg.showModal !== 'function') return false;

    const cleanLabel = String(label || 'Giám khảo Totoro đang chấm 4 tiêu chí chuẩn Cambridge & soi lỗi chi tiết...').trim();
    _modalSeq += 1;
    _modalLastLabel = cleanLabel;
    _modalCheckInline = Boolean(opts.fromInline);
    if (opts.force) _modalMinimized = false;

    const crits = inferModalCrits(cleanLabel, opts.mode);
    const steps = inferModalSteps(cleanLabel, opts.mode);
    const isSpeakingModal = /speaking|fc\s*\/\s*lr/i.test(`${opts.mode || ''} ${cleanLabel}`);
    const heroImg = isSpeakingModal ? 'assets/images/home_scene_speaking.webp' : 'assets/images/home_scene_writing.webp';
    const mascotImg = isSpeakingModal ? 'assets/images/totoro_speaking_mascot.webp' : 'assets/images/totoro_professor.webp';
    const isAlreadyOpen = dlg.open && !dlg.hasAttribute('data-closing');

    if (!isAlreadyOpen) {
      _modalStartMs = Date.now();
      dlg.removeAttribute('data-closing');
      dlg.innerHTML = `
        <div class="ig-tgd-hero">
          <img class="ig-tgd-hero-img" src="${heroImg}" alt="Giám khảo Totoro đang chấm bài IELTS" loading="eager" decoding="async" />
          <div class="ig-tgd-hero-scrim" aria-hidden="true"></div>
          <div class="ig-tgd-top">
            <span class="ig-tgd-eyebrow"><span class="ig-tgd-dot" aria-hidden="true"></span><span>Examiner Studio · May 2023</span></span>
            <span class="ig-tgd-time" data-ig-tgd-time>00s</span>
          </div>
        </div>
        <div class="ig-tgd-rail" aria-hidden="true"><div class="ig-tgd-bar" data-ig-tgd-bar></div></div>
        <div class="ig-tgd-head">
          <div class="ig-tgd-avatar" aria-hidden="true">
            <img class="ig-tgd-avatar-img" src="${mascotImg}" alt="" loading="eager" decoding="async" />
          </div>
          <div class="ig-tgd-hd">
            <h1 id="ig-tgd-title" class="ig-tgd-title">Giám khảo Totoro đang xem xét bài của bạn</h1>
            <p class="ig-tgd-sub" data-ig-tgd-sub>${esc(cleanLabel)}</p>
          </div>
        </div>
        <div class="ig-tgd-body">
          <div class="ig-tgd-crits" aria-hidden="true">
            ${crits.map((c, i) => `
              <div class="ig-tgd-crit${i === 0 ? ' is-active' : ''}" data-ig-tgd-crit="${i}">
                <span class="ig-tgd-crit-code">${esc(c.code)}</span>
                <span class="ig-tgd-crit-lbl">${esc(c.lbl)}</span>
                <span class="ig-tgd-scan"></span>
              </div>
            `).join('')}
          </div>
          <ol class="ig-tgd-steps">
            ${steps.map((txt, i) => `
              <li class="ig-tgd-step${i === 0 ? ' is-active' : ''}" data-ig-tgd-step="${i}">
                <span class="ig-tgd-ico" aria-hidden="true">${i === 0 ? '<span class="ig-spin" style="width:10px;height:10px;border-width:2px;"></span>' : (i + 1)}</span>
                <span>${esc(txt)}</span>
              </li>
            `).join('')}
          </ol>
        </div>
        <div class="ig-tgd-foot">
          <span class="ig-tgd-note">~12–20 giây · Tự mở bài chấm khi xong</span>
          <button type="button" class="ig-tgd-min" autofocus onclick="window.IeltsCoachUI.minimizeGradingModal()"><span>Thu gọn</span>${CHEV_DOWN_SVG}</button>
        </div>
      `;
      try { dlg.showModal(); } catch (_) { return false; }
    } else {
      const sub = dlg.querySelector('[data-ig-tgd-sub]');
      if (sub) sub.textContent = cleanLabel;
    }

    if (_modalTimer) clearInterval(_modalTimer);
    updateGradingModalProgress(dlg);
    _modalTimer = setInterval(() => updateGradingModalProgress(dlg), 900);
    return true;
  }

  function minimizeGradingModal() {
    _modalMinimized = true;
    const dlg = typeof document !== 'undefined' ? document.getElementById(MODAL_ID) : null;
    if (dlg && dlg.open) closeTopLayerDialog(dlg);
  }

  function hideGradingModal() {
    _modalSeq += 1;
    _modalMinimized = false;
    _modalCheckInline = false;
    if (_modalTimer) { clearInterval(_modalTimer); _modalTimer = null; }
    const dlg = typeof document !== 'undefined' ? document.getElementById(MODAL_ID) : null;
    if (dlg && dlg.open) closeTopLayerDialog(dlg);
  }

  function renderLoadingHtml(label) {
    injectStyles();
    const clean = String(label || 'Giám khảo Totoro đang xem xét bài của bạn theo 4 tiêu chí Cambridge...').trim();
    _modalLastLabel = clean;
    const seqAtCall = _modalSeq;
    if (typeof document !== 'undefined' && document.body && typeof setTimeout === 'function') {
      setTimeout(() => {
        if (_modalSeq !== seqAtCall) return;
        const dlg = document.getElementById(MODAL_ID);
        if (dlg && dlg.open && !dlg.hasAttribute('data-closing')) return;
        showGradingModal(clean, { fromInline: true });
      }, 0);
    }
    return `
      <div class="ig-loading" role="status" aria-live="polite">
        <div class="ig-loading-l">
          <span class="ig-loading-mark"><img src="assets/images/totoro_professor.webp" alt="" loading="eager" decoding="async" /></span>
          <span class="ig-spin" aria-hidden="true"></span>
          <span>${esc(clean)}</span>
        </div>
        <button type="button" class="ig-loading-open" onclick="window.IeltsCoachUI.showGradingModal('', { force: true, fromInline: true })">Xem tiến trình</button>
      </div>
    `;
  }

  function render(report, opts = {}) {
    injectStyles();
    hideGradingModal();
    if (!report) return '';
    const rid = `ig_r_${++_SEQ}`;
    const items = buildItems(report);
    const hasS1 = items.some((x) => !x.isGood && x.stage === 1);
    const hasS2 = items.some((x) => !x.isGood && x.stage === 2);
    const tel = report?.telemetry || {};
    const hasPaper = Boolean(String(tel.originalText || tel.rawText || '').trim()) || (Array.isArray(tel.wordStamps) && tel.wordStamps.length >= 3);
    const pct = getSavedPct();

    const st = {
      rid,
      report,
      opts,
      items,
      stage: hasPaper ? (hasS1 ? 1 : (hasS2 ? 2 : 3)) : 1,
      catFilter: 'ALL',
      pillarFilter: 'ALL',
      cmpLeft: 'old',
      cmpDiff: true,
      compareMode: 'side',
      pct,
      promptCollapsed: false,
      openId: null,
      activeTerm: null,
      justOpenedPop: false,
      fixes: Object.create(null),
      repaired: Object.create(null),
      hintLvl: Object.create(null),
      lockNotice: '',
      popErr: '',
      popTop: 120,
      popLeft: 20,
      regrading: false,
      v2Report: null,
    };
    _STORE[rid] = st;

    return `<div id="${rid}" class="ig-report" style="--ig-pct:${pct};--ig-z:${pctToScale(pct)};">${buildInnerHtml(st)}</div>`;
  }

  const CoachUI = {
    render,
    renderLoadingHtml,
    showGradingModal: (label, opts) => showGradingModal(label || _modalLastLabel, opts),
    minimizeGradingModal,
    hideGradingModal,
    _ui,
    TERMS,
  };

  global.IeltsCoachUI = CoachUI;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CoachUI;
  }
})(typeof window !== 'undefined' ? window : globalThis);
