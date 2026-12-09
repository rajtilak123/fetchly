# Security and Privacy Document — Fetchly

**Tagline:** *"Lost. Found. Reconnected."*  
**Version:** 1.0 (Phase 1 Documentation)  

---

## 1. Security Architecture Overview

Because a Lost & Found platform handles personal property descriptions, hidden ownership proof, user contact details, and uploaded photos, Fetchly enforces **privacy-by-design** across every layer:

1. **Zero client-side AI secrets** — All Google Gemini calls run in Next.js Route Handlers.
2. **Zero plaintext verification answers** — Expected answers are immediately salted & hashed (`scrypt`).
3. **Encrypted private item notes** — Hidden ownership details are encrypted with `AES-256-GCM`.
4. **Private image storage** — Found-item photos are withheld from unverified claimants.
5. **Database RLS + Server Authorization** — Every query is protected by Supabase RLS and verified in Route Handlers.

---

## 2. API Key & Secret Protection

| Secret | Scope | Exposure Rule |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | Server-only (`Route Handlers` / `src/lib/gemini/`) | Never prefixed with `NEXT_PUBLIC_`; never returned in responses or logs. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only (`src/lib/supabase/admin.ts`) | Never bundled to browser; used strictly after explicit user auth & ownership checks. |
| `DATA_ENCRYPTION_KEY` | Server-only (`src/lib/crypto/encryption.ts`) | 32-byte (64-hex-char) AES-256-GCM key used to encrypt/decrypt `item_private_details`. |
| `NEXT_PUBLIC_SUPABASE_URL` & `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public client-safe | Designed for browser use; protected by Supabase Auth & PostgreSQL RLS. |

- All server-only modules import `import 'server-only';` (Next.js build-time guard) so accidental import from a Client Component fails the build immediately.

---

## 3. Authentication & Authorization

> **Hackathon MVP Notice — Controlled No-Auth Demo Mode (`FETCHLY_DEMO_MODE=true`):**
> For live hackathon evaluation without email confirmation friction, Fetchly defaults to a controlled **Demo Mode**. In Demo Mode:
> - Authentication redirects on workspace pages and Sign In / Register / Sign Out UI actions are removed; the landing page leads directly into `/dashboard`.
> - Identities are assigned strictly on the server from two fixed demo personas (`owner` = `11111111-1111-4111-8111-111111111111`, `finder` = `22222222-2222-4222-8222-222222222222`) via the HTTP-only cookie `fetchly_demo_persona` managed by `POST /api/demo/persona`. Arbitrary `user_id` values sent by browsers are rejected (`400 VALIDATION_ERROR`).
> - **This is a controlled hackathon demo, not production multi-user authentication.** Setting `FETCHLY_DEMO_MODE=false` (or `FETCHLY_AUTH_MODE=supabase`) restores full Supabase Auth session enforcement (`401 UNAUTHORIZED` when unauthenticated).
> - Even in Demo Mode, Fetchly does **not** disable PostgreSQL RLS, expose `SUPABASE_SERVICE_ROLE_KEY`, publish private storage photos, remove AES-256-GCM encryption or `scrypt` verification hashes, or allow cross-persona access to hidden found-item photos or private notes prior to verification passing.

- **Production Auth Mode (`FETCHLY_DEMO_MODE=false`):** Supabase Auth (`email/password`) with HTTP-only session cookies via `@supabase/ssr`.
- **Middleware Session Refresh (`src/middleware.ts`):** In Demo Mode, redirects `/login` and `/register` to `/dashboard` and allows workspace routes directly; in Production Auth Mode, validates sessions and redirects unauthenticated users to `/login`.
- **Route Handler Auth Guard (`requireApiAuth()`):** Resolves the server-controlled demo persona in Demo Mode, or calls `supabase.auth.getUser()` and returns `401 UNAUTHORIZED` when `FETCHLY_DEMO_MODE=false`.
- **Object-Level Authorization (IDOR Prevention):**
  - `items`: Only `item.user_id` can `PATCH`, `DELETE`, or `POST /analyze`.
  - `matches`: Only owners of `lost_item_id` or `found_item_id` can view or dismiss; only the `lost_item_id` owner can initiate/submit ownership verification.
  - `verifications`: Only `claimant_user_id` can submit answers; neither claimant nor finder can read `verification_secrets`.
  - `recoveries`: Only `owner_user_id` or `finder_user_id` can view details or update handover state.
  - Found-item photos (`GET /api/items/[id]/image`): Accessible only to the finder (`item.user_id`) or an authenticated verified owner with an active/completed non-cancelled recovery (`403 FORBIDDEN` otherwise).

---

## 4. Supabase Row Level Security (RLS)

RLS is enabled on all 8 tables (full SQL policies in [DATABASE_SCHEMA.md](file:///c:/Users/Tilak/Desktop/PROMPT%20WARS/docs/DATABASE_SCHEMA.md)):
- **`verification_secrets`:** Explicit `DENY ALL` policy for `authenticated` and `anon`. Even with a valid user JWT querying Supabase PostgREST directly, zero rows are accessible.
- **`item_private_details`:** Accessible only where `auth.uid() = user_id` (the user who submitted the report).
- **`profiles`:** Users can read only their own profile, plus the counterpart's profile *only if* a valid non-cancelled `recoveries` row (`status IN ('initiated', 'handover_scheduled', 'handover_confirmed_by_owner', 'handover_confirmed_by_finder', 'completed')`) links them. Phone numbers and emails are never exposed before verification passes, and access is revoked if a recovery is `'cancelled'`.

---

## 5. Private Ownership Information & Secure Verification Answers

### 5.1 Encryption at Rest & Atomic Integrity (`item_private_details`)
- When a user enters `private_notes` on `POST /api/items` (required for `found` items, optional for `lost` items), the server encrypts it using **Node.js `crypto` AES-256-GCM** with a fresh 12-byte random IV (`crypto.randomBytes(12)`) and `DATA_ENCRYPTION_KEY`.
- Stored format: `base64(iv):base64(authTag):base64(ciphertext)`.
- **Atomic Persistence & Non-Null Enforcement:**
  - `item_private_details.private_notes_encrypted` is `NOT NULL` with a non-empty `CHECK` constraint (`length(trim(private_notes_encrypted)) > 0`).
  - `POST /api/items` persists `items` and `item_private_details` inside a single atomic PostgreSQL transaction via `public.create_item_with_private_details(...)` so a failed `item_private_details` insertion automatically rolls back item creation and cannot leave an incomplete `found` report.
  - PostgreSQL `DEFERRABLE INITIALLY DEFERRED` constraint triggers (`trg_items_require_found_private_details`, `trg_private_details_protect_found`) prevent any `found` item from being committed without encrypted private details or having its private details deleted/emptied while the item exists.
  - `lost` items without `private_notes` omit the `item_private_details` row cleanly.
- Only the **Verification Agent** decrypts `private_notes_encrypted` briefly in server memory when generating questions for a legitimate claim, and **never** exposes raw `private_notes` in API responses, server logs, frontend state, or `items.ai_attributes`.

### 5.2 Hashing Verification Answers (`verification_secrets`)
- Expected answers generated by the Verification Agent are **never** written to disk, logs, or PostgreSQL in plaintext.
- Canonical normalization (`normalizeAnswer(input)`):
  1. `trim()` and `toLowerCase()`
  2. Replace punctuation (`.,-_!?'":;`) with spaces
  3. Collapse multiple spaces into one
- Each expected answer variant is hashed with a per-question 16-byte random salt using `crypto.scryptSync(normalized, salt, 32)`.
- Claimant submissions go through the same `normalizeAnswer()` + `scryptSync()` pipeline and are checked with `crypto.timingSafeEqual()` to prevent timing side-channels.

---

## 6. Image Upload & Access Security

- **Private Bucket:** `item-images` has `public = false`. Permanent public image URLs are **never** exposed for any item.
- **Upload Endpoint (`POST /api/uploads`):**
  1. Requires authenticated user.
  2. Enforces `MAX_IMAGE_SIZE_BYTES = 4 * 1024 * 1024` (4 MB).
  3. Inspects file header **magic bytes** (`JPEG`: `FF D8 FF`, `PNG`: `89 50 4E 47`, `WebP`: `RIFF....WEBP`)—rejecting spoofed extensions or polyglot files.
  4. Generates a server-controlled UUID filename under `{userId}/{uuid}.{ext}` (preventing path traversal).
- **Ownership Check on `POST /api/items`:** Rejects any `image_path` that does not start with `{currentUser.id}/`.
- **View Authorization (`GET /api/items/[id]/image`):**
  - Requires an authenticated user session (`401 UNAUTHORIZED` otherwise). Authorization is evaluated server-side **before** calling `supabaseAdmin.storage.from('item-images').createSignedUrl(path, 60)`.
  - **Uploader / Finder (`item.user_id === user.id`):** Always authorized to receive a 60-second signed URL (the finder retains access to their own `found`-item photograph regardless of match or recovery state).
  - **Lost Item Reference Photos (`item.type === 'lost'`):** Served to authenticated users only via short-lived **60-second signed URLs** (never permanent public URLs).
  - **Found Item Photos (`item.type === 'found'`, for `user.id !== item.user_id`):** Strictly **blocked (`403 FORBIDDEN`)** unless a valid `recoveries` record links `recoveries.owner_user_id === user.id` to a `'verified'` match (`matches.found_item_id === item.id`) with `recoveries.status IN ('initiated', 'handover_scheduled', 'handover_confirmed_by_owner', 'handover_confirmed_by_finder', 'completed')`.
  - **Cancelled Recoveries & Unverified Claimants:** Recoveries with `status = 'cancelled'` **do not** grant access (`403 FORBIDDEN`), and unverified claimants receive `403 FORBIDDEN`.
  - Authorized downloads receive a **60-second signed URL**.

---

## 7. Input Validation & Output Hygiene

- **Zod Everywhere:** Every route parameter, query string, JSON request body, and Gemini JSON output is parsed with `.safeParse()` via Zod schemas in `src/lib/validators/`.
- **Strict Field Limits:** Strings have explicit `.min()` and `.max()` bounds (e.g., `title <= 120`, `description <= 2000`, `private_notes <= 1000`, `answers <= 100`).
- **XSS Prevention:** React escapes rendered text by default; Fetchly does not use `dangerouslySetInnerHTML`, and `next.config` sets standard security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`).

---

## 8. Rate Limiting & Abuse Prevention

### 8.1 Endpoint Rate Limits
Implemented in `src/lib/rate-limit.ts` (lightweight in-process sliding-window limiter keyed by `userId` and/or client IP per Vercel Node.js function instance as a best-effort burst guard, paired with authoritative PostgreSQL-enforced limits for critical security gates; no external Redis dependency):

| Action | Limit | Purpose |
| :--- | :--- | :--- |
| `POST /api/uploads` | 10 requests / 10 min per user | Prevents storage abuse. |
| `POST /api/items` & `POST /api/items/[id]/analyze` | 10 requests / 10 min per user | Prevents Gemini API quota exhaustion. |
| `POST /api/matches/[id]/verify` | 5 requests / 15 min per user | Prevents verification question farming. |
| `POST /api/verifications/[id]/submit` | 10 requests / 15 min per user + DB `max_attempts = 3` | Prevents brute-forcing answers. |

### 8.2 Verification Anti-Fraud Controls
- **Concurrency-Safe 3-Attempt Lockout & Terminal State Integrity:** Enforced atomically inside PostgreSQL via `public.claim_verification_attempt()` (`UPDATE ... WHERE status = 'pending' AND attempts_used < max_attempts` + single-flight `attempt_lock_token` / `attempt_locked_until` lease) and `public.finalize_verification_attempt()` (`FOR UPDATE` row lock, terminal `'passed'`/`'locked'` immutability, atomic `verification_sessions` + `matches` state update, and `ON CONFLICT (match_id) DO NOTHING` idempotent recovery creation). Overlapping submissions receive `409 CONFLICT`, terminal states cannot be overwritten, and `attempts_used <= max_attempts` (`3`) is enforced by a table `CHECK` constraint.
- **Separation from AI Matching:** High `deterministic_score` or `ai_semantic_rating` never grants verification or unlocks found-item photos/contact details.
- **Self-Claim Prevention:** SQL pre-filter and `POST /api/matches/[id]/verify` forbid creating a match or claim between two items owned by the same `user_id`.
- **Privacy on Rejection:** Failed verification responses reveal only `{ passed, status, passed_count, total_questions, attempts_used, max_attempts }`—never expected answers, private notes, or which specific question was right or wrong.
