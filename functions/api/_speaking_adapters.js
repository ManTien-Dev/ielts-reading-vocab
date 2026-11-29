/**
 * Phase 4 Optional Speaking Pronunciation Deep-Adapter Interface (Disabled by default).
 *
 * Supports future drop-in free-tier engines without touching core grading flow:
 *   1. Azure AI Speech Pronunciation Assessment (Free F0: 5 audio hrs/month)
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

export function resolveSpeakingAdapterKeys(env, isClass2, strictClass2Isolated) {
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
        hfEndpoint: c2HfToken ? c2HfEndpoint : '',
      };
    }
    // Zero-downtime fallback only when no *_CLASS2 keys exist and STRICT_CLASS2_KEYS !== '1'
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

export function getSpeakingAdapterStatus(env, isClass2, strictClass2Isolated) {
  const keys = resolveSpeakingAdapterKeys(env, isClass2, strictClass2Isolated);
  return {
    azurePronunciationReady: Boolean(keys.azureKey && keys.azureRegion),
    hfWav2VecPhonemeReady: Boolean(keys.hfToken),
  };
}

/**
 * Optional hook invoked only when `payload.enableDeepPronunciation === true` AND provider keys exist.
 * Returns null gracefully when disabled or unavailable so core Gemini Native Audio + Web Audio DSP
 * flow is never disrupted.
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

  // 1. Optional Azure Speech Pronunciation Assessment (requires WAV PCM audio)
  if (keys.azureKey && keys.azureRegion && /wav/i.test(String(audioMime || ''))) {
    try {
      const pronHeaderObj = {
        ReferenceText: String(referenceText).slice(0, 1200),
        GradingSystem: 'HundredMark',
        Granularity: 'Phoneme',
        Dimension: 'Comprehensive',
        EnableMiscue: true,
        EnableProsodyAssessment: true,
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
      });
      if (res.ok) {
        const data = await res.json();
        const best = data?.NBest?.[0]?.PronunciationAssessment || null;
        if (best) {
          return {
            provider: 'azure_pronunciation_f0',
            accuracyScore: best.AccuracyScore ?? null,
            fluencyScore: best.FluencyScore ?? null,
            prosodyScore: best.ProsodyScore ?? null,
            completenessScore: best.CompletenessScore ?? null,
            pronScore: best.PronScore ?? null,
          };
        }
      }
    } catch (_) {
      // Graceful silent fallback to core Gemini Native Audio
    }
  }

  // 2. Optional HuggingFace Wav2Vec2-Phoneme endpoint (IPA phoneme sequence without Whisper auto-correct)
  if (keys.hfToken) {
    try {
      const endpoint = keys.hfEndpoint || 'https://router.huggingface.co/hf-inference/models/facebook/wav2vec2-lv-60-espeak-cv-ft';
      const binStr = atob(audioBase64);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${keys.hfToken}`,
          'Content-Type': audioMime || 'audio/webm',
        },
        body: bytes,
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.text) {
          return {
            provider: 'hf_wav2vec2_phoneme',
            ipaPhonemes: String(data.text).slice(0, 1200),
          };
        }
      }
    } catch (_) {
      // Graceful silent fallback
    }
  }

  return null;
}
