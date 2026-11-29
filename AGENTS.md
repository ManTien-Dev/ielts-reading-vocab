# Totoro IELTS Master — Multi-Chat Workspace Rules (`AGENTS.md`)

> Repo: `G:\Drive của tôi\IELTS_Reading_Vocab_App` | Remote: `origin/main` → Cloudflare Pages (`https://totoro-ieltsmaster.pages.dev`)
> This project is maintained across **4 specialized AI chat tracks**. Follow these rules on every turn to prevent overwrites, regressions, or broken permissions.

---

## 1. Mandatory Sync Protocol (Before & After Work)
1. **Before editing any shared file** (`index.html`, `js/app.js`, `js/speaking_studio.js`, `js/writing_studio.js`, `functions/api/health.js`):
   - Read [AGENT_SYNC.md](AGENT_SYNC.md) first (takes 1 second).
   - Run `git status -s` and `git log -n 5 --oneline` to see what another track just pushed or left uncommitted.
2. **Never stage blindly:**
   - **FORBIDDEN:** `git add .` or `git add -A`.
   - **REQUIRED:** Stage **only** the exact files belonging to your track (`git add path/a path/b`). Leave other tracks' uncommitted work untouched.
3. **Google Drive (`G:\Drive của tôi\...`) file-lock safety:**
   - Never fire two parallel `edit_file` calls at the **same file**. Sequence edits per file.
   - Never overwrite files from stale in-memory copies; always re-read before editing.
4. **After every push (or API/env contract change):**
   - Append a 2–3 line entry at the top of the **Handoff Log** in [AGENT_SYNC.md](AGENT_SYNC.md) (date, track, commit hash, touched files, key contract notes).

---

## 2. File Ownership Map (4 Tracks)

| Track | Scope | Primary Owned Files |
| :--- | :--- | :--- |
| **Track A — Reading, Live Room & GAS** (`06a27512`) | Reading Practice, Copy Passage, Live Reading Room (drawing/laser), Tasks, Anti-cheat, Google Sheet auto-sync & AI training tabs | `js/reading_practice.js`, `js/live_room.js`, `js/tasks.js`, `sync/google_apps_script.gs` |
| **Track B — Speaking 3D Pro & Live Audio** (`be863234`) | 3D Examiner Studio V3, Veo 3.1 examiner videos, Gemini Live Native Audio WebSocket, IELTS VAD, anti-echo mic DSP | `js/speaking_vad_engine.js`, `js/speaking_gemini_live.js`, `js/speaking_examiner_cinema.js`, `functions/api/examiner-turn.js`, `functions/api/gemini-live-token.js` |
| **Track C — RBAC, Class Isolation & History** (`db6cdfbf`) | 2-class OOP `AccessPolicy`, Teacher Studio class scoping, Attempt History across 4 skills, Per-Class API Key Isolation, Speaking Part 2 & Full Test data | `js/core/*`, `js/teacher_studio.js`, `functions/api/transcribe.js`, `data/speaking_part13_data.js`, `AGENTS.md`, `AGENT_SYNC.md` |
| **Track D — Grading Engine V2** (`a046d3d7`) | Unified Writing T1/T2 + Speaking rubric/calibration, Dual-Judge (Groq + Gemini), Prosody DSP, Speaking pronunciation adapters, `IELTS_GRADING_SYSTEM/` lab | `functions/api/grade-ielts.js`, `functions/api/_calibration_anchors.js`, `functions/api/_speaking_adapters.js`, `js/ielts_grader.js`, `js/speaking_prosody_dsp.js`, `IELTS_GRADING_SYSTEM/*` |

**Shared Hot Files (coordinate via `AGENT_SYNC.md` before editing):**
`index.html`, `js/app.js`, `js/speaking_studio.js`, `js/writing_studio.js`, `functions/api/health.js`.

---

## 3. Non-Negotiable Architecture Contracts

### A. Per-Class RBAC (`AccessPolicy`)
- **Class 1 (`lop_thay_man`, 8 HV):** Full proprietary curriculum (vocab, Reading Tasks, Mindmap/Flow/Story, all 4 skills).
- **Class 2 (`lop_gv2`, 5 HV):**
  - Proprietary vocab & Mindmap/Flow/Story MUST remain strictly hidden/unloaded (1 demo vocab + `MY LIST` + self-generated 3-step tasks).
  - Teacher Studio (`giaovien2`) sees only Class 2 students & Practice-only tasks.
  - Shared 13-student leaderboard remains visible to both classes.
  - Full Attempt History Review in Overview must remain intact for all 4 skills (`Reading`, `Listening`, `Writing`, `Speaking`).

### B. Equal AI Quality + Strict Per-Class API Key Isolation
- **Equal AI quality:** Class 1 and Class 2 receive **100% identical** grading rubrics, Dual-Judge behavior, calibration, STT, and Speaking features. Never degrade Class 2 AI quality.
- **Strict key isolation:**
  - Every frontend call to `/api/*` MUST include `classId` from `window.AccessPolicy?.getClassId?.()` (with user-session fallback).
  - Every backend Cloudflare Function MUST route `isClass2Request(classId)` (`lop_gv2` | `class2`) using the `_CLASS2` env suffix convention:
    - Class 1: `GROQ_API_KEY` / `GROQ_API_KEYS`, `GEMINI_API_KEY` / `GEMINI_API_KEYS` *(future: `AZURE_SPEECH_KEY`, `HF_TOKEN`)*.
    - Class 2: `GROQ_API_KEY_CLASS2` / `GROQ_API_KEYS_CLASS2`, `GEMINI_API_KEY_CLASS2` / `GEMINI_API_KEYS_CLASS2` *(future: `AZURE_SPEECH_KEY_CLASS2`, `HF_TOKEN_CLASS2`)*.
  - **Zero cross-class leak:** Once ANY `*_CLASS2` key (or `STRICT_CLASS2_KEYS=1`) is configured, `lop_gv2` requests MUST NEVER fall back to Class 1 keys — including on HTTP `429` or inside Dual-Judge.
  - **Zero-downtime default:** Only allow fallback to default keys when ZERO `*_CLASS2` keys exist and `STRICT_CLASS2_KEYS !== '1'`.
  - Keep `keyPool: 'class1' | 'class2'` in `/api/grade-ielts` and `class1` / `class2.isolated` in `/api/health`.

### C. Secrets & Security
- Never hardcode any API key in frontend JS or committed backend files.
- Local benchmark `.env` files (e.g. `IELTS_GRADING_SYSTEM/.env`) MUST remain gitignored and strictly local.
