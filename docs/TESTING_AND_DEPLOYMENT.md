# Testing and Deployment Guide — Fetchly

**Test Runner:** Vitest  
**Final Deployment Platform:** Vercel (Next.js App Router, Node.js runtime)  
**Version:** 1.0 (Phase 1 Documentation)  

---

## 1. Testing Strategy Overview

Fetchly uses **Vitest** across unit tests, Route Handler integration tests, matching engine tests, AI schema validation tests, and security/authorization tests. All external dependencies (Gemini API, Supabase client/admin) are mocked cleanly in automated Vitest runs so tests are fast, deterministic, and require zero live API spend.

```text
tests/
├── unit/
│   ├── validators.test.ts         (Zod schemas for items, matches, verification, recovery)
│   ├── crypto.test.ts             (AES-256-GCM round-trip, scrypt hashing, answer normalization)
│   ├── matching-scoring.test.ts   (Deterministic scoring weights & edge cases)
│   └── ai-validation.test.ts      (Gemini JSON parsing, malformed/partial payload fallback)
├── integration/
│   ├── items-api.test.ts          (POST/GET/PATCH/DELETE /api/items, atomic private details, /analyze)
│   ├── uploads-api.test.ts        (Magic-byte checks, 4MB limit, unauthorized access)
│   ├── verification-api.test.ts   (Split flow, scrypt check, atomic lease/finalization & race tests)
│   └── recovery-api.test.ts       (State transitions, idempotent recovery, dual confirmation, privacy)
└── security/
    └── authz.test.ts              (401 unauthenticated, 403 IDOR, found-image recovery status rules)
```

---

## 2. Unit Testing Strategy

- **Crypto (`src/lib/crypto/`):**
  - Verify `encryptPrivateNotes` -> `decryptPrivateNotes` round-trip with random IVs (same input produces different ciphertexts).
  - Verify tampering with ciphertext or authTag throws an error.
  - Verify `normalizeAnswer` strips punctuation, normalizes case/spaces (e.g., `"  Corgi! "` -> `"corgi"`).
  - Verify `hashAnswer` + `verifyAnswerHash` matches accepted variants and rejects wrong strings via `timingSafeEqual`.
- **Validators (`src/lib/validators/`):**
  - Reject invalid categories, empty titles, oversized `private_notes` (> 1000 chars), invalid UUID params, and disallowed recovery actions.

---

## 3. Matching Engine Test Cases (`matching-scoring.test.ts`)

| Test Case | Input Pair | Expected Behavior |
| :--- | :--- | :--- |
| **Exact Match** | Same category, same color, same brand, 3 overlapping features, same location, same day | `deterministic_score >= 90` |
| **Category Mismatch** | `electronics` vs `wallet_bag` | `category = 0`, low total score (`< 45`, excluded from matches) |
| **Partial Color / Cross-Color** | `black/silver` vs `black/grey` | Awards primary color points (`15`), skips secondary (`0`) |
| **Date Ordering Edge Case** | Found date is 10 days before Lost date | Date proximity = `0` (and SQL pre-filter excludes impossible windows > 2 days prior) |
| **Authoritative Deterministic Ranking** | Item A (`deterministic_score = 80`, `ai_semantic_rating = 'low'`) vs Item B (`deterministic_score = 70`, `ai_semantic_rating = 'high'`) | Item A strictly outranks Item B; Gemini rating never modifies `deterministic_score` |
| **AI Fallback** | Gemini unavailable (`ai_semantic_rating = null`) | `deterministic_score` and ranking are unaffected; fallback explanation generated |

---

## 4. AI Response Validation & Decoupled Matching Tests (`ai-validation.test.ts` & `items-api.test.ts`)

- **Decoupled Item Creation (`POST /api/items`):** Gemini client is asserted **not** to be called during `POST /api/items`; endpoint returns `201 Created` (`ai_status = 'pending'`) along with deterministic `matches_created` even when Gemini is mocked to hang or throw.
- **Valid JSON (`POST /api/items/[id]/analyze`):** Gemini returns valid `AiAttributes` JSON -> parsed and persisted with `ai_status = 'completed'` and updated matches.
- **Malformed JSON / Non-JSON Text (`POST /api/items/[id]/analyze`):** Gemini returns prose or truncated JSON -> caught safely, `ai_status = 'failed'`, deterministic matching still executes (`200 OK`).
- **Schema Violation (`POST /api/items/[id]/analyze`):** Gemini returns `confidence: 1.8` or unknown `category: "spaceship"` -> rejected by Zod, `ai_status = 'failed'`.
- **Timeout / 429 Error & Duration Budget (`POST /api/items/[id]/analyze`):** Mocked `AbortError` or `429` -> Stage 1 retries once (`<= 30.5 s`), then falls back cleanly without returning `500` or deleting existing deterministic matches; Stage 2 advisory explanation uses 0 retries and is skipped if `< 18 s` remains in the `60 s` budget (`<= 46 s` total worst-case).
- **Verification Question Guard:** If Gemini returns fewer than 3 questions or empty `accepted_answers`, Verification Agent aborts cleanly (`503 AI_UNAVAILABLE`) without writing partial rows to `verification_sessions`.

---

## 5. API Integration, Auth & Security Testing

- **Authentication (`401`):** Calling every `/api/*` route (except `/api/health`) without a user session returns `401 UNAUTHORIZED`.
- **Cross-User IDOR (`403`):** User B cannot `PATCH /api/items/[A]`, `DELETE /api/items/[A]`, `GET /api/items/[A_found]/image`, `POST /api/matches/[B_not_owner]/verify`, or `PATCH /api/recoveries/[not_participant]`.
- **Image Upload Security (`uploads-api.test.ts`):**
  - Rejects `.exe` renamed to `.jpg` (magic-byte mismatch).
  - Rejects files `> 4 MB`.
  - Rejects `POST /api/items` if `image_path` belongs to another `user_id`.
- **Verification Separation, Lockout, Concurrency & Secret Isolation (`verification-api.test.ts`):**
  - `POST /api/matches/[id]/verify` only generates (or resumes existing `'pending'`) questions and hashes accepted answers into `verification_secrets`; it never accepts answers. Calling it while a `'pending'` session exists returns the existing session without invoking Gemini.
  - `POST /api/verifications/[id]/submit` only evaluates answers via `scrypt` + `timingSafeEqual`; Gemini client is asserted **not** to be called, and verification passes (`>= 2/3`) or fails deterministically even when Gemini is mocked to throw.
  - `GET /api/verifications/[id]` response JSON never contains `answer_hashes`, `salt`, or `private_notes`.
  - Submitting wrong answers 3 times sets `status = 'locked'`, `matches.status = 'rejected'`, and rejects a 4th attempt with `409 CONFLICT`.
  - **Concurrent Submissions & Race Protection (`verification-api.test.ts` & `recovery-api.test.ts`):**
    - **Last-Slot Concurrent Submissions:** Firing two parallel `POST /api/verifications/[id]/submit` requests when `attempts_used = 2` (1 slot left) results in only 1 request claiming the slot via `claim_verification_attempt` and the second receiving `409 CONFLICT` (`attempts_used` never exceeds `3`).
    - **Simultaneous Overlapping Submissions (Pass + Fail):** Firing simultaneous passing and failing `POST /api/verifications/[id]/submit` requests on a `'pending'` session (`attempts_used = 1`) serializes via the single-flight attempt lease (`attempt_lock_token` / `attempt_locked_until`): the second overlapping request immediately receives `409 CONFLICT`, and the failing submission cannot overwrite or race ahead of a passing submission.
    - **Terminal-State Immutability:** Calling `finalize_verification_attempt` or `POST /api/verifications/[id]/submit` against an already `'passed'` or `'locked'` session (including a stale failed finalization) returns `conflict = true` / `409 CONFLICT` and never overwrites `verification_sessions.status` or `matches.status` (`'verified'` remains `'verified'`; `'rejected'` remains `'rejected'`).
    - **Idempotent / Duplicate Recovery Prevention:** Simultaneous or repeated passing finalizations for the same `match_id` (`ON CONFLICT (match_id) DO NOTHING` inside `finalize_verification_attempt`) result in exactly **1** `recoveries` row, `recovery_created = false` on any duplicate call, and zero duplicate `verification_passed` notifications.
  - **Found-Item Validation & Atomic Integrity:**
    - `POST /api/items` with `type = 'found'` rejects missing or whitespace-only `private_notes` (`400 VALIDATION_ERROR`).
    - Simulated failure in `create_item_with_private_details` / `item_private_details` leaves zero orphaned `found` item rows in `items`; database constraint triggers reject `found` items with missing/null `private_notes_encrypted`.
    - `POST /api/items` with `type = 'lost'` and no `private_notes` succeeds without requiring an `item_private_details` row.
  - **Found-Image Authorization (`GET /api/items/[id]/image`):**
    - Finder (`item.user_id === user.id`) always receives `200 OK` with a 60-second signed URL.
    - Verified owner (`recoveries.owner_user_id === user.id`) receives `200 OK` with a 60-second signed URL when `recoveries.status` is `'initiated'`, `'handover_scheduled'`, `'handover_confirmed_by_owner'`, `'handover_confirmed_by_finder'`, or `'completed'`.
    - Cancelled recovery (`recoveries.status === 'cancelled'`) strictly returns `403 FORBIDDEN` and never invokes `createSignedUrl`.
    - Unverified claimants (no recovery, or `'pending'`/`'locked'` verification) receive `403 FORBIDDEN` without invoking `createSignedUrl`.
- **Recovery Dual Confirmation:**
  - Owner confirms -> `handover_confirmed_by_owner`.
  - Finder confirms -> `completed`, both items updated to `recovered`.

---

## 6. Error Scenarios Covered

| Scenario | Expected System Behavior |
| :--- | :--- |
| Gemini API outage during/after item report | `POST /api/items` succeeds immediately (`< 2 s`, `ai_status = 'pending'`) with deterministic matches; subsequent `POST /api/items/[id]/analyze` sets `ai_status = 'failed'`, keeps deterministic matches intact, returns `200 OK`, and UI shows *"AI analysis unavailable — showing deterministic matches"* with a *"Retry AI Analysis"* button. |
| Private-details DB insertion fails on found item | `create_item_with_private_details` RPC & deferred constraint triggers roll back the transaction cleanly; zero incomplete `found` items persist (`500 INTERNAL_ERROR`). |
| Gemini API outage during new verification start | `POST /api/matches/[id]/verify` (when no `'pending'` session exists) returns `503 AI_UNAVAILABLE` without writing partial state or leaking `private_notes` / public-field fallback questions; existing `'pending'` sessions still resume and `POST /api/verifications/[id]/submit` continues verifying deterministically without Gemini. |
| Invalid `DATA_ENCRYPTION_KEY` length on boot | Server crypto module throws explicit startup configuration error. |
| Claimant clicks verify twice concurrently | Returns existing `'pending'` `verification_session` instead of creating duplicate challenges. |
| Concurrent or overlapping verification submissions | `claim_verification_attempt` single-flight lease rejects overlapping calls with `409 CONFLICT`; `finalize_verification_attempt` guards terminal `'passed'`/`'locked'` states and creates at most one `recoveries` row (`ON CONFLICT (match_id) DO NOTHING`). |
| User attempts to delete item in active recovery | Returns `409 CONFLICT` with message explaining recovery must be cancelled or completed first. |

---

## 7. Environment Variables

| Variable | Visibility | Required | Description |
| :--- | :--- | :--- | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | Public | Yes | Supabase project URL. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public | Yes | Supabase anonymous/public key (protected by RLS). |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server-only** | Yes | Supabase service-role key for trusted Route Handlers. |
| `GEMINI_API_KEY` | **Server-only** | Yes | Google Gemini API key. |
| `GEMINI_MODEL` | **Server-only** | No | Default: `gemini-2.5-flash`. |
| `DATA_ENCRYPTION_KEY` | **Server-only** | Yes | 64-character hex string (32 bytes) for AES-256-GCM. |
| `NEXT_PUBLIC_APP_URL` | Public | Yes | Canonical base URL (e.g., `http://localhost:3000` locally, or the Vercel production URL `https://<project>.vercel.app`). |

---

## 8. Deployment Preparation & Vercel Configuration

> [!IMPORTANT]
> **Final Deployment Target:** **Vercel** is the confirmed final deployment platform for the PromptWars hackathon. Final submission deliverables must reference the live **Vercel production URL**.

### Vercel Architecture & Function Requirements
1. **Node.js Runtime Only (No Edge Runtime):** All Route Handlers export `export const runtime = 'nodejs'`, because `node:crypto` (`scryptSync`, `AES-256-GCM`, `timingSafeEqual`) and `@google/genai` require Node.js APIs.
2. **Function Duration Configuration (`maxDuration = 60`):**
   - `src/app/api/items/[id]/analyze/route.ts` and `src/app/api/matches/[id]/verify/route.ts` export `export const maxDuration = 60` (compatible with both Vercel Hobby and Pro plans; Fluid Compute enabled in Vercel project settings provides additional headroom).
   - `POST /api/items/[id]/analyze` enforces an internal `<= 46 s` Gemini budget (`15 s` + max 1 retry = `<= 30.5 s` for Stage 1 extraction; `15 s` + 0 retries = `<= 15 s` for optional Stage 2 advisory explanation, skipped if `< 18 s` remains) so it finishes safely before the `60 s` limit.
3. **Standard Next.js App Router Build:** Uses standard `next build` / Vercel Next.js framework preset (no Docker container or `output: 'standalone'` required).
4. **Health Check Endpoint:** `GET /api/health` verifies live deployment readiness on the Vercel production URL.
5. **No External Cache / Sidecar Dependencies:** State lives strictly in Supabase PostgreSQL and Supabase Storage (no Redis, Pinecone, or external workers).

### Vercel Deployment & Submission Steps
1. Apply `supabase/migrations/001_initial_schema.sql` (all 8 tables, `create_item_with_private_details`, `claim_verification_attempt`, and `finalize_verification_attempt` RPCs, deferred found-item integrity triggers, RLS policies) and create private Storage bucket `item-images` in Supabase.
2. Add all required environment variables in **Vercel Project Settings -> Environment Variables** (Production & Preview), setting `NEXT_PUBLIC_APP_URL` to the production Vercel URL and configuring Supabase Auth Redirect URLs for `https://<project>.vercel.app/auth/callback`.
3. Deploy via Vercel Git integration or `vercel --prod`.
4. Verify `GET https://<project>.vercel.app/api/health` returns `200 OK` and execute a live E2E walkthrough on the **Vercel production URL** before submitting.

### Pre-Deployment Verification Checklist
- [ ] `npm run lint` and `npx tsc --noEmit` pass with zero errors.
- [ ] `npm test` (Vitest) passes 100% of unit, integration, concurrency, and security tests.
- [ ] `npm run build` completes cleanly with `GEMINI_API_KEY`, `DATA_ENCRYPTION_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` absent from `.next/static/` client bundles.
- [ ] Supabase SQL schema, `create_item_with_private_details`, `claim_verification_attempt`, and `finalize_verification_attempt` RPCs, deferred triggers, and RLS policies applied; `item-images` private bucket created.
- [ ] All environment variables configured in Vercel Project Settings (Production & Preview), and Supabase Auth redirect URL updated to the Vercel production URL.
- [ ] Live **Vercel production URL** verified via `/api/health` and end-to-end recovery walkthrough, and recorded for final hackathon submission.
