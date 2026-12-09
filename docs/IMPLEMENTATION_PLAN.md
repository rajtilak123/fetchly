# Implementation Plan — Fetchly

**Tagline:** *"Lost. Found. Reconnected."*  
**Target Team:** Solo Developer  
**Prerequisite:** Approval of revised Phase 1 documentation.  
**Version:** 1.0 (Phase 1 Documentation)  

---

## Roadmap Overview

The implementation is sequenced into **8 incremental phases** so that each layer is testable before the next depends on it.

```mermaid
flowchart LR
    P1[Phase 1: Project Setup & Core Config] --> P2[Phase 2: Supabase Schema, RLS & Auth]
    P2 --> P3[Phase 3: Crypto, Validators & Storage Uploads]
    P3 --> P4[Phase 4: Items CRUD & Detective Agent]
    P4 --> P5[Phase 5: Verification Agent & Security Flow]
    P5 --> P6[Phase 6: Recovery Agent & Notifications]
    P6 --> P7[Phase 7: Frontend UI & Dashboard]
    P7 --> P8[Phase 8: Testing, Hardening & Deployment]
```

---

## Phase 1: Project Scaffolding & Core Configuration
- **Objective:** Initialize the Next.js App Router + TypeScript + Tailwind + shadcn/ui + Vitest foundation.
- **Dependencies:** None.
- **Tasks:**
  1. Initialize Next.js (App Router, TypeScript, Tailwind CSS) and configure `next.config.ts` (security headers + standard Vercel Next.js build), `tsconfig.json`, and `vitest.config.ts`.
  2. Install core packages: `@supabase/supabase-js`, `@supabase/ssr`, `@google/genai`, `zod`, `lucide-react`, `server-only`, and dev dependencies (`vitest`, `@vitejs/plugin-react`).
  3. Initialize shadcn/ui components (`button`, `card`, `input`, `textarea`, `select`, `badge`, `dialog`, `tabs`, `toast/sonner`, `alert`).
  4. Create `.env.example`, `src/lib/env.ts` (server-side env validation), and `GET /api/health` (Node.js runtime).
- **Files to Create:** `package.json`, `next.config.ts`, `vitest.config.ts`, `.env.example`, `src/lib/env.ts`, `src/app/api/health/route.ts`.
- **Expected Outcome:** App boots locally (`npm run dev`), `GET /api/health` returns `200 OK`, Vitest runs a smoke test.
- **Testing Requirements:** Smoke test on `/api/health` and `env.ts` validation.
- **Completion Checklist:**
  - [ ] TypeScript compiles cleanly (`npx tsc --noEmit`).
  - [ ] Health endpoint returns `{ status: "ok" }`.
  - [ ] `.env.local` gitignored.

---

## Phase 2: Supabase Schema, RLS & Authentication
- **Objective:** Provision database schema, storage bucket, RLS policies, and working user authentication.
- **Dependencies:** Phase 1.
- **Tasks:**
  1. Create SQL migration file `supabase/migrations/001_initial_schema.sql` containing all 8 tables (with `item_private_details.private_notes_encrypted NOT NULL` and `verification_sessions` attempt lease columns + `CHECK (attempts_used <= max_attempts)`), indexes, triggers (`trg_items_require_found_private_details`, `trg_private_details_protect_found`), `create_item_with_private_details`, `claim_verification_attempt`, and `finalize_verification_attempt` RPCs, and RLS policies from [DATABASE_SCHEMA.md](file:///c:/Users/Tilak/Desktop/PROMPT%20WARS/docs/DATABASE_SCHEMA.md).
  2. Create private Storage bucket `item-images` and storage policies.
  3. Implement Supabase SSR clients (`client.ts`, `server.ts`, `admin.ts`) and `src/middleware.ts` session guard.
  4. Implement `GET /api/me`, `PATCH /api/me`, `/auth/callback`, `/login`, and `/register`.
- **Files to Create:** `supabase/migrations/001_initial_schema.sql`, `src/lib/supabase/client.ts`, `src/lib/supabase/server.ts`, `src/lib/supabase/admin.ts`, `src/middleware.ts`, `src/app/api/me/route.ts`, `src/app/auth/callback/route.ts`, `src/app/(auth)/login/page.tsx`, `src/app/(auth)/register/page.tsx`.
- **Expected Outcome:** Users can sign up, sign in, stay authenticated across reloads, and fetch/update their profile.
- **Testing Requirements:** Unit/integration tests for `/api/me` returning `401` when unauthenticated and `200` when authenticated.
- **Completion Checklist:**
  - [ ] All 8 tables, deferred found-item integrity triggers, `create_item_with_private_details`, `claim_verification_attempt`, and `finalize_verification_attempt` RPCs, and RLS policies applied in Supabase.
  - [ ] `profiles` row auto-created on registration.
  - [ ] Private `item-images` bucket verified non-public.

---

## Phase 3: Cryptography, Zod Validators & Secure Image Uploads
- **Objective:** Build the security primitives and image upload pipeline before handling item reports or AI calls.
- **Dependencies:** Phase 2.
- **Tasks:**
  1. Implement `AES-256-GCM` encryption/decryption (`src/lib/crypto/encryption.ts`).
  2. Implement answer normalization, `scrypt` hashing, and constant-time comparison (`src/lib/crypto/verification-hash.ts`).
  3. Implement shared Zod schemas (`src/lib/validators/items.ts`, `verification.ts`, `recovery.ts`, `profile.ts`).
  4. Implement best-effort sliding-window rate limiter (`src/lib/rate-limit.ts`).
  5. Implement `POST /api/uploads` with 4 MB cap and magic-byte inspection.
- **Files to Create:** `src/lib/crypto/encryption.ts`, `src/lib/crypto/verification-hash.ts`, `src/lib/validators/*.ts`, `src/lib/rate-limit.ts`, `src/app/api/uploads/route.ts`.
- **Expected Outcome:** Valid JPEG/PNG/WebP images upload to private Storage; invalid files are rejected; encryption & hashing pass tests.
- **Testing Requirements:** `crypto.test.ts`, `validators.test.ts`, `uploads-api.test.ts`.
- **Completion Checklist:**
  - [ ] Magic-byte rejection verified for spoofed MIME types.
  - [ ] Zero plaintext secrets in crypto helper tests.

---

## Phase 4: Items CRUD, Deterministic Scoring & Detective Agent
- **Objective:** Enable atomic lost/found item reporting with immediate deterministic matching (`< 2 s`), decoupled Gemini image understanding on `/analyze`, and authorized image access.
- **Dependencies:** Phase 3.
- **Tasks:**
  1. Implement server-side Gemini wrapper (`src/lib/gemini/client.ts`) with `15 s` timeout (`AbortSignal.timeout(15000)`) and configurable bounded retries (`maxRetries = 1` with `500 ms` backoff on `429`/`503`; `maxRetries = 0` for optional Stage 2 advisory explanations).
  2. Implement deterministic matching engine (`src/lib/matching/scoring.ts`).
  3. Implement **Detective Agent** (`src/lib/agents/detective.ts`) with two decoupled entrypoints:
     - `runDeterministicMatching(itemId)`: SQL pre-filter, authoritative deterministic scoring (`0–100`), fallback explanation generation, match upsert, and `match_found` notifications (zero Gemini calls; runs inside `POST /api/items`).
     - `runDetectiveEnrichment(itemId, userId)`: Stage 1 Gemini Vision/text extraction (`<= 30.5 s`), re-running `runDeterministicMatching`, and optional Stage 2 top-5 advisory semantic similarity (`ai_semantic_rating`) & explanation generation (`<= 15 s`, `0` retries, skipped if `< 18 s` remains) so total execution stays `<= 46 s` inside Vercel `maxDuration = 60`.
  4. Implement item routes:
     - `POST /api/items`: requires `private_notes` on `found` items (optional on `lost`), encrypts with AES-256-GCM, persists atomically via `create_item_with_private_details` RPC, runs `runDeterministicMatching`, and returns `201 Created` (`ai_status: 'pending'`) without calling Gemini.
     - `GET/PATCH/DELETE /api/items/[id]` and `POST /api/items/[id]/analyze` (`export const runtime = 'nodejs'`, `export const maxDuration = 60`, graceful fallback to `ai_status = 'failed'`, `200 OK`).
     - `GET /api/items/[id]/image`: verifies server-side authorization **before** generating a 60s signed URL (`found` photos restricted to finder `item.user_id` or a verified owner with `recoveries.status IN ('initiated', 'handover_scheduled', 'handover_confirmed_by_owner', 'handover_confirmed_by_finder', 'completed')`; `'cancelled'` recoveries denied with `403`).
     - Match routes (`/api/matches`, `/api/matches/[id]`, `/api/matches/[id]/dismiss`).
- **Files to Create:** `src/lib/gemini/client.ts`, `src/lib/matching/scoring.ts`, `src/lib/agents/detective.ts`, `src/app/api/items/**`, `src/app/api/matches/**`.
- **Expected Outcome:** Submitting a lost or found item commits atomically and returns ranked deterministic matches in `< 2 s`; subsequent `/analyze` enriches attributes and explanations within `maxDuration = 60` (`<= 46 s` worst-case) with graceful fallback on Gemini failure.
- **Testing Requirements:** `matching-scoring.test.ts`, `ai-validation.test.ts`, `items-api.test.ts` (decoupled creation with zero Gemini calls + atomic rollback on private-details failure + `/analyze` duration guard/fallback), `authz.test.ts` (including found-image authorization across recovery statuses and `'cancelled'` denial).
- **Completion Checklist:**
  - [ ] `POST /api/items` executes zero Gemini calls and rolls back atomically if `item_private_details` insertion fails.
  - [ ] `POST /api/items/[id]/analyze` configures `maxDuration = 60`, enforces `<= 46 s` total AI budget, and falls back cleanly on malformed/timed-out Gemini JSON (`ai_status = 'failed'`, `200 OK`).
  - [ ] Found-item image signed URL allows finder and verified owners in permitted recovery statuses, and returns `403` for `'cancelled'` recoveries and unverified claimants.

---

## Phase 5: Verification Agent & Ownership Challenge API
- **Objective:** Implement AI question generation from encrypted private details and deterministic salted-hash verification.
- **Dependencies:** Phase 4.
- **Tasks:**
  1. Implement **Verification Agent** (`src/lib/agents/verification.ts`): decrypt finder-supplied private notes in memory, call Gemini for 3 concise questions strictly grounded in those private details + accepted variants, immediately hash via `scrypt`, persist `verification_sessions` + `verification_secrets`.
  2. Implement deterministic, concurrency-safe submission evaluation (`submitVerificationAnswers`) using `claim_verification_attempt` (single-flight attempt lease + atomic increment) and `finalize_verification_attempt` (terminal-state guard, `>= 2/3` pass rule, `max_attempts = 3` lockout, atomic `verification_sessions`/`matches` update, and idempotent `recoveries` creation).
  3. Implement `/api/matches/[id]/verify`, `/api/verifications/[id]`, and `/api/verifications/[id]/submit`.
- **Files to Create:** `src/lib/agents/verification.ts`, `src/app/api/matches/[id]/verify/route.ts`, `src/app/api/verifications/[id]/route.ts`, `src/app/api/verifications/[id]/submit/route.ts`.
- **Expected Outcome:** Claimants receive 3 relevant questions; wrong answers increment attempts atomically and lock after 3 failures; concurrent submissions cannot race on terminal state or duplicate recoveries; correct answers pass and unlock recovery.
- **Testing Requirements:** `verification-api.test.ts` covering pass, retry, concurrent attempt limit, simultaneous pass/fail race protection, terminal-state immutability, idempotent recovery creation, lockout, and zero secret leakage.
- **Completion Checklist:**
  - [ ] `verification_secrets` never queried or returned to client.
  - [ ] Failed verification never reveals which specific question failed.
  - [ ] Terminal states (`passed`, `locked`) and `recoveries` creation remain race-free under concurrent submissions.

---

## Phase 6: Recovery Agent & In-App Notifications
- **Objective:** Complete post-verification handover scheduling, dual confirmation, item recovery completion, and notifications.
- **Dependencies:** Phase 5.
- **Tasks:**
  1. Implement **Recovery Agent** (`src/lib/agents/recovery.ts`): post-verification notification dispatch (`notifyRecoveryInitialized` when `recovery_created = true`), schedule handover, confirm handover (owner/finder), cancel recovery, sync `items.status`.
  2. Implement `/api/recoveries`, `/api/recoveries/[id]`, `/api/notifications`, `/api/notifications/[id]`, and `/api/notifications/read-all`.
- **Files to Create:** `src/lib/agents/recovery.ts`, `src/app/api/recoveries/**`, `src/app/api/notifications/**`.
- **Expected Outcome:** Verified owner and finder can see counterpart contact details, schedule a meetup, confirm handover, and mark items `recovered`.
- **Testing Requirements:** `recovery-api.test.ts` covering all state transitions and counterpart-only contact reveal.
- **Completion Checklist:**
  - [ ] Contact info hidden prior to `recoveries` creation.
  - [ ] Both items transition to `recovered` only when both parties confirm.

---

## Phase 7: Frontend UI, Pages & User Dashboard
- **Objective:** Build a clean, responsive, intuitive UI using Tailwind CSS, shadcn/ui, and Lucide icons.
- **Dependencies:** Phase 6.
- **Tasks:**
  1. Build shared layout (`Navbar` with notification bell + unread badge, theme/branding for *"Fetchly — Lost. Found. Reconnected."*).
  2. Build Landing page (`/`).
  3. Build Lost & Found report forms (`/report/lost`, `/report/found`) with image dropzone, category selector, and private verification details field (required for `found` reports); after `POST /api/items` returns `201 Created`, redirect immediately to `/items/[id]`.
  4. Build Dashboard (`/dashboard`) with tabs: My Reports, Potential Matches (clearly badged as AI-assisted suggestions vs. verified matches), Active Recoveries, Notifications.
  5. Build Item Detail (`/items/[id]`) which displays saved item + deterministic matches immediately, triggers `POST /api/items/[id]/analyze` when `ai_status === 'pending'` with an inline `"Analyzing item photo & details with AI..."` loading state, displays AI status (`pending` / `completed` / `failed`), and provides a manual **"Retry AI Analysis"** button on failure; also build Match & Verification Flow (`/matches/[id]`) and Recovery Tracker (`/recoveries/[id]`).
- **Files to Create:** `src/components/**`, `src/app/page.tsx`, `src/app/dashboard/page.tsx`, `src/app/report/lost/page.tsx`, `src/app/report/found/page.tsx`, `src/app/items/[id]/page.tsx`, `src/app/matches/[id]/page.tsx`, `src/app/recoveries/[id]/page.tsx`.
- **Expected Outcome:** Complete end-to-end user journey usable smoothly in browser on desktop and mobile.
- **Testing Requirements:** Manual end-to-end walkthrough of both personas + client build verification.
- **Completion Checklist:**
  - [ ] No Gemini or secret keys in client components.
  - [ ] Loading, empty, and error states handled cleanly across all pages.

---

## Phase 8: End-to-End Verification, Hardening & Vercel Production Deployment
- **Objective:** Validate full system correctness, security posture, and deploy to **Vercel** (official production platform for final submission).
- **Dependencies:** Phase 7.
- **Tasks:**
  1. Run full Vitest suite, `tsc --noEmit`, ESLint, and production `npm run build`.
  2. Inspect build artifacts to confirm zero secret exposure.
  3. Execute full manual E2E scenario (Finder reports found item with private notes -> Owner reports lost item -> Immediate deterministic match -> `/analyze` enrichment -> Verification passes -> Recovery completes).
  4. Configure production environment variables in Vercel (including `NEXT_PUBLIC_APP_URL` set to the Vercel production domain), deploy via Git integration or `vercel --prod`, verify `GET /api/health` and live E2E flows on the **Vercel production URL**, and include the live Vercel production URL in final hackathon submission materials.
- **Files to Create:** `vercel.json` (optional if route `maxDuration = 60` exports are defined in route files), updated `README.md` with Vercel production URL.
- **Expected Outcome:** Production-ready Fetchly application deployed and verified on Vercel for PromptWars.
- **Testing Requirements:** 100% Vitest pass + production `npm run build` + Vercel production `/api/health` and E2E smoke test.
- **Completion Checklist:**
  - [ ] All tests passing after final edits (`npm test`).
  - [ ] `npm run build` and `npx tsc --noEmit` succeed cleanly.
  - [ ] Live **Vercel production URL** (`https://<project>.vercel.app`) verified end-to-end and ready for submission.
