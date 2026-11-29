/* =========================================================================
   LIVE READING PRESENTATION DRAWING & LASER POINTER ENGINE
   Mirrors mindmap.html's Drawing Toolbar (.draw-toolbar) + Laser Pointer
   Engineered for Dual-Pane Scrollable IELTS Reading Live Room:
   - Strokes lock to Passage (.ins-passage-inner) & Questions (.ins-questions-inner)
     using normalized 0..1 coordinates -> scrolls WITH text & aligns across screen sizes!
   - Tools: Cursor | Laser | Pen | Highlighter | Arrow | Rect | Ellipse | Eraser
   - Real-time Firebase RTDB + BroadcastChannel sync via window.LiveReadingRoom
   ========================================================================= */
(function () {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const DRAW_COLORS = ['#dc2626', '#2563eb', '#15803d', '#d97706', '#18181b'];

  const state = {
    active: false,         // true only inside Live Reading Room
    passageId: '',
    drawMode: false,
    drawTool: 'pen',       // cursor | laser | pen | highlighter | arrow | rect | ellipse | eraser
    drawColor: '#dc2626',
    drawWidth: 4,
    drawHidden: false,
    strokesByPassage: {},  // { [passageId]: Stroke[] }
    lastRemoteLaserTs: 0,
    resizeObserver: null,
    keyBound: false,
  };

  let _activeStroke = null;
  let _activePane = null;
  let _isErasing = false;
  let _laserPts = [];
  let _laserEl = null;
  let _lastLaserPushAt = 0;

  function uid() {
    return 'd_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  }

  function r4(n) {
    return Math.round(Number(n || 0) * 10000) / 10000;
  }

  function canEdit() {
    if (!window.LiveReadingRoom?.isActive?.()) return false;
    return !!window.LiveReadingRoom.canLocalUserEdit();
  }

  function getInnerEl(pane) {
    if (pane === 'questions') {
      return document.querySelector('#rp-questions-pane .ins-questions-inner');
    }
    return document.querySelector('#rp-passage-pane .ins-passage-inner');
  }

  function getScrollPaneEl(pane) {
    return document.getElementById(pane === 'questions' ? 'rp-questions-pane' : 'rp-passage-pane');
  }

  function getPaneSize(pane) {
    const el = getInnerEl(pane);
    if (!el) return { w: 1, h: 1, el: null };
    const w = Math.max(1, el.offsetWidth || el.clientWidth || 1);
    const h = Math.max(1, el.offsetHeight || el.scrollHeight || 1);
    return { w, h, el };
  }

  function detectPaneFromClient(clientX, clientY) {
    const qPane = document.getElementById('rp-questions-pane');
    if (qPane) {
      const qr = qPane.getBoundingClientRect();
      if (qr.width > 0 && clientX >= qr.left && clientX <= qr.right && clientY >= qr.top && clientY <= qr.bottom) {
        return 'questions';
      }
    }
    const pPane = document.getElementById('rp-passage-pane');
    if (pPane) {
      const pr = pPane.getBoundingClientRect();
      if (pr.width > 0 && clientX >= pr.left && clientX <= pr.right && clientY >= pr.top && clientY <= pr.bottom) {
        return 'passage';
      }
    }
    return 'passage';
  }

  function toNormPt(pane, clientX, clientY) {
    const { w, h, el } = getPaneSize(pane);
    if (!el) return { nx: 0, ny: 0, x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    return {
      nx: r4(Math.max(0, Math.min(1, x / w))),
      ny: r4(Math.max(0, Math.min(1, y / h))),
      x,
      y,
    };
  }

  function getCurrentStrokes() {
    const pid = state.passageId;
    if (!pid) return [];
    if (!Array.isArray(state.strokesByPassage[pid])) state.strokesByPassage[pid] = [];
    return state.strokesByPassage[pid];
  }

  function pointsToSmoothPath(pxPts) {
    if (!pxPts || !pxPts.length) return '';
    if (pxPts.length === 1) {
      return `M ${pxPts[0].x.toFixed(1)} ${pxPts[0].y.toFixed(1)} L ${(pxPts[0].x + 0.2).toFixed(1)} ${(pxPts[0].y + 0.2).toFixed(1)}`;
    }
    let d = `M ${pxPts[0].x.toFixed(1)} ${pxPts[0].y.toFixed(1)}`;
    for (let i = 1; i < pxPts.length - 1; i++) {
      const mx = (pxPts[i].x + pxPts[i + 1].x) / 2;
      const my = (pxPts[i].y + pxPts[i + 1].y) / 2;
      d += ` Q ${pxPts[i].x.toFixed(1)} ${pxPts[i].y.toFixed(1)}, ${mx.toFixed(1)} ${my.toFixed(1)}`;
    }
    const last = pxPts[pxPts.length - 1];
    d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
    return d;
  }

  function ensurePaneSvg(pane) {
    const { el, w, h } = getPaneSize(pane);
    if (!el) return null;
    const svgId = `rp-draw-svg-${pane}`;
    let svg = document.getElementById(svgId);
    if (!svg || svg.parentNode !== el) {
      if (svg) svg.remove();
      svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('id', svgId);
      svg.setAttribute('class', 'rp-draw-svg');
      svg.setAttribute('shape-rendering', 'geometricPrecision');

      const defs = document.createElementNS(NS, 'defs');
      DRAW_COLORS.forEach((c) => {
        const mk = document.createElementNS(NS, 'marker');
        mk.setAttribute('id', `rp-arrow-${pane}-${c.replace('#', '')}`);
        mk.setAttribute('viewBox', '0 0 12 12');
        mk.setAttribute('refX', '9.5');
        mk.setAttribute('refY', '6');
        mk.setAttribute('markerWidth', '7');
        mk.setAttribute('markerHeight', '7');
        mk.setAttribute('orient', 'auto-start-reverse');
        const poly = document.createElementNS(NS, 'path');
        poly.setAttribute('d', 'M 1 1.5 L 10.5 6 L 1 10.5 z');
        poly.setAttribute('fill', c);
        mk.appendChild(poly);
        defs.appendChild(mk);
      });
      svg.appendChild(defs);

      ['committed', 'live', 'laser'].forEach((layer) => {
        const g = document.createElementNS(NS, 'g');
        g.setAttribute('id', `rp-draw-${layer}-${pane}`);
        svg.appendChild(g);
      });

      el.appendChild(svg);
    }
    svg.setAttribute('width', String(w));
    svg.setAttribute('height', String(h));
    svg.classList.toggle('is-hidden', state.drawHidden);
    return svg;
  }

  function createStrokeSvgEl(s, pane, w, h) {
    const color = s.color || '#dc2626';
    const width = Number(s.width || 4);

    if (s.tool === 'pen' || s.tool === 'highlighter') {
      const rawPts = Array.isArray(s.points) ? s.points : [];
      if (!rawPts.length) return null;
      const pxPts = rawPts.map((pt) => (Array.isArray(pt) ? { x: pt[0] * w, y: pt[1] * h } : { x: (pt.nx || 0) * w, y: (pt.ny || 0) * h }));
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', pointsToSmoothPath(pxPts));
      p.setAttribute('fill', 'none');
      p.setAttribute('stroke', color);
      p.setAttribute('stroke-linecap', 'round');
      p.setAttribute('stroke-linejoin', 'round');
      if (s.tool === 'highlighter') {
        p.setAttribute('stroke-width', String(width * 4.2));
        p.setAttribute('stroke-opacity', '0.32');
      } else {
        p.setAttribute('stroke-width', String(width));
      }
      return p;
    }

    const x1 = Number(s.x1 || 0) * w;
    const y1 = Number(s.y1 || 0) * h;
    const x2 = Number(s.x2 || 0) * w;
    const y2 = Number(s.y2 || 0) * h;

    if (s.tool === 'arrow') {
      const l = document.createElementNS(NS, 'line');
      l.setAttribute('x1', x1.toFixed(1));
      l.setAttribute('y1', y1.toFixed(1));
      l.setAttribute('x2', x2.toFixed(1));
      l.setAttribute('y2', y2.toFixed(1));
      l.setAttribute('stroke', color);
      l.setAttribute('stroke-width', String(width));
      l.setAttribute('stroke-linecap', 'round');
      l.setAttribute('marker-end', `url(#rp-arrow-${pane}-${color.replace('#', '')})`);
      return l;
    }

    if (s.tool === 'rect') {
      const r = document.createElementNS(NS, 'rect');
      r.setAttribute('x', Math.min(x1, x2).toFixed(1));
      r.setAttribute('y', Math.min(y1, y2).toFixed(1));
      r.setAttribute('width', Math.abs(x2 - x1).toFixed(1));
      r.setAttribute('height', Math.abs(y2 - y1).toFixed(1));
      r.setAttribute('rx', '8');
      r.setAttribute('fill', color);
      r.setAttribute('fill-opacity', '0.07');
      r.setAttribute('stroke', color);
      r.setAttribute('stroke-width', String(width));
      return r;
    }

    if (s.tool === 'ellipse') {
      const el = document.createElementNS(NS, 'ellipse');
      el.setAttribute('cx', ((x1 + x2) / 2).toFixed(1));
      el.setAttribute('cy', ((y1 + y2) / 2).toFixed(1));
      el.setAttribute('rx', (Math.abs(x2 - x1) / 2).toFixed(1));
      el.setAttribute('ry', (Math.abs(y2 - y1) / 2).toFixed(1));
      el.setAttribute('fill', color);
      el.setAttribute('fill-opacity', '0.07');
      el.setAttribute('stroke', color);
      el.setAttribute('stroke-width', String(width));
      return el;
    }
    return null;
  }

  function renderDrawings() {
    if (!state.active) return;
    const list = getCurrentStrokes();
    ['passage', 'questions'].forEach((pane) => {
      const svg = ensurePaneSvg(pane);
      if (!svg) return;
      const { w, h } = getPaneSize(pane);
      const g = svg.querySelector(`#rp-draw-committed-${pane}`);
      if (!g) return;
      g.innerHTML = '';
      list.forEach((s) => {
        if ((s.pane || 'passage') !== pane) return;
        const el = createStrokeSvgEl(s, pane, w, h);
        if (el) g.appendChild(el);
      });
    });
    updateToolbarCountBadge();
  }

  function hitTestStrokePx(s, px, py, w, h, tol = 14) {
    const distSeg = (x, y, x1, y1, x2, y2) => {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len2 = dx * dx + dy * dy;
      if (len2 < 0.001) return Math.hypot(x - x1, y - y1);
      const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len2));
      return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
    };
    const strokePad = tol + Number(s.width || 4);
    if (Array.isArray(s.points) && s.points.length) {
      let prevX = null;
      let prevY = null;
      for (let i = 0; i < s.points.length; i++) {
        const pt = s.points[i];
        const x = (Array.isArray(pt) ? pt[0] : pt.nx) * w;
        const y = (Array.isArray(pt) ? pt[1] : pt.ny) * h;
        if (Math.hypot(px - x, py - y) <= strokePad) return true;
        if (prevX !== null && distSeg(px, py, prevX, prevY, x, y) <= strokePad) return true;
        prevX = x;
        prevY = y;
      }
      return false;
    }
    const x1 = Number(s.x1 || 0) * w;
    const y1 = Number(s.y1 || 0) * h;
    const x2 = Number(s.x2 || 0) * w;
    const y2 = Number(s.y2 || 0) * h;
    if (s.tool === 'arrow') {
      return distSeg(px, py, x1, y1, x2, y2) <= strokePad;
    }
    if (s.tool === 'rect' || s.tool === 'ellipse') {
      const minX = Math.min(x1, x2) - tol;
      const maxX = Math.max(x1, x2) + tol;
      const minY = Math.min(y1, y2) - tol;
      const maxY = Math.max(y1, y2) + tol;
      return px >= minX && px <= maxX && py >= minY && py <= maxY;
    }
    return false;
  }

  function pushCurrentDrawings() {
    if (!state.passageId) return;
    if (window.LiveReadingRoom?.isActive?.() && canEdit()) {
      window.LiveReadingRoom.pushDrawings(state.passageId, getCurrentStrokes());
    }
  }

  function spawnLaserSvgGroup(pane) {
    const svg = ensurePaneSvg(pane);
    if (!svg) return null;
    const g = document.createElementNS(NS, 'g');
    g.style.transition = 'opacity 900ms ease-out';

    const halo = document.createElementNS(NS, 'path');
    halo.setAttribute('fill', 'none');
    halo.setAttribute('stroke', '#ef4444');
    halo.setAttribute('stroke-opacity', '0.36');
    halo.setAttribute('stroke-width', '13');
    halo.setAttribute('stroke-linecap', 'round');
    halo.setAttribute('stroke-linejoin', 'round');

    const core = document.createElementNS(NS, 'path');
    core.setAttribute('fill', 'none');
    core.setAttribute('stroke', '#ff1f1f');
    core.setAttribute('stroke-width', '4.2');
    core.setAttribute('stroke-linecap', 'round');
    core.setAttribute('stroke-linejoin', 'round');

    g.appendChild(halo);
    g.appendChild(core);
    svg.querySelector(`#rp-draw-laser-${pane}`)?.appendChild(g);
    return g;
  }

  function renderRemoteLaserTrail(laserData) {
    if (!state.active || !laserData) return;
    if (laserData.passageId && laserData.passageId !== state.passageId) return;
    const pane = laserData.pane === 'questions' ? 'questions' : 'passage';
    const rawPts = Array.isArray(laserData.points) ? laserData.points : [];
    if (!rawPts.length) return;

    const { w, h } = getPaneSize(pane);
    const pxPts = rawPts.map((pt) => (Array.isArray(pt) ? { x: pt[0] * w, y: pt[1] * h } : { x: (pt.nx || 0) * w, y: (pt.ny || 0) * h }));
    const g = spawnLaserSvgGroup(pane);
    if (!g) return;

    const d = pointsToSmoothPath(pxPts);
    g.querySelectorAll('path').forEach((p) => p.setAttribute('d', d));

    // Glowing red pointer tip at the end of teacher's laser trail
    const last = pxPts[pxPts.length - 1];
    if (last) {
      const tip = document.createElementNS(NS, 'circle');
      tip.setAttribute('cx', last.x.toFixed(1));
      tip.setAttribute('cy', last.y.toFixed(1));
      tip.setAttribute('r', '6');
      tip.setAttribute('fill', '#ff1f1f');
      tip.setAttribute('stroke', '#ffffff');
      tip.setAttribute('stroke-width', '2');
      g.appendChild(tip);
    }

    setTimeout(() => { g.style.opacity = '0'; }, 300);
    setTimeout(() => { g.remove(); }, 1250);
  }

  function buildToolbarHtml() {
    const editable = canEdit();
    if (!editable) return '';
    return `
      <div class="rp-draw-toolbar ${state.drawMode ? 'open' : ''}" id="rp-draw-toolbar" role="toolbar" aria-label="Công cụ vẽ thuyết trình Live">
        <button type="button" class="rp-dt-btn" data-rtool="cursor" title="Con trỏ chọn / bôi đen bình thường (giữ nguyên nét vẽ)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 3 7.07 16.97 2.51-7.39 7.39-2.51L3 3z"/></svg>
        </button>
        <button type="button" class="rp-dt-btn" data-rtool="laser" title="Tia Laser thuyết trình (đồng bộ sang học sinh &amp; tự tan sau 1 giây)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v4"/><path d="M12 18v4"/><path d="m4.93 4.93 2.83 2.83"/><path d="m16.24 16.24 2.83 2.83"/><path d="M2 12h4"/><path d="M18 12h4"/><path d="m4.93 19.07 2.83-2.83"/><path d="m16.24 7.76 2.83-2.83"/></svg>
          <span>Laser</span>
        </button>
        <button type="button" class="rp-dt-btn" data-rtool="pen" title="Bút mực vẽ tự do mượt">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
          <span>Bút</span>
        </button>
        <button type="button" class="rp-dt-btn" data-rtool="highlighter" title="Bút dạ quang tô nổi bật">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/></svg>
        </button>
        <button type="button" class="rp-dt-btn" data-rtool="arrow" title="Vẽ mũi tên chỉ dẫn chứng (A → B)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="19" x2="19" y2="5"/><polyline points="9 5 19 5 19 15"/></svg>
        </button>
        <button type="button" class="rp-dt-btn" data-rtool="rect" title="Vẽ khung chữ nhật nhấn mạnh">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/></svg>
        </button>
        <button type="button" class="rp-dt-btn" data-rtool="ellipse" title="Vẽ vòng tròn / elip khoanh từ khóa">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="12" rx="9" ry="7"/></svg>
        </button>
        <button type="button" class="rp-dt-btn" data-rtool="eraser" title="Tẩy xóa từng nét vẽ">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/></svg>
        </button>
        <span class="rp-dt-sep" aria-hidden="true"></span>
        ${DRAW_COLORS.map((c, idx) => {
          const names = ['Đỏ thuyết trình', 'Xanh dương', 'Xanh lá', 'Cam vàng', 'Đen mực'];
          return `<button type="button" class="rp-dt-color" data-rdcolor="${c}" style="--dc:${c}" title="${names[idx] || c}" aria-label="${names[idx] || c}"></button>`;
        }).join('')}
        <span class="rp-dt-sep" aria-hidden="true"></span>
        <button type="button" class="rp-dt-size" data-rdsize="2.5" title="Nét mảnh" aria-label="Nét mảnh"><span style="width:4px;height:4px;"></span></button>
        <button type="button" class="rp-dt-size" data-rdsize="4" title="Nét vừa" aria-label="Nét vừa"><span style="width:7px;height:7px;"></span></button>
        <button type="button" class="rp-dt-size" data-rdsize="7" title="Nét đậm" aria-label="Nét đậm"><span style="width:10px;height:10px;"></span></button>
        <span class="rp-dt-sep" aria-hidden="true"></span>
        <button type="button" class="rp-dt-btn" id="rp-draw-undo" title="Hoàn tác nét vừa vẽ (Ctrl+Z)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg>
        </button>
        <button type="button" class="rp-dt-btn" id="rp-draw-eye" title="Ẩn / Hiện các nét vẽ">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
        </button>
        <button type="button" class="rp-dt-btn is-danger" id="rp-draw-clear" title="Xóa sạch tất cả nét vẽ của bài đọc này">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
        </button>
        <button type="button" class="rp-dt-btn" id="rp-draw-close" title="Đóng bảng vẽ (Esc)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
    `;
  }

  function updateToolbarCountBadge() {
    const btn = document.getElementById('rp-live-draw-btn');
    if (!btn) return;
    const cnt = getCurrentStrokes().length;
    btn.classList.toggle('is-draw-on', state.drawMode);
    const span = btn.querySelector('.rp-draw-btn-lbl');
    if (span) {
      span.textContent = state.drawMode ? 'Đang vẽ' : (cnt > 0 ? `Vẽ (${cnt})` : 'Vẽ');
    }
  }

  function syncUI() {
    const tb = document.getElementById('rp-draw-toolbar');
    const cap = document.getElementById('rp-draw-capture');
    const ldot = document.getElementById('rp-laser-dot');
    const editable = canEdit();
    if (!editable && state.drawMode) state.drawMode = false;

    if (tb) {
      tb.classList.toggle('open', state.drawMode && editable);
      tb.querySelectorAll('[data-rtool]').forEach((b) => {
        b.classList.toggle('active', b.dataset.rtool === state.drawTool && state.drawTool !== 'laser');
        b.classList.toggle('active-laser', b.dataset.rtool === state.drawTool && state.drawTool === 'laser');
      });
      tb.querySelectorAll('[data-rdcolor]').forEach((b) => {
        b.classList.toggle('active', b.dataset.rdcolor === state.drawColor);
      });
      tb.querySelectorAll('[data-rdsize]').forEach((b) => {
        b.classList.toggle('active', Number(b.dataset.rdsize) === Number(state.drawWidth));
      });
      document.getElementById('rp-draw-eye')?.classList.toggle('active', state.drawHidden);
    }

    const capActive = state.active && editable && state.drawMode && state.drawTool !== 'cursor';
    if (cap) {
      cap.classList.toggle('active', capActive);
      cap.classList.toggle('tool-eraser', capActive && state.drawTool === 'eraser');
      cap.classList.toggle('tool-laser', capActive && state.drawTool === 'laser');
    }
    if (ldot && (!capActive || state.drawTool !== 'laser')) {
      ldot.style.display = 'none';
    }

    ['passage', 'questions'].forEach((pane) => {
      document.getElementById(`rp-draw-svg-${pane}`)?.classList.toggle('is-hidden', state.drawHidden);
    });

    const eyeChip = document.getElementById('rp-live-drawhide-btn');
    if (eyeChip) {
      eyeChip.classList.toggle('is-on', state.drawHidden);
      eyeChip.textContent = state.drawHidden ? '👁 Đang ẩn nét vẽ' : '👁 Nét vẽ Thầy';
    }

    updateToolbarCountBadge();
  }

  function bindToolbarEvents(tb) {
    if (!tb || tb.dataset.bound === '1') return;
    tb.dataset.bound = '1';

    tb.addEventListener('pointerdown', (e) => e.stopPropagation());
    tb.addEventListener('mousedown', (e) => e.stopPropagation());

    tb.querySelectorAll('[data-rtool]').forEach((b) => {
      b.addEventListener('click', () => {
        state.drawTool = b.dataset.rtool;
        syncUI();
      });
    });
    tb.querySelectorAll('[data-rdcolor]').forEach((b) => {
      b.addEventListener('click', () => {
        state.drawColor = b.dataset.rdcolor;
        if (state.drawTool === 'cursor' || state.drawTool === 'eraser' || state.drawTool === 'laser') {
          state.drawTool = 'pen';
        }
        syncUI();
      });
    });
    tb.querySelectorAll('[data-rdsize]').forEach((b) => {
      b.addEventListener('click', () => {
        state.drawWidth = Number(b.dataset.rdsize) || 4;
        syncUI();
      });
    });

    tb.querySelector('#rp-draw-undo')?.addEventListener('click', () => undoLast());
    tb.querySelector('#rp-draw-eye')?.addEventListener('click', () => toggleHidden());
    tb.querySelector('#rp-draw-clear')?.addEventListener('click', () => clearCurrentPassage());
    tb.querySelector('#rp-draw-close')?.addEventListener('click', () => setDrawMode(false));
  }

  function bindCaptureEvents(cap) {
    if (!cap || cap.dataset.bound === '1') return;
    cap.dataset.bound = '1';

    cap.addEventListener('pointermove', (e) => {
      const ldot = document.getElementById('rp-laser-dot');
      if (state.drawMode && state.drawTool === 'laser' && ldot) {
        ldot.style.display = 'block';
        ldot.style.left = `${e.clientX}px`;
        ldot.style.top = `${e.clientY}px`;
      }

      if (_isErasing) {
        const pane = detectPaneFromClient(e.clientX, e.clientY);
        const pt = toNormPt(pane, e.clientX, e.clientY);
        const { w, h } = getPaneSize(pane);
        const list = getCurrentStrokes();
        const kept = list.filter((s) => (s.pane || 'passage') !== pane || !hitTestStrokePx(s, pt.x, pt.y, w, h, 15));
        if (kept.length !== list.length) {
          state.strokesByPassage[state.passageId] = kept;
          renderDrawings();
          pushCurrentDrawings();
        }
        return;
      }

      if (!_activeStroke || !_activePane) return;
      const pt = toNormPt(_activePane, e.clientX, e.clientY);
      const { w, h } = getPaneSize(_activePane);

      if (state.drawTool === 'laser' && _laserEl) {
        const prev = _laserPts[_laserPts.length - 1];
        if (!prev || Math.hypot((pt.nx - prev[0]) * w, (pt.ny - prev[1]) * h) > 3) {
          _laserPts.push([pt.nx, pt.ny]);
          const pxPts = _laserPts.map((p) => ({ x: p[0] * w, y: p[1] * h }));
          const d = pointsToSmoothPath(pxPts);
          _laserEl.querySelectorAll('path').forEach((el) => el.setAttribute('d', d));

          // Stream throttled live laser pulse while teacher is dragging so students follow in real time
          const now = Date.now();
          if (now - _lastLaserPushAt >= 260 && _laserPts.length >= 2) {
            _lastLaserPushAt = now;
            window.LiveReadingRoom?.pushLaser?.({
              passageId: state.passageId,
              pane: _activePane,
              points: _laserPts.slice(-18),
            });
          }
        }
        return;
      }

      if (_activeStroke.points) {
        const prev = _activeStroke.points[_activeStroke.points.length - 1];
        if (!prev || Math.hypot((pt.nx - prev[0]) * w, (pt.ny - prev[1]) * h) > 2.4) {
          _activeStroke.points.push([pt.nx, pt.ny]);
        }
      } else {
        _activeStroke.x2 = pt.nx;
        _activeStroke.y2 = pt.ny;
      }

      const svg = ensurePaneSvg(_activePane);
      const liveG = svg?.querySelector(`#rp-draw-live-${_activePane}`);
      if (liveG) {
        liveG.innerHTML = '';
        const el = createStrokeSvgEl(_activeStroke, _activePane, w, h);
        if (el) liveG.appendChild(el);
      }
    });

    cap.addEventListener('pointerleave', () => {
      const ldot = document.getElementById('rp-laser-dot');
      if (ldot) ldot.style.display = 'none';
    });

    cap.addEventListener('pointerdown', (e) => {
      if (!state.drawMode || state.drawTool === 'cursor' || !canEdit()) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      e.stopPropagation();
      try { cap.setPointerCapture(e.pointerId); } catch (_) {}

      const pane = detectPaneFromClient(e.clientX, e.clientY);
      _activePane = pane;
      const pt = toNormPt(pane, e.clientX, e.clientY);
      const { w, h } = getPaneSize(pane);

      if (state.drawTool === 'eraser') {
        _isErasing = true;
        const list = getCurrentStrokes();
        const kept = list.filter((s) => (s.pane || 'passage') !== pane || !hitTestStrokePx(s, pt.x, pt.y, w, h, 15));
        if (kept.length !== list.length) {
          state.strokesByPassage[state.passageId] = kept;
          renderDrawings();
          pushCurrentDrawings();
        }
        return;
      }

      if (state.drawTool === 'laser') {
        _laserEl = spawnLaserSvgGroup(pane);
        _laserPts = [[pt.nx, pt.ny]];
        _lastLaserPushAt = Date.now();
        _activeStroke = { tool: 'laser' };
        return;
      }

      if (state.drawHidden) {
        state.drawHidden = false;
        syncUI();
      }

      if (state.drawTool === 'pen' || state.drawTool === 'highlighter') {
        _activeStroke = {
          id: uid(),
          pane,
          tool: state.drawTool,
          color: state.drawColor,
          width: state.drawWidth,
          points: [[pt.nx, pt.ny]],
        };
      } else {
        _activeStroke = {
          id: uid(),
          pane,
          tool: state.drawTool,
          color: state.drawColor,
          width: state.drawWidth,
          x1: pt.nx,
          y1: pt.ny,
          x2: pt.nx,
          y2: pt.ny,
        };
      }
    });

    const endDraw = () => {
      if (_isErasing) {
        _isErasing = false;
        _activePane = null;
        return;
      }
      if (!_activeStroke || !_activePane) return;

      const pane = _activePane;
      const { w, h } = getPaneSize(pane);

      if (state.drawTool === 'laser' && _laserEl) {
        if (_laserPts.length >= 1) {
          window.LiveReadingRoom?.pushLaser?.({
            passageId: state.passageId,
            pane,
            points: _laserPts.slice(),
          });
        }
        const fading = _laserEl;
        setTimeout(() => { fading.style.opacity = '0'; }, 240);
        setTimeout(() => { fading.remove(); }, 1180);
        _laserEl = null;
        _laserPts = [];
        _activeStroke = null;
        _activePane = null;
        return;
      }

      const liveG = document.getElementById(`rp-draw-live-${pane}`);
      if (liveG) liveG.innerHTML = '';

      const valid = _activeStroke.points
        ? _activeStroke.points.length >= 2
        : Math.hypot((_activeStroke.x2 - _activeStroke.x1) * w, (_activeStroke.y2 - _activeStroke.y1) * h) > 4;

      if (valid) {
        // Keep stroke payload lean (cap points per freehand stroke to <= 180)
        if (_activeStroke.points && _activeStroke.points.length > 180) {
          const step = Math.ceil(_activeStroke.points.length / 180);
          const sampled = _activeStroke.points.filter((_, idx) => idx % step === 0);
          sampled.push(_activeStroke.points[_activeStroke.points.length - 1]);
          _activeStroke.points = sampled;
        }
        getCurrentStrokes().push(_activeStroke);
        renderDrawings();
        pushCurrentDrawings();
      }
      _activeStroke = null;
      _activePane = null;
    };

    cap.addEventListener('pointerup', endDraw);
    cap.addEventListener('pointercancel', endDraw);

    // Smooth wheel scrolling of underlying Passage or Questions pane EVEN WHILE drawing!
    cap.addEventListener('wheel', (e) => {
      const pane = detectPaneFromClient(e.clientX, e.clientY);
      const scroller = getScrollPaneEl(pane);
      if (scroller) {
        scroller.scrollTop += e.deltaY;
        e.preventDefault();
      }
    }, { passive: false });
  }

  function bindGlobalKeysOnce() {
    if (state.keyBound) return;
    state.keyBound = true;
    document.addEventListener('keydown', (e) => {
      if (!state.active) return;
      const ae = document.activeElement;
      const inInput = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable);
      if (inInput) return;

      const k = (e.key || '').toLowerCase();
      if (k === 'd' && !e.ctrlKey && !e.metaKey && !e.altKey && canEdit()) {
        e.preventDefault();
        toggleDrawMode();
        return;
      }
      if (e.key === 'Escape' && state.drawMode) {
        e.preventDefault();
        setDrawMode(false);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && k === 'z' && state.drawMode && canEdit()) {
        e.preventDefault();
        undoLast();
      }
    });
  }

  function attachResizeObserver() {
    if (state.resizeObserver) {
      try { state.resizeObserver.disconnect(); } catch (_) {}
      state.resizeObserver = null;
    }
    if (typeof ResizeObserver !== 'function') return;
    let rafId = 0;
    const ro = new ResizeObserver(() => {
      if (!state.active) return;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => renderDrawings());
    });
    ['passage', 'questions'].forEach((pane) => {
      const el = getInnerEl(pane);
      if (el) ro.observe(el);
    });
    state.resizeObserver = ro;
  }

  function setDrawMode(on) {
    if (on && !canEdit()) return;
    state.drawMode = Boolean(on);
    if (state.drawMode && state.drawTool === 'cursor') {
      state.drawTool = 'pen';
    }
    if (state.drawMode) {
      window.ReadingPracticeApp?.hideHighlightToolbar?.();
    }
    syncUI();
  }

  function toggleDrawMode() {
    setDrawMode(!state.drawMode);
  }

  function toggleHidden() {
    state.drawHidden = !state.drawHidden;
    syncUI();
  }

  function undoLast() {
    if (!canEdit()) return;
    const list = getCurrentStrokes();
    if (!list.length) return;
    list.pop();
    renderDrawings();
    pushCurrentDrawings();
  }

  function clearCurrentPassage() {
    if (!canEdit() || !state.passageId) return;
    const list = getCurrentStrokes();
    if (!list.length) return;
    state.strokesByPassage[state.passageId] = [];
    renderDrawings();
    pushCurrentDrawings();
  }

  function mount(passageId, isLiveActive) {
    state.active = Boolean(isLiveActive);
    state.passageId = String(passageId || '');

    const split = document.getElementById('rp-split-body');
    if (!state.active || !split) {
      state.drawMode = false;
      document.getElementById('rp-laser-dot')?.remove();
      return;
    }

    bindGlobalKeysOnce();

    // Hydrate from active LiveReadingRoom state if already loaded
    const roomDrawings = window.LiveReadingRoom?.getActive?.()?.state?.drawings;
    if (roomDrawings && typeof roomDrawings === 'object') {
      Object.keys(roomDrawings).forEach((pid) => {
        if (Array.isArray(roomDrawings[pid])) {
          state.strokesByPassage[pid] = roomDrawings[pid].slice();
        }
      });
    }

    // Inject capture layer inside #rp-split-body
    let cap = document.getElementById('rp-draw-capture');
    if (!cap || cap.parentNode !== split) {
      if (cap) cap.remove();
      cap = document.createElement('div');
      cap.id = 'rp-draw-capture';
      cap.className = 'rp-draw-capture';
      split.appendChild(cap);
    }
    bindCaptureEvents(cap);

    // Inject floating Drawing Toolbar inside #rp-split-body
    let tb = document.getElementById('rp-draw-toolbar');
    if (tb) tb.remove();
    const tbHtml = buildToolbarHtml();
    if (tbHtml) {
      split.insertAdjacentHTML('beforeend', tbHtml);
      tb = document.getElementById('rp-draw-toolbar');
      bindToolbarEvents(tb);
    }

    // Inject glowing red laser dot once on body
    if (!document.getElementById('rp-laser-dot')) {
      const dot = document.createElement('div');
      dot.id = 'rp-laser-dot';
      dot.className = 'rp-laser-dot';
      document.body.appendChild(dot);
    }

    renderDrawings();
    syncUI();
    attachResizeObserver();
  }

  function applyRemoteState(roomData) {
    if (!state.active || !roomData) return;

    // 1. Sync Drawings
    if (roomData.drawings && typeof roomData.drawings === 'object') {
      const nextMap = {};
      Object.keys(roomData.drawings).forEach((pid) => {
        const v = roomData.drawings[pid];
        nextMap[pid] = Array.isArray(v) ? v.filter(Boolean) : (v && typeof v === 'object' ? Object.values(v).filter(Boolean) : []);
      });
      state.strokesByPassage = nextMap;
      renderDrawings();
    } else if (roomData.drawings === null) {
      state.strokesByPassage = {};
      renderDrawings();
    }

    // 2. Sync Ephemeral Remote Laser Trail
    const laser = roomData.laser;
    const myCid = window.LiveReadingRoom?.getClientId?.();
    if (laser && Number(laser.ts || 0) > state.lastRemoteLaserTs && laser.byClientId !== myCid) {
      state.lastRemoteLaserTs = Number(laser.ts || 0);
      if (Date.now() - Number(laser.ts || 0) < 4000) {
        renderRemoteLaserTrail(laser);
      }
    }

    // 3. Re-sync edit permissions (e.g. Host toggled collab <-> watch)
    const tb = document.getElementById('rp-draw-toolbar');
    const editable = canEdit();
    if (editable && !tb) {
      mount(state.passageId, true);
    } else if (!editable && tb) {
      tb.remove();
      state.drawMode = false;
      syncUI();
    } else {
      syncUI();
    }
  }

  function reset() {
    state.active = false;
    state.passageId = '';
    state.drawMode = false;
    state.drawHidden = false;
    state.strokesByPassage = {};
    state.lastRemoteLaserTs = 0;
    if (state.resizeObserver) {
      try { state.resizeObserver.disconnect(); } catch (_) {}
      state.resizeObserver = null;
    }
    document.getElementById('rp-laser-dot')?.remove();
  }

  window.LiveReadingDraw = {
    mount,
    applyRemoteState,
    renderDrawings,
    setDrawMode,
    toggleDrawMode,
    toggleHidden,
    undoLast,
    clearCurrentPassage,
    reset,
    isDrawMode: () => state.drawMode,
    isHidden: () => state.drawHidden,
    getStrokeCount: (pid) => (state.strokesByPassage[pid || state.passageId] || []).length,
  };
})();
