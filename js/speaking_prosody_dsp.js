/**
 * Totoro IELTS Master — Browser Web Audio Prosody & Acoustic Pause DSP (100% Free, 0 API Cost)
 *
 * Empirically calibrated against 16 feedback-trimmed real IELTS Speaking mock tests
 * (`IELTS_GRADING_SYSTEM/data/golden/speaking_dsp_thresholds.json`):
 *   - pitchVarianceSemitones (autocorrelation F0 std in [75..340 Hz], outlier-filtered)
 *   - trueAcousticPausesOver0_4s, trueAcousticPausesOver1_2s, acousticPausesPerMin
 *   - acousticSpeechRatio, longestAcousticPauseSec
 *   - energyStressContrastDb (p90/p50 voiced RMS contrast)
 *   - encodeAudioForGemini(): compact base64 encoder (<= 2.2 MB) for Gemini 2.5 Flash Native Audio
 */
(function (global) {
  'use strict';

  const MAX_GEMINI_AUDIO_BYTES = 2_200_000;

  function percentile(sortedArr, p) {
    if (!sortedArr.length) return 0;
    const idx = (p / 100) * (sortedArr.length - 1);
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    if (lo === hi) return sortedArr[lo];
    return sortedArr[lo] + (sortedArr[hi] - sortedArr[lo]) * (idx - lo);
  }

  function median(arr) {
    if (!arr.length) return 0;
    const s = [...arr].sort((a, b) => a - b);
    return percentile(s, 50);
  }

  function downsampleMono(audioBuffer, targetSr = 16000) {
    const channels = audioBuffer.numberOfChannels || 1;
    const len = audioBuffer.length;
    const mono = new Float32Array(len);
    for (let ch = 0; ch < channels; ch++) {
      const data = audioBuffer.getChannelData(ch);
      for (let i = 0; i < len; i++) mono[i] += data[i] / channels;
    }
    const origSr = audioBuffer.sampleRate || 44100;
    if (origSr === targetSr || len < 100) return { pcm: mono, sr: origSr };
    const ratio = origSr / targetSr;
    const outLen = Math.max(1, Math.round(len / ratio));
    const out = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const pos = i * ratio;
      const i0 = Math.floor(pos);
      const i1 = Math.min(len - 1, i0 + 1);
      const frac = pos - i0;
      out[i] = mono[i0] * (1 - frac) + mono[i1] * frac;
    }
    return { pcm: out, sr: targetSr };
  }

  function analyzePcmProsody(pcm, sr = 16000) {
    const frameLen = Math.round(0.040 * sr);
    const hop = Math.round(0.020 * sr);
    if (!pcm || pcm.length < frameLen * 5) return null;

    const nFrames = Math.floor((pcm.length - frameLen) / hop);
    const rms = new Float32Array(nFrames);
    for (let i = 0; i < nFrames; i++) {
      let sumSq = 0;
      const base = i * hop;
      for (let j = 0; j < frameLen; j++) {
        const v = pcm[base + j];
        sumSq += v * v;
      }
      rms[i] = Math.sqrt(sumSq / frameLen + 1e-12);
    }

    const sortedRms = Array.from(rms).sort((a, b) => a - b);
    const p15 = percentile(sortedRms, 15);
    const p85 = percentile(sortedRms, 85);
    const speechThresh = Math.max(0.008, p15 + 0.16 * (p85 - p15));

    const isSpeech = new Uint8Array(nFrames);
    for (let i = 0; i < nFrames; i++) isSpeech[i] = rms[i] >= speechThresh ? 1 : 0;
    for (let i = 1; i < nFrames - 1; i++) {
      if (isSpeech[i - 1] === isSpeech[i + 1]) isSpeech[i] = isSpeech[i - 1];
    }

    let firstSpeech = -1;
    let lastSpeech = -1;
    for (let i = 0; i < nFrames; i++) {
      if (isSpeech[i]) {
        if (firstSpeech < 0) firstSpeech = i;
        lastSpeech = i;
      }
    }
    if (firstSpeech < 0 || lastSpeech <= firstSpeech) return null;

    const pauses = [];
    let inSil = false;
    let silStart = 0;
    let speechFrames = 0;
    for (let i = firstSpeech; i <= lastSpeech; i++) {
      if (isSpeech[i]) {
        speechFrames++;
        if (inSil) {
          const dur = (i - silStart) * 0.020;
          if (dur >= 0.35) pauses.push(dur);
          inSil = false;
        }
      } else if (!inSil) {
        inSil = true;
        silStart = i;
      }
    }

    const totalActiveSec = Math.max(1, (lastSpeech - firstSpeech + 1) * 0.020);
    const acousticSpeechRatio = Number((speechFrames / (lastSpeech - firstSpeech + 1)).toFixed(3));
    const trueAcousticPausesOver0_4s = pauses.filter((d) => d >= 0.40).length;
    const trueAcousticPausesOver1_2s = pauses.filter((d) => d >= 1.20).length;
    const acousticPausesPerMin = Number(((trueAcousticPausesOver1_2s / totalActiveSec) * 60).toFixed(2));
    const longestAcousticPauseSec = pauses.length ? Number(Math.max(...pauses).toFixed(2)) : 0;

    // Autocorrelation F0 in [75..340 Hz]
    const minLag = Math.floor(sr / 340);
    const maxLag = Math.min(frameLen - 2, Math.ceil(sr / 75));
    const f0Vals = [];
    const voicedRms = [];

    for (let i = firstSpeech; i <= lastSpeech; i += 2) {
      if (!isSpeech[i]) continue;
      voicedRms.push(rms[i]);
      const base = i * hop;
      let mean = 0;
      for (let j = 0; j < frameLen; j++) mean += pcm[base + j];
      mean /= frameLen;

      let energy = 0;
      for (let j = 0; j < frameLen; j++) {
        const d = pcm[base + j] - mean;
        energy += d * d;
      }
      if (energy < 1e-6) continue;

      let bestLag = -1;
      let bestNorm = 0;
      for (let lag = minLag; lag <= maxLag; lag++) {
        let corr = 0;
        const limit = frameLen - lag;
        for (let j = 0; j < limit; j++) {
          corr += (pcm[base + j] - mean) * (pcm[base + j + lag] - mean);
        }
        const norm = corr / energy;
        if (norm > bestNorm) {
          bestNorm = norm;
          bestLag = lag;
        }
      }
      if (bestLag > 0 && bestNorm >= 0.45) {
        f0Vals.push(sr / bestLag);
      }
    }

    let pitchVarianceSemitones = 0;
    let medianF0Hz = 0;
    if (f0Vals.length >= 12) {
      const med = median(f0Vals);
      const clean = f0Vals.filter((f) => f >= 0.55 * med && f <= 1.85 * med);
      if (clean.length >= 8) {
        const cleanMed = median(clean);
        const semis = clean.map((f) => 12 * Math.log2(f / cleanMed));
        const avgS = semis.reduce((a, b) => a + b, 0) / semis.length;
        const variance = semis.reduce((a, b) => a + (b - avgS) * (b - avgS), 0) / semis.length;
        pitchVarianceSemitones = Number(Math.sqrt(variance).toFixed(2));
        medianF0Hz = Number(cleanMed.toFixed(1));
      }
    }

    let energyStressContrastDb = 0;
    if (voicedRms.length >= 12) {
      const sv = [...voicedRms].sort((a, b) => a - b);
      const p50v = Math.max(1e-6, percentile(sv, 50));
      const p90v = Math.max(1e-6, percentile(sv, 90));
      energyStressContrastDb = Number((20 * Math.log10(p90v / p50v)).toFixed(2));
    }

    return {
      acousticActiveSec: Number(totalActiveSec.toFixed(1)),
      acousticSpeechRatio,
      trueAcousticPausesOver0_4s,
      trueAcousticPausesOver1_2s,
      acousticPausesPerMin,
      longestAcousticPauseSec,
      pitchVarianceSemitones,
      medianF0Hz,
      energyStressContrastDb,
    };
  }

  async function resolveToBlob(audioBlobOrUrl) {
    if (!audioBlobOrUrl) return null;
    if (typeof Blob !== 'undefined' && audioBlobOrUrl instanceof Blob) return audioBlobOrUrl;
    if (typeof audioBlobOrUrl === 'string' && audioBlobOrUrl.trim()) {
      const res = await fetch(audioBlobOrUrl);
      if (!res.ok) return null;
      return await res.blob();
    }
    return null;
  }

  async function analyzeAudioProsody(audioBlobOrUrl) {
    try {
      const blob = await resolveToBlob(audioBlobOrUrl);
      if (!blob || blob.size < 1000) return null;
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return null;
      const ctx = new AudioCtx();
      try {
        const arrBuf = await blob.arrayBuffer();
        const audioBuf = await ctx.decodeAudioData(arrBuf.slice(0));
        const { pcm, sr } = downsampleMono(audioBuf, 16000);
        return analyzePcmProsody(pcm, sr);
      } finally {
        ctx.close?.().catch?.(() => {});
      }
    } catch (err) {
      console.warn('[SpeakingProsodyDSP] analyzeAudioProsody skipped:', err?.message || err);
      return null;
    }
  }

  async function encodeAudioForGemini(audioBlobOrUrl, maxBytes = MAX_GEMINI_AUDIO_BYTES) {
    try {
      const blob = await resolveToBlob(audioBlobOrUrl);
      if (!blob || blob.size < 1000 || blob.size > maxBytes) return null;
      const buf = await blob.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      const mime = String(blob.type || 'audio/webm').split(';')[0].trim() || 'audio/webm';
      return {
        audioBase64: btoa(binary),
        audioMime: mime,
        byteSize: blob.size,
      };
    } catch (err) {
      console.warn('[SpeakingProsodyDSP] encodeAudioForGemini skipped:', err?.message || err);
      return null;
    }
  }

  global.SpeakingProsodyDSP = {
    analyzeAudioProsody,
    analyzePcmProsody,
    encodeAudioForGemini,
    MAX_GEMINI_AUDIO_BYTES,
  };
})(typeof window !== 'undefined' ? window : globalThis);
