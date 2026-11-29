/**
 * Phase 4 Speaking Pronunciation Lab Adapter Interface (Auto-active when env keys configured; 0ms when absent).
 *
 * Supports free-tier lab-grade phoneme pronunciation engines:
 *   1. Azure AI Speech Pronunciation Assessment (Free F0: 5 audio hrs/month — ELSA-grade phoneme IPA scoring)
 *      - Class 1: AZURE_SPEECH_KEY + AZURE_SPEECH_REGION
 *      - Class 2: AZURE_SPEECH_KEY_CLASS2 + AZURE_SPEECH_REGION_CLASS2
 *   2. HuggingFace Wav2Vec2-Phoneme (`facebook/wav2vec2-lv-60-espeak-cv-ft`)
 *      - Class 1: HF_TOKEN (+ optional HF_PHONEME_ENDPOINT)
 *      - Class 2: HF_TOKEN_CLASS2 (+ optional HF_PHONEME_ENDPOINT_CLASS2)
 *
 * STRICT CLASS ISOLATION RULE:
 *   When `strictClass2Isolated` is true (any *_CLASS2 env var set OR STRICT_CLASS2_KEYS === '1'),
 *   Class 2 NEVER falls back to Class 1 Azure/HF credentials!
 */

export function resolveSpeakingAdapterKeys(env = {}, isClass2 = false, strictClass2Isolated = false) {
  if (isClass2) {
    const c2AzureKey = String(env.AZURE_SPEECH_KEY_CLASS2 || '').trim();
    const c2AzureRegion = String(env.AZURE_SPEECH_REGION_CLASS2 || env.AZURE_SPEECH_REGION || '').trim();
    const c2HfToken = String(env.HF_TOKEN_CLASS2 || '').trim();
    const c2HfEndpoint = String(env.HF_PHONEME_ENDPOINT_CLASS2 || '').trim();
    if (strictClass2Isolated) {
      return {
        azureKey: c2AzureKey,
        azureRegion: c2AzureKey ? c2AzureRegion : '',
        hfToken: c2HfToken,
        hfEndpoint: c2HfEndpoint,
      };
    }
    return {
      azureKey: c2AzureKey || String(env.AZURE_SPEECH_KEY || '').trim(),
      azureRegion: c2AzureRegion || String(env.AZURE_SPEECH_REGION || '').trim(),
      hfToken: c2HfToken || String(env.HF_TOKEN || '').trim(),
      hfEndpoint: c2HfEndpoint || String(env.HF_PHONEME_ENDPOINT || '').trim(),
    };
  }
  return {
    azureKey: String(env.AZURE_SPEECH_KEY || '').trim(),
    azureRegion: String(env.AZURE_SPEECH_REGION || '').trim(),
    hfToken: String(env.HF_TOKEN || '').trim(),
    hfEndpoint: String(env.HF_PHONEME_ENDPOINT || '').trim(),
  };
}

export function getSpeakingAdapterStatus(env = {}, isClass2 = false, strictClass2Isolated = false) {
  const keys = resolveSpeakingAdapterKeys(env, isClass2, strictClass2Isolated);
  return {
    azurePronunciationReady: Boolean(keys.azureKey && keys.azureRegion),
    hfWav2VecPhonemeReady: Boolean(keys.hfEndpoint || keys.hfToken),
  };
}

export function parseAzurePronunciationResponse(data) {
  const nbest = data?.NBest?.[0];
  const best = nbest?.PronunciationAssessment || null;
  if (!best) return null;

  const words = Array.isArray(nbest?.Words) ? nbest.Words : [];
  const mispronouncedWords = [];
  for (const w of words) {
    const pa = w?.PronunciationAssessment || {};
    const acc = Number(pa.AccuracyScore);
    const errType = String(pa.ErrorType || 'None');
    if (errType === 'Mispronunciation' || errType === 'Omission' || (Number.isFinite(acc) && acc < 75)) {
      const weakPhonemes = (Array.isArray(w?.Phonemes) ? w.Phonemes : [])
        .filter((ph) => Number(ph?.PronunciationAssessment?.AccuracyScore ?? 100) < 70)
        .map((ph) => ({
          phoneme: String(ph?.Phoneme || ''),
          accuracy: Math.round(Number(ph?.PronunciationAssessment?.AccuracyScore ?? 0)),
        }))
        .filter((ph) => ph.phoneme);

      mispronouncedWords.push({
        word: String(w?.Word || ''),
        accuracy: Number.isFinite(acc) ? Math.round(acc) : null,
        errorType: errType,
        weakPhonemes: weakPhonemes.slice(0, 4),
      });
      if (mispronouncedWords.length >= 8) break;
    }
  }

  return {
    provider: 'azure_pronunciation_f0',
    accuracyScore: best.AccuracyScore != null ? Math.round(Number(best.AccuracyScore)) : null,
    fluencyScore: best.FluencyScore != null ? Math.round(Number(best.FluencyScore)) : null,
    prosodyScore: best.ProsodyScore != null ? Math.round(Number(best.ProsodyScore)) : null,
    completenessScore: best.CompletenessScore != null ? Math.round(Number(best.CompletenessScore)) : null,
    pronScore: best.PronScore != null ? Math.round(Number(best.PronScore)) : null,
    mispronouncedWords,
  };
}

/**
 * Automatically invoked for Speaking when the active class's isolated pool has Azure F0 or HF Wav2Vec2 keys.
 * Returns null immediately (0ms overhead) when no optional keys are configured.
 */
export async function runOptionalSpeakingPronunciationAdapter({
  env,
  isClass2,
  strictClass2Isolated,
  audioBase64,
  audioMime,
  referenceText,
}) {
  if (!audioBase64 || !referenceText) return null;
  const keys = resolveSpeakingAdapterKeys(env, isClass2, strictClass2Isolated);

  // 1. Azure AI Speech Pronunciation Assessment F0 (16kHz mono PCM WAV from speaking_prosody_dsp.js)
  if (keys.azureKey && keys.azureRegion && /wav/i.test(String(audioMime || ''))) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 8000) : null;
    try {
      const pronHeaderObj = {
        ReferenceText: String(referenceText).slice(0, 1400),
        GradingSystem: 'HundredMark',
        Granularity: 'Phoneme',
        Dimension: 'Comprehensive',
        EnableMiscue: true,
        EnableProsodyAssessment: true,
        PhonemeAlphabet: 'IPA',
      };
      const pronHeaderB64 = btoa(unescape(encodeURIComponent(JSON.stringify(pronHeaderObj))));
      const binStr = atob(audioBase64);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);

      const url = `https://${encodeURIComponent(keys.azureRegion)}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=en-US&format=detailed`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Ocp-Apim-Subscription-Key': keys.azureKey,
          'Content-Type': 'audio/wav; codecs=audio/pcm; samplerate=16000',
          'Pronunciation-Assessment': pronHeaderB64,
        },
        body: bytes,
        signal: controller ? controller.signal : undefined,
      });
      if (res.ok) {
        const data = await res.json();
        const parsed = parseAzurePronunciationResponse(data);
        if (parsed) return parsed;
      }
    } catch (_) {
      // Graceful silent fallback to core Gemini Native Audio
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  // 2. Free HuggingFace Space / Inference Wav2Vec2-Phoneme IPA Lab (no credit card required!)
  if (keys.hfEndpoint || keys.hfToken) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 11000) : null;
    try {
      const endpoint = keys.hfEndpoint || 'https://router.huggingface.co/hf-inference/models/facebook/wav2vec2-lv-60-espeak-cv-ft';
      const binStr = atob(audioBase64);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
      const asciiRef = String(referenceText || '').replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 1200);
      const headers = {
        'Content-Type': audioMime || 'audio/wav',
        'X-Reference-Text': asciiRef,
      };
      if (keys.hfToken) headers.Authorization = `Bearer ${keys.hfToken}`;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: bytes,
        signal: controller ? controller.signal : undefined,
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.text || data?.ipaPhonemes || data?.accuracyScore != null) {
          return {
            provider: 'hf_wav2vec2_phoneme',
            ipaPhonemes: String(data.ipaPhonemes || data.text || '').slice(0, 1200),
            accuracyScore: data.accuracyScore != null ? Math.round(Number(data.accuracyScore)) : null,
            finalConsonantScore: data.finalConsonantScore != null ? Math.round(Number(data.finalConsonantScore)) : null,
            mispronouncedWords: Array.isArray(data.mispronouncedWords) ? data.mispronouncedWords.slice(0, 8) : [],
          };
        }
      }
    } catch (_) {
      // Graceful silent fallback to core Gemini Native Audio
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  return null;
}
