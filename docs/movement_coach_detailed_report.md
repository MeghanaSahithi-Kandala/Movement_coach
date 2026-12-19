# Movement Coach — Detailed Project Report

> **AI-Powered Personalized Fitness, Movement Analysis & Rehabilitation Support Platform**  
> **Project Location:** `C:\Users\sahit\.gemini\antigravity\scratch\Movement_coach`  
> **Firebase Project:** `movement-coach-b7364`  
> **Local Server:** `http://localhost:3000/`

---

## 1. Executive Summary

**Movement Coach** is a privacy-first, multi-user web application that transforms standard phone or computer cameras into an intelligent movement coaching and recovery-support assistant. It performs **in-browser human pose estimation** using **MediaPipe PoseLandmarker**, automatically identifies upright exercise patterns, generates **label-only AI coaching feedback** through **Adaption Labs** (primary) and **Google Gemini** (secondary fallback), and isolates every user's history, analytics, optional health profile, and recovery plan inside **Firebase Authentication** and **Cloud Firestore** — **without uploading or saving original workout videos by default**.

---

## 2. Problem Statement

People practicing exercise or recovering from injuries face several practical gaps:

1. **Lack of accessible form feedback:** Most people exercising at home cannot afford continuous in-person coaching to spot movement mechanics (such as shallow knee bend, inward knee drift, or uneven symmetry).
2. **One-size-fits-all fitness apps:** Generic workout apps give identical advice to a healthy athlete and someone recovering from a fracture, surgery, or knee/wrist/hip/back limitation — creating unsafe recommendations.
3. **Privacy risks of video-based AI:** Uploading raw camera videos to cloud servers exposes sensitive personal footage and increases storage costs.
4. **Disconnected recovery tracking:** Patients following physiotherapist-prescribed exercises lack a simple tool that enforces their recorded restrictions, tracks gradual adherence, and captures post-exercise discomfort safely.
5. **Fragile, unverified AI outputs:** Raw LLM responses often hallucinate medical claims or return unstructured text instead of safe, actionable coaching cues.
6. **Multi-user isolation gaps:** Browser-only `localStorage` prototypes cannot separate individual accounts, sync across devices, or enforce owner-only access controls.

---

## 3. Our Solution

Movement Coach solves these problems through six integrated pillars:

| Pillar | How It Solves the Problem |
| --- | --- |
| **1. Browser-Local Pose Processing** | Runs **MediaPipe PoseLandmarker** (`@mediapipe/tasks-vision`) directly inside the browser using local WASM binaries. Raw camera frames and uploaded MP4/MOV/M4V/WebM videos **never leave the device**. |
| **2. Temporal Automatic Exercise Identification** | Extracts 33-landmark biomechanical features (knee/hip flexion, torso lean, symmetry, vertical hip/ankle range, alternating stride) across consecutive frames with majority-vote stabilization and a **horizontal/floor posture gate** to prevent false positives (e.g., push-ups being flagged as Jump Landing). |
| **3. Label-Only Dual AI Coaching Chain** | Sends **only** short movement observation labels (`string[]`, never video or health info) through `/api/coaching-feedback` to **Adaption Labs (`qwen4-35b-a3b`)** → **Gemini (`gemini-flash-lite-latest`)** → **reviewed local fallback**, validating strict `{ summary, tip, exercise }` JSON. |
| **4. Medical-Aware Personalization & Recovery Plan** | Provides an optional, consent-based **Health Profile** and **My Recovery Plan** where recorded restrictions, medical clearance status, and doctor/physiotherapist instructions act as strict constraints that flag unsafe movements and never get overridden. |
| **5. Post-Exercise Discomfort & Red-Flag Safety Checks** | Captures optional discomfort level (`none` / `mild` / `moderate` / `severe`) and concerning symptoms (sharp pain, numbness/tingling, sudden weakness, swelling, dizziness) with clear stop, medical-assessment, and emergency guidance. |
| **6. Multi-User Auth, Firestore Isolation & Analytics** | Uses **Firebase Authentication** (Email/Password, reset, persistent sessions) and **Cloud Firestore** (`users/{uid}` and `users/{uid}/sessions/{sessionId}`) enforced by owner-only security rules (`request.auth.uid == userId`), powering personalized Recharts dashboards from real user data. |

---

## 4. System Architecture & Data Flow

```mermaid
flowchart TD
    A["Camera / Uploaded Video / Sample Clip"] --> B["Local Browser Processing<br/>MediaPipe PoseLandmarker (33 Landmarks)"]
    B --> C["Pose Quality Filter<br/>Confidence >= 60%, Lower-Body Visibility"]
    C --> D["Feature Extraction & Temporal Classifier<br/>(exerciseClassifier.ts)"]
    D --> E{"Horizontal / Floor Gate"}
    E -->|"torsoLean >= 48° or hipAboveAnkle < 0.08"| F["General Movement<br/>(e.g., Push-Up / Plank)"]
    E -->|"Upright"| G["Squat / Lunge / Jump Landing / Running"]
    C --> H["Movement Analysis<br/>(poseLandmarker.ts)"]
    H --> I["Observation Labels Only<br/>(e.g., soft_knee_bend, knees_aligned)"]
    I --> J["/api/coaching-feedback Proxy<br/>(vite.config.ts)"]
    J --> K["Primary: Adaption Labs<br/>qwen4-35b-a3b"]
    K -.->|"Fallback on failure"| L["Secondary: Gemini API<br/>gemini-flash-lite-latest"]
    L -.->|"Fallback on failure"| M["Reviewed Local Fallback<br/>(adaptationExamples.json)"]
    K & L & M --> N["Validated JSON<br/>{ summary, tip, exercise }"]
    D & H & N --> O["Personal Safety & Discomfort Check<br/>(healthPersonalization.ts)"]
    O --> P["Firebase Firestore<br/>users/{uid}/sessions/{sessionId}<br/>(NO raw video stored)"]
    P --> Q["Personalized Dashboard & Analytics<br/>(Recharts)"]
```

### Privacy Guarantee
- **Camera & uploaded video:** Processed exclusively in browser memory; ephemeral `blob:` URLs are stripped before saving to Firestore or `localStorage`.
- **AI coaching requests:** Payload is capped at `<= 16 KB` and filtered to at most 12 alphanumeric/underscore observation labels (`^[a-z0-9_]{1,64}$`).
- **Health profile & recovery plan:** Stored strictly under `users/{uid}` in Firestore and **never** transmitted to Adaption Labs, Gemini, or any third-party AI service.
- **Credentials:** API keys (`ADAPTION_API_KEY`, `GEMINI_API_KEY`) live server-side in `.env` (excluded by `.gitignore`) and are never exposed in frontend code.

---

## 5. Complete Technology Stack

### Frontend
| Technology | Version / Role |
| --- | --- |
| **React** | `19.0.1` — UI library and hooks architecture |
| **TypeScript** | `^7.0.2` — Static type checking (`tsc --noEmit`) |
| **Vite** | `8.4.2` — Dev server, HMR, build bundler, and `/api/coaching-feedback` middleware |
| **Tailwind CSS** | `^4.3.3` (`@tailwindcss/vite`) — Responsive utility styling |
| **lucide-react** | `^0.546.0` — UI icons |
| **recharts** | `2.15.4` — Dashboard charts (bar, donut/pie, line) |
| **Google Fonts** | `Outfit` (display), `Plus Jakarta Sans` (body), `JetBrains Mono` (metrics/codes) |

### Computer Vision & Biomechanics
| Technology | Role |
| --- | --- |
| **`@mediapipe/tasks-vision`** | `^1.3.0` — Single-person `PoseLandmarker` (`runningMode: 'VIDEO'`, `numPoses: 1`, GPU with CPU fallback) |
| **Local WASM Runtime** | Served from `public/mediapipe/wasm/` (`vision_wasm_internal.*`, `vision_wasm_module_internal.*`) |
| **Pose Model** | `pose_landmarker_lite/float16/1/pose_landmarker_lite.task` |
| **Camera Stability Monitor** | Custom pixel-difference frame steadiness tracker (`src/utils/stabilityMonitor.ts`) |

### AI & Coaching
| Service | Model / Role |
| --- | --- |
| **Adaption Labs** (Primary) | `qwen4-35b-a3b` via `https://api.prod.adaptionlabs.ai/api/v1/responses` (label-only JSON coaching) |
| **Google Gemini API** (Secondary) | `gemini-flash-lite-latest` (`gemini-3.5-flash-lite`) via `generativelanguage.googleapis.com/v1beta` |
| **Adaption Training Artifacts** | 12 curated examples (`src/data/adaptationExamples.json`), `data/adaption_train.csv`, `adaption_train.jsonl`, `adaption_holdout.jsonl`, prior AutoScientist experiment (`Qwen/Qwen3.5-2B`, `docs/adaption_training_results.md`) |

### Backend, Auth & Database
| Service | Role |
| --- | --- |
| **Firebase Authentication** | Email/password signup, login, logout, password reset, `browserLocalPersistence` |
| **Cloud Firestore** | `(default)` database in `nam5` (United States), production mode |
| **Security Rules** | `firestore.rules` — strict `request.auth != null && request.auth.uid == userId` ownership checks with deny-all fallback |
| **`dotenv`** | `^17.2.3` — Loads server-side secrets from `.env` |

### Dev & Tooling
- **npm** (`--legacy-peer-deps` required due to `vite@8.x` / `esbuild` peer constraint)
- **Git / GitHub** (`https://github.com/MeghanaSahithi-Kandala/Movement_coach`)
- **PDF Documentation** (`docs/Movement_Coach_Complete_Guide.pdf`)

---

## 6. Database Schema (Firestore)

```text
users/{uid}
├── uid: string
├── displayName: string
├── email: string
├── createdAt: string (ISO)
├── updatedAt: string (ISO)
├── migratedLocalSessions?: boolean
├── healthProfile?: {
│     consentGiven, consentTimestamp, age, heightCm, weightKg,
│     categories[], affectedBodyPart, affectedSide,
│     injuryOrSurgeryDate, recoveryStage, mobilityLimitations,
│     medicalClearanceStatus, approvedMovements[],
│     restrictedMovements[], professionalInstructions, updatedAt
│   }
├── recoveryPlan?: {
│     exercises[{ id, title, movementId?, prescribedReps?, prescribedDuration?, notes?, completedCount, lastCompletedAt? }],
│     permittedMovements[], restrictedMovements[],
│     professionalInstructions, updatedAt
│   }
└── sessions/{sessionId}
    ├── id, uid, movementId, exerciseName
    ├── source ('camera' | 'upload' | 'sample')
    ├── selectionMode ('auto' | 'manual')
    ├── detectedExercise { movementId, exerciseName, confidencePercent, status, movementStatus, message, framesEvaluated, estimatedReps? }
    ├── repetitions?, completionStatus ('completed' | 'incomplete')
    ├── createdAt, durationSec, stabilityPercent, cameraSteadinessLabel
    ├── poseAnalysis { avgConfidencePercent, clearFramesUsed, ignoredLowConfidenceFrames, kneeBendCheck, inwardKneeCheck, observationLabels, summary }
    ├── coachingFeedback { source ('model' | 'fallback'), modelName?, fallbackReason?, observationsSent[], response { summary, tip, exercise } }
    ├── discomfortReport? { level, symptoms[], notes?, reportedAt }
    ├── cueStatuses: Record<string, 'unchecked' | 'solid' | 'focus'>
    └── notes: string
```

*(Note: No raw video files, video blobs, or full landmark sequences are stored in Firestore.)*

---

## 7. Project File Map

| Path | Responsibility |
| --- | --- |
| `src/App.tsx` | Root shell, `AuthProvider`, route protection, navigation, UID-scoped Firestore sync, health/recovery state |
| `src/lib/firebase.ts` | Conditional Firebase initialization reading `VITE_FIREBASE_*` env vars |
| `src/contexts/AuthContext.tsx` | Signup, login, logout, password reset, persistent auth, profile management |
| `src/services/firestoreSessions.ts` | Owner-scoped session CRUD + non-destructive `localStorage` migration |
| `src/services/firestoreHealth.ts` | Owner-scoped `healthProfile` & `recoveryPlan` persistence |
| `src/utils/poseLandmarker.ts` | MediaPipe setup, skeleton drawing, quality filtering, jump-landing analysis, uploaded video frame processing |
| `src/utils/exerciseClassifier.ts` | 33-landmark feature extraction, horizontal posture gate, rule-based temporal classifier, majority-vote stabilizer |
| `src/utils/healthPersonalization.ts` | Restriction engine (`assessMovementSafety`), discomfort triage (`evaluateDiscomfortSafety`), condition categories |
| `src/utils/adaptionCoaching.ts` | Label-only `/api/coaching-feedback` client + reviewed fallback matching |
| `src/utils/coachingSchema.ts` | Strict `{ summary, tip, exercise }` JSON parser/validator |
| `src/utils/stabilityMonitor.ts` | Real-time camera steadiness meter |
| `src/utils/sessionStorage.ts` | Legacy/local-preview storage (`strideform_sessions_v1`) |
| `src/components/AuthView.tsx` | Login, signup, and password reset interface |
| `src/components/DashboardView.tsx` | Personalized KPIs, Recharts analytics, Health & Recovery card, recent feedback |
| `src/components/HealthProfileView.tsx` | Optional, consent-based health & recovery profile editor |
| `src/components/RecoveryPlanView.tsx` | **My Recovery Plan** prescribed exercise & constraint tracker |
| `src/components/MovementPickerView.tsx` | Live Camera / Upload / Sample chooser with safety badges |
| `src/components/CameraSetupView.tsx` | Live pose tracking, countdown capture, video upload, Auto-detect / Manual toggle |
| `src/components/CoachingReviewView.tsx` | Slow-mo replay, safety banner, observations, AI coaching card, discomfort check |
| `src/components/SessionsView.tsx` | User-scoped workout history showing MediaPipe-detected labels |
| `src/components/ProfileView.tsx` | Account details, UID display, local-session migration, logout |
| `vite.config.ts` | Vite config + `/api/coaching-feedback` middleware (Adaption → Gemini → fallback) |
| `firestore.rules` | Owner-only Firestore security rules |
| `.env` / `.env.example` | Local secrets (gitignored) and public template |

---

## 8. Key Engineering Fixes & Improvements Achieved

1. **Stored Actual MediaPipe Detection:** Updated `CameraSetupView.tsx` so Auto-detect mode always saves the movement actually classified by MediaPipe (including `general` when unclear) rather than falling back to the default `jump_landing`. Raw MediaPipe detections are also preserved without being overwritten in manual mode.
2. **Prevented Push-Up → Jump Landing Misclassification:** Added a horizontal/floor posture gate (`avgTorsoLeanDeg >= 48°` or `avgHipAboveAnkle < 0.08`) and tightened upright requirements in `exerciseClassifier.ts`, so floor exercises like push-ups/planks classify cleanly as **General Movement**.
3. **Resolved Adaption Labs Response Parsing & Model ID:** Updated `ADAPTION_MODEL` from the unavailable custom ID to the active `qwen4-35b-a3b`, and updated `extractResponseText()` in `vite.config.ts` to skip `reasoning` blocks and read `type: 'message'` JSON output.
4. **Verified Gemini Secondary Fallback:** Switched the Gemini endpoint to `gemini-flash-lite-latest` (`gemini-3.5-flash-lite`) after live testing showed `gemini-2.5-flash` returned `404` on this key.
5. **Fixed React Rules of Hooks Crash:** Moved `useCallback` hooks in `src/App.tsx` above early `authLoading` / `!user` returns, eliminating the blank-screen runtime error.
6. **Reset Route on Logout:** Cleared `activeSessionId` and reset `view` to `'dashboard'` on sign-out so newly logged-in users always land on their own Dashboard.
7. **Unified Branding:** Updated visible app branding across `App.tsx` and `AuthView.tsx` to **Movement Coach**.

---

## 9. Verification Summary

| Check | Result |
| --- | --- |
| TypeScript (`tsc --noEmit`) | **Passed (0 errors)** |
| Production Build (`vite build`) | **Passed** (`2080` modules, `dist/assets/index-*.js` & `.css`) |
| Firebase Auth & Per-User Isolation | **Passed** — Verified live with 2 accounts (`Alex One` vs `Jordan Two`), reload persistence, and `0` cross-user data leakage |
| Live App Rendering | **Passed** — `Dashboard`, `Health Profile`, `My Recovery Plan` rendered cleanly with **0 console errors** and **0 failed network requests** |
| Adaption Labs Live API | **Passed** — `POST /api/coaching-feedback` returned `"ok": true`, `"modelName": "qwen4-35b-a3b"` |
| Gemini Fallback Live API | **Passed** — `gemini-flash-lite-latest` returned HTTP `200 OK` with valid JSON |
| Security & Privacy | **Passed** — `.env` ignored by `.gitignore`, `firestore.rules` published on `movement-coach-b7364`, no raw video persisted |

---

## 10. Current Limitations & Future Roadmap

### Current Limitations
- **Upright-only rule classifier:** Automatic classification currently distinguishes **Squat**, **Lunge**, **Jump Landing**, and **Running**; horizontal exercises (like push-ups and planks) fall under **General Movement**.
- **No rehab document upload yet:** Firebase Storage is not enabled on `movement-coach-b7364`.
- **Uncommitted local changes:** The newest Firebase Auth, Dashboard, Health Profile, Recovery Plan, and classifier upgrades have not yet been pushed to GitHub.
- **Clinical disclaimer:** MediaPipe cannot diagnose fractures, measure pain, or confirm injury healing. It is a movement coaching and tracking tool only.

### Recommended Next Steps
1. **Add dedicated Push-Up & Plank detection** using elbow flexion angles (`11–13–15` / `12–14–16`) and horizontal body alignment with rep counting.
2. **Enable Firebase Storage** (with owner-only rules) for optional physiotherapist plan document uploads.
3. **Train a temporal ML classifier** (e.g., lightweight sequence model on explicitly consented, anonymized landmark features) to complement the rule-based classifier.
4. **Add automated unit tests** for `exerciseClassifier.ts`, `healthPersonalization.ts`, and `coachingSchema.ts`.
5. **Commit & push** the verified code changes to GitHub (keeping `.env` gitignored).
