/**
 * Totoro IELTS Master — Interactive Audio-Transcript Scrubber
 * Inspired by studio-grade Speaking review scrubbers:
 *   - Click any word (or sentence) to seek & play student's recorded audio at that exact timestamp
 *   - Live word-level karaoke highlight synchronized to HTML5 <audio> playback
 *   - Unified linguistic overlays: Spoken Chunks (green), Fillers (amber),
 *     Grammar/Lexis Errors (red wavy), Low-Confidence / Pronunciation Flags (violet dotted)
 *   - Playback speed (0.75x / 1.0x / 1.25x), Sentence Loop toggle, and 1-click Error/Unclear jump chips
 *   - Accessible native <button> tokens + <audio controls> + :focus-visible + reduced-motion safe
 */
(function (global) {
  'use strict';

  const FILLER_SINGLE = new Set(['um', 'umm', 'uh', 'uhh', 'er', 'erm', 'hmm', 'hm', 'like', 'actually', 'basically']);
  const LOW_CONF_THRESHOLD = 0.72;

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normToken(w) {
    return String(w || '')
      .toLowerCase()
      .replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, '');
  }

  function fmtTime(sec) {
    const s = Math.max(0, Number(sec) || 0);
    const mins = Math.floor(s / 60);
    const rem = Math.floor(s % 60);
    return `${mins}:${rem < 10 ? '0' : ''}${rem}`;
  }

  function fmtEngineBadge(engine, granularity, hasRealWords) {
    const eng = String(engine || '').toLowerCase();
    if (eng.includes('nova-3') || eng.includes('deepgram')) {
      return 'Cloudflare Deepgram Nova-3 · Mốc từng từ';
    }
    if (eng.includes('cloudflare:whisper')) {
      return granularity === 'word'
        ? 'Cloudflare Whisper Turbo · Mốc từng từ'
        : 'Cloudflare Whisper Turbo · Mốc theo câu';
    }
    if (eng.includes('groq:whisper')) {
      return hasRealWords ? 'Whisper V3 · Mốc từng từ' : 'Whisper V3 · Mốc theo câu';
    }
    if (hasRealWords) return 'Mốc từng từ';
    return 'Tua theo câu';
  }

  function splitSentences(text) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    const parts = clean.match(/[^.!?]+[.!?]*\s*/g) || [clean];
    return parts.map((p) => p.trim()).filter(Boolean);
  }

  function deriveWordsFromSegments(segments) {
    const out = [];
    for (const seg of Array.isArray(segments) ? segments : []) {
      const start = Number(seg?.start);
      const end = Number(seg?.end);
      const tokens = String(seg?.text || '').trim().split(/\s+/).filter(Boolean);
      if (!tokens.length || !Number.isFinite(start) || !Number.isFinite(end)) continue;
      const dur = Math.max(0.18, end - start);
      const weights = tokens.map((t) => Math.max(2, t.replace(/[^a-z0-9]/gi, '').length));
      const totalW = weights.reduce((a, b) => a + b, 0) || tokens.length;
      let cursor = start;
      for (let i = 0; i < tokens.length; i++) {
        const slice = (dur * weights[i]) / totalW;
        const ws = cursor;
        const we = i === tokens.length - 1 ? Math.max(end, ws + 0.06) : cursor + slice;
        out.push({ w: tokens[i], s: +ws.toFixed(2), e: +we.toFixed(2), est: true });
        cursor = we;
      }
    }
    return out;
  }

  function deriveProportionalWords(text, durationSec) {
    const tokens = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) return [];
    const dur = Math.max(1, Number(durationSec) || Math.max(4, tokens.length / 2.3));
    const weights = tokens.map((t) => Math.max(2, t.replace(/[^a-z0-9]/gi, '').length));
    const totalW = weights.reduce((a, b) => a + b, 0) || tokens.length;
    const out = [];
    let cursor = 0;
    for (let i = 0; i < tokens.length; i++) {
      const slice = (dur * weights[i]) / totalW;
      const ws = cursor;
      const we = i === tokens.length - 1 ? dur : cursor + slice;
      out.push({ w: tokens[i], s: +ws.toFixed(2), e: +we.toFixed(2), est: true, proportional: true });
      cursor = we;
    }
    return out;
  }

  function normalizeWordsInput(opts) {
    const rawWords = Array.isArray(opts.words) ? opts.words : [];
    const cleaned = rawWords
      .map((item) => {
        const w = String(item?.w ?? item?.punctuated_word ?? item?.word ?? '').trim();
        const s = Number(item?.s ?? item?.start);
        const e = Number(item?.e ?? item?.end);
        if (!w || !Number.isFinite(s) || !Number.isFinite(e)) return null;
        const out = { w, s: +Math.max(0, s).toFixed(2), e: +Math.max(s, e).toFixed(2) };
        const conf = item?.c ?? item?.confidence;
        if (conf != null && Number.isFinite(Number(conf))) out.c = +Number(conf).toFixed(2);
        if (item?.est) out.est = true;
        return out;
      })
      .filter(Boolean);

    if (cleaned.length) {
      const hasReal = cleaned.some((x) => !x.est);
      return { words: cleaned, hasRealWords: hasReal, proportional: false };
    }

    const segs = Array.isArray(opts.segments) ? opts.segments : [];
    if (segs.length) {
      const derived = deriveWordsFromSegments(segs);
      if (derived.length) return { words: derived, hasRealWords: false, proportional: false };
    }

    const prop = deriveProportionalWords(opts.transcript, opts.durationSec);
    return { words: prop, hasRealWords: false, proportional: true };
  }

  function buildWordAnnotations(words, opts) {
    const n = words.length;
    const flags = Array.from({ length: n }, () => ({
      chunk: false,
      filler: false,
      err: null,
      pron: null,
      lowConf: false,
      segIdx: 0,
    }));

    const norms = words.map((x) => normToken(x.w));

    // Group words into logical sentences (for Sentence Loop mode)
    let curSeg = 0;
    const segBounds = [];
    for (let i = 0; i < n; i++) {
      flags[i].segIdx = curSeg;
      if (!segBounds[curSeg]) {
        segBounds[curSeg] = { start: words[i].s, end: words[i].e, firstIdx: i, lastIdx: i };
      } else {
        segBounds[curSeg].end = Math.max(segBounds[curSeg].end, words[i].e);
        segBounds[curSeg].lastIdx = i;
      }
      const nextGap = i + 1 < n ? (words[i + 1].s - words[i].e) : 0;
      const endsPunct = /[.?!]$/.test(words[i].w);
      const segLen = i - segBounds[curSeg].firstIdx + 1;
      if (i + 1 < n && (endsPunct || nextGap >= 0.7 || segLen >= 18)) {
        curSeg++;
      }
    }

    // Helper: mark phrase sequence on normalized word array
    function markPhrase(phraseStr, onMatch) {
      const pTokens = String(phraseStr || '')
        .toLowerCase()
        .split(/\s+/)
        .map(normToken)
        .filter(Boolean);
      if (!pTokens.length || pTokens.length > n) return -1;
      for (let i = 0; i <= n - pTokens.length; i++) {
        let ok = true;
        for (let j = 0; j < pTokens.length; j++) {
          if (norms[i + j] !== pTokens[j]) {
            ok = false;
            break;
          }
        }
        if (ok) {
          for (let j = 0; j < pTokens.length; j++) onMatch(i + j);
          return i;
        }
      }
      return -1;
    }

    // 1. Spoken Chunks (Green)
    (opts.usedChunks || []).slice(0, 14).forEach((ch) => {
      markPhrase(ch, (idx) => { flags[idx].chunk = true; });
    });

    // 2. Hesitation Fillers (Amber)
    for (let i = 0; i < n; i++) {
      if (FILLER_SINGLE.has(norms[i])) flags[i].filler = true;
      if (norms[i] === 'you' && norms[i + 1] === 'know') {
        flags[i].filler = true;
        flags[i + 1].filler = true;
      }
    }

    // 3. Grader Errors (Red wavy)
    const jumpChips = [];
    const seenJumpKey = new Set();
    (opts.errors || []).slice(0, 8).forEach((er) => {
      const orig = String(er?.original || '').trim();
      if (orig.length < 3) return;
      const detail = `${er.issueVi || 'Cần chỉnh lại'}${er.fix ? ' → Gợi ý: ' + er.fix : ''}`;
      const startIdx = markPhrase(orig, (idx) => {
        if (!flags[idx].err) flags[idx].err = detail;
      });
      if (startIdx >= 0) {
        const key = `err:${startIdx}`;
        if (!seenJumpKey.has(key)) {
          seenJumpKey.add(key);
          jumpChips.push({
            kind: 'err',
            label: orig.length > 26 ? orig.slice(0, 24) + '…' : orig,
            start: words[startIdx].s,
            wordIdx: startIdx,
            detail,
          });
        }
      }
    });

    // 4. Azure / HF Pronunciation Lab mispronounced words
    const pronMap = new Map();
    const mispronList = opts.pronunciationLab?.mispronouncedWords || [];
    for (const mp of Array.isArray(mispronList) ? mispronList : []) {
      const key = normToken(mp?.word);
      if (key) pronMap.set(key, mp);
    }

    // 5. Low-confidence ASR words (Deepgram Nova-3 / Whisper logprob) + PronLab match
    for (let i = 0; i < n; i++) {
      const w = words[i];
      const norm = norms[i];
      if (!norm || norm.length < 2) continue;

      const mp = pronMap.get(norm);
      if (mp) {
        const phTxt = Array.isArray(mp.weakPhonemes) && mp.weakPhonemes.length
          ? ` (âm yếu: ${mp.weakPhonemes.map((p) => '/' + p.phoneme + '/').join(', ')})`
          : '';
        const accTxt = mp.accuracy != null ? ` · độ chính xác ${mp.accuracy}%` : '';
        flags[i].pron = `Phát âm cần chú ý${accTxt}${phTxt}`;
        const key = `pron:${norm}`;
        if (!seenJumpKey.has(key) && jumpChips.length < 8) {
          seenJumpKey.add(key);
          jumpChips.push({
            kind: 'pron',
            label: w.w.replace(/[.,!?;:]+$/g, ''),
            start: w.s,
            wordIdx: i,
            detail: flags[i].pron,
          });
        }
        continue;
      }

      if (typeof w.c === 'number' && w.c < LOW_CONF_THRESHOLD && !flags[i].filler) {
        flags[i].lowConf = true;
        const pct = Math.round(w.c * 100);
        const detail = `Từ nghe chưa rõ (độ tin cậy AI ${pct}%) — bấm để nghe lại cách phát âm`;
        flags[i].pron = detail;
        const key = `lc:${norm}`;
        if (!seenJumpKey.has(key) && jumpChips.length < 8) {
          seenJumpKey.add(key);
          jumpChips.push({
            kind: 'lowconf',
            label: `${w.w.replace(/[.,!?;:]+$/g, '')} (${pct}%)`,
            start: w.s,
            wordIdx: i,
            detail,
          });
        }
      }
    }

    return { flags, segBounds, jumpChips };
  }

  function renderHtml(opts = {}) {
    const id = esc(opts.id || `sp-scrub-${Math.random().toString(36).slice(2, 8)}`);
    const audioUrl = String(opts.audioUrl || '').trim();
    const transcript = String(opts.transcript || '').trim();
    const compact = Boolean(opts.compact);

    if (!audioUrl && !transcript) return '';

    const { words, hasRealWords, proportional } = normalizeWordsInput(opts);
    const { flags, segBounds, jumpChips } = buildWordAnnotations(words, opts);
    const engineLabel = fmtEngineBadge(opts.engine, opts.granularity, hasRealWords);
    const title = opts.title || (compact ? 'Bấm vào từ để nghe lại' : 'Bản nói đồng bộ Audio (Bấm từng từ để tua)');

    const wordsHtml = words.length
      ? words.map((item, idx) => {
          const f = flags[idx];
          const seg = segBounds[f.segIdx] || { start: item.s, end: item.e };
          const cls = ['sp-scrub-word'];
          if (f.chunk) cls.push('is-chunk');
          if (f.filler) cls.push('is-filler');
          if (f.err) cls.push('is-err');
          if (f.pron || f.lowConf) cls.push('is-lowconf');
          const detail = f.err || f.pron || (f.filler ? 'Từ đệm — tiết chế để tăng điểm trôi chảy (FC)' : (f.chunk ? 'Spoken Chunk ghi điểm Band 7+' : ''));
          const ariaLbl = `${item.w} tại ${fmtTime(item.s)}`;
          if (!audioUrl) {
            return `<span class="${cls.join(' ')}" ${detail ? `title="${esc(detail)}"` : ''}>${esc(item.w)}</span>`;
          }
          return `<button type="button" class="${cls.join(' ')}" data-widx="${idx}" data-start="${item.s}" data-end="${item.e}" data-seg-start="${seg.start}" data-seg-end="${seg.end}" ${detail ? `data-detail="${esc(detail)}" title="${esc(detail)}"` : ''} aria-label="${esc(ariaLbl)}">${esc(item.w)}</button>`;
        }).join(' ')
      : `<span class="sp-scrub-plain">${esc(transcript)}</span>`;

    const jumpHtml = audioUrl && jumpChips.length
      ? `
        <div class="sp-scrub-jumps" role="group" aria-label="Nghe nhanh các đoạn cần cải thiện">
          <span class="sp-scrub-jumps-lbl">Nghe nhanh chỗ cần sửa:</span>
          <div class="sp-scrub-jumps-row">
            ${jumpChips.map((chip) => `
              <button type="button" class="sp-scrub-jump-chip is-${esc(chip.kind)}" data-jump-start="${chip.start}" data-jump-idx="${chip.wordIdx}" data-jump-detail="${esc(chip.detail)}">
                <span>${esc(chip.label)}</span>
                <span class="sp-scrub-jump-ts tabular">${fmtTime(chip.start)}</span>
              </button>
            `).join('')}
          </div>
        </div>
      `
      : '';

    return `
      <div class="sp-scrub-card ${compact ? 'is-compact' : ''}" data-sp-scrubber="1" data-scrub-id="${id}" data-proportional="${proportional ? '1' : '0'}">
        <div class="sp-scrub-head">
          <div class="sp-scrub-title-wrap">
            <strong class="sp-scrub-title">${esc(title)}</strong>
            ${audioUrl ? `<span class="sp-scrub-engine-pill">${esc(engineLabel)}</span>` : ''}
          </div>
          <div class="sp-tr-legend-chips">
            <span class="sp-tr-leg is-chunk">Spoken Chunk</span>
            <span class="sp-tr-leg is-filler">Từ đệm</span>
            <span class="sp-tr-leg is-err">Lỗi ngữ pháp</span>
            <span class="sp-tr-leg is-lowconf">Nghe chưa rõ</span>
          </div>
        </div>

        ${audioUrl ? `
          <div class="sp-scrub-player-bar">
            <audio class="sp-audio-replay sp-scrub-audio" controls preload="metadata" src="${esc(audioUrl)}" aria-label="Bản ghi âm bài nói của bạn"></audio>
            <div class="sp-scrub-tools" role="group" aria-label="Điều khiển tốc độ và lặp câu">
              <div class="sp-scrub-speed-grp">
                <button type="button" class="sp-scrub-pill" data-scrub-rate="0.75" aria-pressed="false">0.75×</button>
                <button type="button" class="sp-scrub-pill is-active" data-scrub-rate="1" aria-pressed="true">1.0×</button>
                <button type="button" class="sp-scrub-pill" data-scrub-rate="1.25" aria-pressed="false">1.25×</button>
              </div>
              <button type="button" class="sp-scrub-pill sp-scrub-loop-btn" data-scrub-loop="1" aria-pressed="false" title="Tự động lặp lại câu đang chọn để kiểm tra phát âm &amp; ngữ điệu">Lặp câu</button>
            </div>
          </div>
        ` : ''}

        ${jumpHtml}

        <div class="sp-scrub-transcript" lang="en">${wordsHtml}</div>

        <div class="sp-scrub-detail-bar" data-scrub-detail hidden role="status" aria-live="polite"></div>
      </div>
    `;
  }

  function hydrateCard(card) {
    if (!card || card.dataset.scrubBound === '1') return;
    card.dataset.scrubBound = '1';

    const audio = card.querySelector('.sp-scrub-audio');
    if (!audio) return;

    const wordBtns = Array.from(card.querySelectorAll('.sp-scrub-word[data-start]'));
    const detailBar = card.querySelector('[data-scrub-detail]');
    const loopBtn = card.querySelector('[data-scrub-loop]');
    const rateBtns = Array.from(card.querySelectorAll('[data-scrub-rate]'));

    let loopEnabled = false;
    let loopWindow = null; // { start, end }
    let activeIdx = -1;
    let rafId = 0;

    function recalibrateProportionalTimestamps() {
      if (card.dataset.proportional !== '1') return;
      const dur = Number(audio.duration);
      if (!Number.isFinite(dur) || dur <= 0.4 || !wordBtns.length) return;
      const weights = wordBtns.map((b) => Math.max(2, (b.textContent || '').replace(/[^a-z0-9]/gi, '').length));
      const totalW = weights.reduce((a, b) => a + b, 0) || wordBtns.length;
      let cursor = 0;
      const starts = [];
      const ends = [];
      for (let i = 0; i < wordBtns.length; i++) {
        const slice = (dur * weights[i]) / totalW;
        const ws = cursor;
        const we = i === wordBtns.length - 1 ? dur : cursor + slice;
        starts.push(ws);
        ends.push(we);
        wordBtns[i].dataset.start = ws.toFixed(2);
        wordBtns[i].dataset.end = we.toFixed(2);
        wordBtns[i].setAttribute('aria-label', `${wordBtns[i].textContent || ''} tại ${fmtTime(ws)}`);
        cursor = we;
      }
      // Update sentence boundaries proportionally too
      let segStartIdx = 0;
      for (let i = 0; i < wordBtns.length; i++) {
        const txt = (wordBtns[i].textContent || '').trim();
        const isLast = i === wordBtns.length - 1;
        if (isLast || /[.?!]$/.test(txt) || (i - segStartIdx + 1) >= 18) {
          const ss = starts[segStartIdx].toFixed(2);
          const se = ends[i].toFixed(2);
          for (let k = segStartIdx; k <= i; k++) {
            wordBtns[k].dataset.segStart = ss;
            wordBtns[k].dataset.segEnd = se;
          }
          segStartIdx = i + 1;
        }
      }
    }

    audio.addEventListener('loadedmetadata', recalibrateProportionalTimestamps);
    if (audio.readyState >= 1) recalibrateProportionalTimestamps();

    function setActiveWord(idx) {
      if (idx === activeIdx) return;
      if (activeIdx >= 0 && wordBtns[activeIdx]) {
        wordBtns[activeIdx].classList.remove('is-playing');
      }
      activeIdx = idx;
      if (activeIdx >= 0 && wordBtns[activeIdx]) {
        wordBtns[activeIdx].classList.add('is-playing');
      }
    }

    function showDetail(text, tsSec) {
      if (!detailBar) return;
      if (!text) {
        detailBar.hidden = true;
        detailBar.textContent = '';
        return;
      }
      detailBar.hidden = false;
      detailBar.textContent = `${fmtTime(tsSec)} · ${text}`;
    }

    function seekToWord(btn, customDetail) {
      if (!btn) return;
      const start = Number(btn.dataset.start);
      const segStart = Number(btn.dataset.segStart);
      const segEnd = Number(btn.dataset.segEnd);
      if (!Number.isFinite(start)) return;

      const seekPos = Math.max(0, start - 0.06);
      try {
        audio.currentTime = seekPos;
      } catch (_) {}

      if (Number.isFinite(segStart) && Number.isFinite(segEnd) && segEnd > segStart) {
        loopWindow = { start: Math.max(0, segStart - 0.06), end: segEnd + 0.12 };
      }

      const wIdx = Number(btn.dataset.widx);
      if (Number.isFinite(wIdx)) setActiveWord(wIdx);

      const det = customDetail || btn.dataset.detail || '';
      showDetail(det, start);

      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {});
      }
    }

    function syncHighlight() {
      const t = audio.currentTime;
      if (loopEnabled && loopWindow && t >= loopWindow.end && !audio.paused) {
        try { audio.currentTime = loopWindow.start; } catch (_) {}
      }
      let found = -1;
      for (let i = 0; i < wordBtns.length; i++) {
        const s = Number(wordBtns[i].dataset.start);
        const e = Number(wordBtns[i].dataset.end);
        if (t >= s - 0.04 && t <= e + 0.08) {
          found = i;
          break;
        }
      }
      if (found >= 0) setActiveWord(found);
    }

    function tickRaf() {
      if (audio.paused || audio.ended) {
        rafId = 0;
        return;
      }
      syncHighlight();
      rafId = requestAnimationFrame(tickRaf);
    }

    audio.addEventListener('timeupdate', syncHighlight);
    audio.addEventListener('play', () => {
      if (!rafId) rafId = requestAnimationFrame(tickRaf);
    });
    audio.addEventListener('pause', () => {
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    });
    audio.addEventListener('ended', () => {
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      if (loopEnabled && loopWindow) {
        audio.currentTime = loopWindow.start;
        audio.play().catch(() => {});
      } else {
        setActiveWord(-1);
      }
    });

    // Event delegation for word clicks & jump chips
    card.addEventListener('click', (ev) => {
      const wordBtn = ev.target.closest('.sp-scrub-word[data-start]');
      if (wordBtn && card.contains(wordBtn)) {
        seekToWord(wordBtn);
        return;
      }

      const jumpBtn = ev.target.closest('.sp-scrub-jump-chip[data-jump-idx]');
      if (jumpBtn && card.contains(jumpBtn)) {
        const idx = Number(jumpBtn.dataset.jumpIdx);
        const targetBtn = wordBtns[idx] || wordBtns.find((b) => Number(b.dataset.start) >= Number(jumpBtn.dataset.jumpStart) - 0.1);
        seekToWord(targetBtn, jumpBtn.dataset.jumpDetail || '');
        if (targetBtn) {
          targetBtn.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
        }
        return;
      }

      const rateBtn = ev.target.closest('[data-scrub-rate]');
      if (rateBtn && card.contains(rateBtn)) {
        const rate = Number(rateBtn.dataset.scrubRate) || 1;
        audio.playbackRate = rate;
        rateBtns.forEach((b) => {
          const on = b === rateBtn;
          b.classList.toggle('is-active', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        return;
      }

      if (loopBtn && ev.target.closest('[data-scrub-loop]') === loopBtn) {
        loopEnabled = !loopEnabled;
        loopBtn.classList.toggle('is-active', loopEnabled);
        loopBtn.setAttribute('aria-pressed', loopEnabled ? 'true' : 'false');
        if (loopEnabled && !loopWindow && wordBtns.length) {
          const curBtn = activeIdx >= 0 ? wordBtns[activeIdx] : wordBtns[0];
          const ss = Number(curBtn.dataset.segStart);
          const se = Number(curBtn.dataset.segEnd);
          if (Number.isFinite(ss) && Number.isFinite(se)) {
            loopWindow = { start: Math.max(0, ss - 0.06), end: se + 0.12 };
          }
        }
      }
    });
  }

  function hydrate(root) {
    const scope = root && typeof root.querySelectorAll === 'function' ? root : document;
    const cards = scope.querySelectorAll('[data-sp-scrubber="1"]');
    cards.forEach(hydrateCard);
  }

  global.SpeakingAudioScrubber = {
    renderHtml,
    hydrate,
    fmtTime,
  };
})(window);
