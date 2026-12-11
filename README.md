# Farmer AI — Bilingual AI Farmer Voice Advisor & Smart Farming Platform

Full-stack **Node.js + Express** web application implementing the **Farmer AI — Botanical Intelligence** design system (`farmer_ai_design_system.md`), the four Stitch UI workspaces, and the complete **AI Farmer Voice Advisor Project Specification** (`AI_Farmer_Voice_Advisor_Project_Specification.pdf`). 

## Key Capabilities

- **Urdu-First & English Bilingual UI (`اردو | EN`)**: Complete right-to-left (RTL) Urdu interface and left-to-right (LTR) English support with centralized localization (`public/js/i18n.js`). Switching languages preserves active voice transcripts, chat drafts, uploaded photos, and multi-step diagnosis progress.
- **Theme-Adapted Farmer AI Logo (`scripts/process-logo.ps1`)**: Processes `logo-option-6.png` into transparent dark-theme (`logo-emblem-dark.png`, `logo-full-dark.png`) and light-theme (`logo-emblem-light.png`, `logo-full-light.png`) botanical medallions plus `favicon.png`, automatically adapting when toggling Dark / Light mode.
- **Interactive Multi-Step Crop Diagnosis (`/diagnostics`)**:
  1. Validated crop image upload (`JPG`, `PNG`, `WEBP` with magic-byte validation and executable file rejection).
  2. Basic crop, affected part, growth stage, and optional district context.
  3. Preliminary visual observations (without claiming unsupported certainty) + context-aware Urdu/English follow-up questions with quick-choice chips, voice answers, *Skip*, and *I don't know*.
  4. Combined evidence synthesis & safety-validated advisory report separating Visual Observations, Possible Causes, Reasoning, Uncertainty & Limitations, Safe Next Steps, Precautions, What to Monitor, and Expert Escalation.
- **Live Voice & Chat Advisor (`/voice`)**: Animated voice orb, live microphone capture (`SpeechRecognition` + `MediaRecorder` + `POST /api/voice/transcribe`), **editable speech transcript confirmation** prior to submission, grounded agricultural Q&A (`POST /api/chat`), and honest Urdu/English TTS playback.
- **Smart Farming Overview Dashboard (`/overview`)**: Multi-field telemetry switcher (`Wheat Field A-1`, `Cotton Block B-2`, `Basmati Paddy C-3`), 7-day regional weather forecast, dynamic pentagon radar SVG, farm KPIs, and saved reports with strict per-user ownership checks.
- **Verified Advisory Library (`/library`) & Governance (`/admin`)**: Curated Pakistan/Punjab agricultural extension guides (AARI, PARC, CCRI, Punjab Extension), Agricultural Expert case review portal, and Admin metrics/knowledge console.

## Quick Start

```powershell
npm install
npm start
```

The server listens on `http://localhost:3000` (configurable via `.env`, see `.env.example`).

## Demo Roles (1-Click Switcher in Top-Right Account Menu)

| Role | Identifier | Password | Capabilities |
| :--- | :--- | :--- | :--- |
| **Farmer** | `0300-4128901` | `farmer123` | Full voice/chat/image diagnosis, saved reports, expert referral |
| **Agri Expert** | `expert@farmerai.pk` | `expert123` | Review referred farmer cases & attach verified agronomic notes |
| **Administrator** | `admin@farmerai.pk` | `admin123` | Usage metrics, feedback scores, audit logs & approved knowledge publishing |
| **Guest Farmer** | *(No login)* | — | Immediate voice, chat, and crop diagnosis without registration |
