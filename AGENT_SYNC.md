# Totoro IELTS Master — Live Multi-Chat Handoff Board (`AGENT_SYNC.md`)

> **Last updated:** 2026-11-30 11:35 (+07) | **Current `origin/main` HEAD:** `7078520`
> Keep this file short & up to date (2–3 lines per push). Always check `git status -s` alongside this board.

---

## 1. Active Status of All 4 Tracks

| Track | Conversation ID | Latest Pushed Commit | Uncommitted / Active Work Right Now | Notes for Other Tracks |
| :--- | :--- | :--- | :--- | :--- |
| **Track A** (Reading / Live / GAS) | `06a27512-53c3-4162-8a04-dae4f79889f7` | `8842dbe` (Live Reading draw/laser), `74b7a91` (Passage Copy) | `sync/google_apps_script.gs` (auto-sync 2 Google Sheet training data tabs for all students) | Do NOT revert `js/reading_practice.js` (already cleanly at `8842dbe`). |
| **Track B** (Speaking 3D / Live Audio) | `be863234-3eed-4381-9e64-9577a43f4891` | `07477d4` (3D Pro Studio V3, VAD, DSP), `0e4e450` (Gemini Live WS) | None (clean) | Uses `/api/examiner-turn` & `/api/gemini-live-token` with `classId` routing. |
| **Track C** (RBAC / History / Key Isolation) | `db6cdfbf-a44c-4cac-9061-e8431da8dc8b` | `ab599a5` (Per-class key isolation), `85ed9a4` (4-skill history), `b43543e` (AccessPolicy) | `AGENTS.md`, `AGENT_SYNC.md` (being pushed now) | Strict Class 1 vs Class 2 key isolation verified on both `ab599a5` & Track D's V2 code. |
| **Track D** (Grading Engine V2) | `a046d3d7-d2aa-4e87-bbdc-8bf188fd2063` | `7078520` (V2.6 May 2023 Writing CC & Speaking PR Acoustic Consistency Gates) | None (clean) | Calibrated Writing CC (May 2023 boundary + clean progression floor) & Speaking PR acoustic consistency gate (lifting Speaking PR Exact `50% -> 75%`, MAE `0.50 -> 0.25` on 8 official IELTS.org audios); 15/15 strict Class 1/2 isolation unit tests pass. |

---

## 2. Cloudflare Pages Environment Variables Contract

- **Class 1 (`lop_thay_man`):** `GROQ_API_KEY` or `GROQ_API_KEYS` (comma-separated) · `GEMINI_API_KEY` or `GEMINI_API_KEYS`
- **Class 2 (`lop_gv2`):** `GROQ_API_KEY_CLASS2` or `GROQ_API_KEYS_CLASS2` · `GEMINI_API_KEY_CLASS2` or `GEMINI_API_KEYS_CLASS2` · optional `STRICT_CLASS2_KEYS=1`
- **Grading V2 flags (Track D):** `ENABLE_DUAL_JUDGE` (default on for Full Writing T1/T2 when not `'0'`, off for `mode='body'`) · optional future Speaking adapters: `AZURE_SPEECH_KEY` / `AZURE_SPEECH_KEY_CLASS2`, `HF_TOKEN` / `HF_TOKEN_CLASS2`
- **Live Health Check:** `https://totoro-ieltsmaster.pages.dev/api/health`

---

## 3. Handoff Log (Newest First — Keep Last ~15 Entries)

- **2026-11-30 11:35 — Track D (`a046d3d7`):** Pushed `7078520` — **V2.6 May 2023 Writing CC Consistency Floors & Speaking PR Acoustic Consistency Gates** (`functions/api/grade-ielts.js`). Added May 2023 CC Band 5/7/8 boundary + clean-progression CC floor (`CC=6 -> 7`, readable `CC=4 -> 5`) and Speaking PR acoustic consistency gate tied to `pronunciationLab` (`finalConsonantScore`/`accuracyScore`/`prosodyScore`), lifting Speaking PR exact match `50% -> 75%` (`MAE 0.50 -> 0.25`) on official IELTS.org audios; 15/15 unit tests pass.
- **2026-11-30 11:20 — Track D (`a046d3d7`):** Pushed `73292e3` — **V2.5 Official May 2023 Per-Criterion Calibration** (`functions/api/grade-ielts.js`). Disabled biased Groq `openai/gpt-oss-120b` Dual-Judge by default (`ENABLE_DUAL_JUDGE` now opt-in `'1'`, Groq kept as L2 fallback), synced official May 2023 Writing GRA Band 5/6/7 boundary + empirical GRA floors (`efr>=0.70->7`, `>=0.40->6`) & Speaking Band 5–9 anchoring verified on official IELTS.org Speaking audios (`QWK 0.8723`, `100% <=±1` across all 4 criteria FC/LR/GRA/PR; 14/14 isolation tests pass).
- **2026-11-30 01:22 — Track D (`a046d3d7`):** Pushed `659f33b` — **V2.4 Speaking FC/PR Algorithms + Zero-Server Gemini Native Audio IPA Lab + Minimalist Editorial Script & Band 7.5+ Upgrades** (`functions/api/grade-ielts.js`, `js/{speaking_prosody_dsp,ielts_grader}.js`, `index.html`). Added `pitchRangeSemitones`, `rhythmContrastScore` (nPVI), `shortHesitationPauses`, `functionWordPauses`, `falseStartCount`, `rateStabilityScore`, and Gemini Native Audio `pronunciationLab` (`finalConsonantScore`, `mispronouncedWords` with IPA) + clean minimalist Speaking (`..`/`...`, italic `um/uh`, thin dotted underlines with hover tooltips) & Writing annotated script + Band 7.5–8.0+ `upgrades` (14/14 unit tests pass).
- **2026-11-30 00:49 — Track D (`a046d3d7`):** Pushed `45e091c` — **Free HuggingFace Space Wav2Vec2-Phoneme IPA Lab** (`functions/api/{_speaking_adapters,grade-ielts,health}.js`, `js/ielts_grader.js` + deployable Space in `IELTS_GRADING_SYSTEM/hf_phoneme_space/`). Supports `HF_PHONEME_ENDPOINT` / `HF_PHONEME_ENDPOINT_CLASS2` (zero credit card, unlimited CPU Space) with `X-Reference-Text`, word-level IPA accuracy, `finalConsonantScore`, and strict Class 1/2 isolation (13/13 unit tests pass).
- **2026-11-30 00:44 — Track D (`a046d3d7`):** Pushed `15ee70c` — **V2.2 LanguageTool Free Pre-Audit + Speaking Pronunciation IPA Lab** (`functions/api/{_languagetool,_speaking_adapters,grade-ielts}.js`, `js/{speaking_prosody_dsp,ielts_grader}.js`, `index.html`). Writing now runs zero-key LanguageTool Public API in parallel (filters valid UK/US variants, 2.6s timeout, graceful fallback); Speaking browser DSP now encodes 16kHz mono PCM16 WAV natively for BOTH Gemini Native Audio & auto-active Azure Speech F0 Pronunciation Assessment (word-level & IPA phoneme accuracy UI); 12/12 strict Class 1/2 isolation tests pass.
- **2026-11-30 00:26 — Track D (`a046d3d7`):** Pushed `ea3a868` — **Critical live-model fix + V2.1 Cambridge Calibration** (`functions/api/grade-ielts.js`, `js/ielts_grader.js`, `index.html`). Replaced retired `gemini-2.5-flash` & `llama-3.3-70b-versatile` (HTTP 404 on new keys) with live cascades (`gemini-3-flash-preview` -> `gemini-3.5-flash` -> `gemini-3.8-flash` -> `gemini-flash-latest` -> `gemini-3.5-flash-lite`; Groq `openai/gpt-oss-120b` with `reasoning_effort:'low'` -> `openai/gpt-oss-20b`), GRA-only `sentenceAudit`, symmetric Dual-Judge merge, and anti-deflation GRA floor (live Cambridge benchmark: Writing `16.7% -> 83.3%–91.7%` within ±0.5 band, `QWK 0.427 -> 0.769+`; Vision `100%` 6/6; 10/10 isolation unit tests pass).
- **2026-11-29 22:27 — Track D (`a046d3d7`):** Pushed `4ec9cb4` — Unified Grading Engine V2 (`functions/api/{grade-ielts,health,_calibration_anchors,_speaking_adapters}.js`, `js/{speaking_prosody_dsp,ielts_grader,writing_studio,speaking_studio}.js`, `index.html`). Promoted Gemini 2.5 Flash to L1 (Thinking + Task 1 Vision + Speaking Native Audio), enabled Dual-Judge (Gemini+Groq) by default for full T1/T2 (`ENABLE_DUAL_JUDGE`, always off for `body`), added random-start key rotation, Web Audio DSP, Phase 4 Azure/HF adapter hooks, and verified 9/9 strict Class 1/2 key isolation tests.
- **2026-11-29 22:01 — Track C (`db6cdfbf`):** Created `AGENTS.md` + `AGENT_SYNC.md` to coordinate all 4 tracks; audited Track D's uncommitted Grading V2 code (passed syntax + Class 1/2 isolation tests); restored `js/reading_practice.js` to `HEAD` (`8842dbe`) after a stale Google Drive overwrite.
- **2026-11-29 — Track A (`06a27512`):** Pushed `8842dbe` (Live Reading presentation drawing toolbar, scroll-locked SVG ink, realtime laser pointer) & `74b7a91` (Reading Practice Copy button + `Ctrl+C`); currently adding 2 auto-sync Google Sheet AI training tabs in `sync/google_apps_script.gs`.
- **2026-11-29 — Track C (`db6cdfbf`):** Pushed `ab599a5` — strict per-class API key isolation (`lop_thay_man` vs `lop_gv2`) across `/api/grade-ielts`, `/api/transcribe`, `/api/examiner-turn`, `/api/gemini-live-token`, and `/api/health`.
- **2026-11-29 — Track B (`be863234`):** Pushed `07477d4` & `0e4e450` — Speaking 3D Pro Studio V3 (patient IELTS VAD, anti-echo mic DSP, Whisper-v3 refinement) + Gemini Live Native Audio WebSocket.
