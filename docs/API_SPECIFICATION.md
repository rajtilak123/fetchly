# API Specification — Fetchly

**Base URL:** `/api` (Next.js App Router Route Handlers)  
**Content-Type:** `application/json` (except `POST /api/uploads` which accepts `multipart/form-data`)  
**Validation:** All inputs validated with **Zod** schemas (`src/lib/validators/`).  
**Version:** 1.0 (Phase 1 Documentation)  

---

## 1. Conventions & Authentication

- **Authentication:** Every endpoint except `GET /api/health` requires a valid Supabase Auth session cookie (managed by `@supabase/ssr`). Unauthenticated requests return `401 UNAUTHORIZED`.
- **Standard Error Response Envelope:**
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human-readable error description.",
    "details": {
      "fieldErrors": {
        "title": ["Title must be at least 3 characters"]
      }
    }
  }
}
```
- **Standard Error Codes:** `UNAUTHORIZED` (`401`), `FORBIDDEN` (`403`), `NOT_FOUND` (`404`), `VALIDATION_ERROR` (`400`), `CONFLICT` (`409`), `RATE_LIMITED` (`429`), `AI_UNAVAILABLE` (`503`), `INTERNAL_ERROR` (`500`).

---

## 2. Endpoint Summary

| Method | Path | Auth | Responsibility |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Liveness check for deployment health probes. |
| `GET` | `/api/me` | Required | Fetch current user profile and dashboard summary counts. |
| `PATCH` | `/api/me` | Required | Update `full_name` or `phone`. |
| `POST` | `/api/uploads` | Required | Validate image bytes/size and upload to private Supabase Storage (`item-images`). |
| `GET` | `/api/items` | Required | List user's items or searchable open items. |
| `POST` | `/api/items` | Required | Atomically create a lost/found report + encrypted private details and run fast deterministic matching (`< 2 s`, no Gemini). |
| `GET` | `/api/items/[id]` | Required | Get item details (private details stripped unless owner). |
| `PATCH` | `/api/items/[id]` | Required | Update own item metadata or close item. |
| `DELETE` | `/api/items/[id]` | Required | Delete own item (blocked if in active recovery/recovered). |
| `GET` | `/api/items/[id]/image` | Required | Issue short-lived 60s signed URL after server-side authorization (found photos restricted to finder or verified owner with non-cancelled recovery). |
| `POST` | `/api/items/[id]/analyze` | Required | Run or retry Gemini AI enrichment (Detective Agent, `maxDuration = 60`, `<= 46 s`) and re-run matching on own item. |
| `GET` | `/api/matches` | Required | List ranked matches involving the current user's items. |
| `GET` | `/api/matches/[id]` | Required | Get match breakdown, explanation, and verification status. |
| `POST` | `/api/matches/[id]/dismiss` | Required | Dismiss a suggested match. |
| `POST` | `/api/matches/[id]/verify` | Required | **Question generation only:** start (or resume existing) Verification Agent challenge for a match. |
| `GET` | `/api/verifications/[id]` | Required | Fetch verification questions and attempt status (no hashes/answers). |
| `POST` | `/api/verifications/[id]/submit` | Required | **Answer submission only:** deterministic `scrypt` validation (`>= 2/3` pass, max 3 atomic attempts); triggers Recovery Agent on pass. |
| `GET` | `/api/recoveries` | Required | List recoveries where user is `owner_user_id` or `finder_user_id`. |
| `GET` | `/api/recoveries/[id]` | Required | Get recovery timeline and authorized counterpart contact details. |
| `PATCH` | `/api/recoveries/[id]` | Required | Schedule handover, confirm handover, or cancel recovery via Recovery Agent. |
| `GET` | `/api/notifications` | Required | List notifications and unread count. |
| `PATCH` | `/api/notifications/[id]` | Required | Mark a notification as read. |
| `POST` | `/api/notifications/read-all` | Required | Mark all user notifications as read. |

---

## 3. Detailed Endpoint Contracts

### 3.1 System & Profile

#### `GET /api/health`
- **Auth:** Public
- **Response (`200 OK`):**
```json
{
  "status": "ok",
  "service": "fetchly",
  "timestamp": "2026-12-09T06:30:00.000Z"
}
```

#### `GET /api/me`
- **Auth:** Required
- **Response (`200 OK`):**
```json
{
  "profile": {
    "id": "2a1b3c4d-1111-4222-8333-444455556666",
    "email": "maya@example.com",
    "full_name": "Maya Sharma",
    "phone": "+91-9876543210"
  },
  "counts": {
    "open_lost": 1,
    "open_found": 0,
    "pending_matches": 2,
    "active_recoveries": 0,
    "unread_notifications": 3
  }
}
```

#### `PATCH /api/me`
- **Auth:** Required
- **Request Body (Zod):** `{ "full_name"?: string (2..80), "phone"?: string | null (max 30) }`
- **Response (`200 OK`):** Updated `profile` object.

---

### 3.2 Image Upload & Authorized Access

#### `POST /api/uploads`
- **Auth:** Required
- **Request:** `multipart/form-data` with field `file` (JPEG, PNG, or WebP, max 4 MB).
- **Server Validation:** Verifies file size `<= 4,194,304` bytes and inspects leading magic bytes (`FF D8 FF`, `89 50 4E 47`, `52 49 46 46 ... 57 45 42 50`) rather than trusting client MIME headers.
- **Response (`201 Created`):**
```json
{
  "imagePath": "2a1b3c4d-1111-4222-8333-444455556666/8c9d0e1f-2222-4333-9444-555566667777.jpg",
  "mimeType": "image/jpeg",
  "sizeBytes": 348120
}
```
- **Errors:** `400 VALIDATION_ERROR` (unsupported file type or > 4 MB), `429 RATE_LIMITED`.

#### `GET /api/items/[id]/image`
- **Auth:** Required (`401 UNAUTHORIZED` if missing/invalid)
- **Authorization Rules (Checked server-side before calling `createSignedUrl(path, 60)`):**
  - Permanent public URLs are **never** exposed for either `lost` or `found` items. Every image lives in the private `item-images` bucket.
  - Returns `404 NOT_FOUND` if the item does not exist or has no `image_path`.
  - **Uploader / Finder (`item.user_id === user.id`):** Always allowed (finder retains access to their own `found`-item photograph regardless of match or recovery state) -> returns a 60-second signed URL.
  - **Lost Items (`item.type === 'lost'`):** Allowed for any authenticated user via a 60-second signed URL to help confirm if they found the item.
  - **Found Items (`item.type === 'found'`, when `user.id !== item.user_id`):** Allowed **only** if a valid `recoveries` record exists where `recoveries.owner_user_id === user.id`, linked through a `'verified'` match (`matches.id === recoveries.match_id` and `matches.found_item_id === item.id`), with `recoveries.status IN ('initiated', 'handover_scheduled', 'handover_confirmed_by_owner', 'handover_confirmed_by_finder', 'completed')`.
  - **Denied Access (`403 FORBIDDEN`):** Cancelled recoveries (`recoveries.status === 'cancelled'`) **do not** grant access, and unverified claimants (no recovery, or `'suggested'` / `'verification_pending'` / `'rejected'` / `'dismissed'` matches) receive `403 FORBIDDEN`.
- **Response (`200 OK`):**
```json
{
  "signedUrl": "https://xyz.supabase.co/storage/v1/object/sign/item-images/...",
  "expiresInSeconds": 60
}
```

---

### 3.3 Items & Detective Agent

#### `GET /api/items`
- **Auth:** Required
- **Query Params (Zod):**
  - `scope`: `'mine' | 'public'` (default `'mine'`)
  - `type`: `'lost' | 'found'` (optional)
  - `category`: enum `'electronics' | 'wallet_bag' | 'keys' | 'documents_id' | 'accessories' | 'clothing' | 'other'` (optional)
  - `status`: `'open' | 'matched' | 'in_recovery' | 'recovered' | 'closed'` (optional)
  - `q`: string max 100 chars (optional title/description filter)
  - `limit`: integer `1..50` (default `20`)
  - `offset`: integer `>= 0` (default `0`)
- **Response (`200 OK`):**
```json
{
  "items": [
    {
      "id": "b7c210e4-6a1f-4d23-9e81-112233445566",
      "user_id": "2a1b3c4d-1111-4222-8333-444455556666",
      "type": "lost",
      "status": "open",
      "title": "Black Sony Wireless Earbuds Case",
      "description": "Lost my matte black Sony earbuds case near the library.",
      "category": "electronics",
      "brand": "Sony",
      "primary_color": "black",
      "secondary_color": "silver",
      "distinguishing_features": ["hinge scratch"],
      "ai_attributes": { "category": "electronics", "brand": "Sony", "confidence": 0.91 },
      "ai_status": "completed",
      "location_text": "Central Library",
      "event_date": "2026-12-08",
      "has_image": true,
      "created_at": "2026-12-08T14:20:00.000Z"
    }
  ],
  "total": 1
}
```

#### `POST /api/items`
- **Auth:** Required
- **Request Body (Zod):**
```json
{
  "type": "found",
  "title": "Black Sony Earbuds Charging Case",
  "description": "Found near the 2nd floor study desk.",
  "category": "electronics",
  "brand": "Sony",
  "primary_color": "black",
  "secondary_color": "silver",
  "distinguishing_features": ["small scratch on hinge"],
  "location_text": "Central Library 2nd Floor",
  "event_date": "2026-12-08",
  "image_path": "2a1b3c4d-1111-4222-8333-444455556666/8c9d0e1f-2222-4333-9444-555566667777.jpg",
  "private_notes": "Corgi sticker inside the lid and blue replacement ear tips."
}
```
- **Validation Rules:**
  - `image_path`, if provided, must begin with `{currentUser.id}/` to prevent referencing another user's uploaded file.
  - `private_notes`: **Required** for `type === 'found'` (trimmed min 10, max 1000 chars) so the Verification Agent has finder-supplied private details; optional for `type === 'lost'` (max 1000 chars; omitted when absent/empty). Encrypted with `AES-256-GCM` before storing in `item_private_details`. Never returned in API responses or logs.
- **Server Behavior (Decoupled Item Creation & Atomic Persistence):**
  1. Encrypts `private_notes` (when provided; mandatory for `found` items) with `AES-256-GCM`.
  2. Calls PostgreSQL RPC `public.create_item_with_private_details(...)` so `items` (`ai_status = 'pending'`, `ai_attributes = {}`) and `item_private_details` (`private_notes_encrypted NOT NULL`) commit **atomically in a single transaction**. If inserting `item_private_details` fails—or if a `found` item lacks valid encrypted notes—the transaction rolls back and no incomplete `found` item is ever committed.
  3. Immediately executes **fast deterministic matching** (`runDeterministicMatching`) using user-supplied metadata (`category`, `brand`, `primary_color`, `secondary_color`, `distinguishing_features`, `title`, `description`, `location_text`, `event_date`) and sends `match_found` notifications for matches scoring `>= 45`. **Zero Gemini calls** are made during `POST /api/items`, keeping response latency `< 2 s`.
  4. Returns `201 Created` immediately. The client then navigates to `/items/[id]` (where the item and initial deterministic matches are already available) and invokes `POST /api/items/[id]/analyze` with an inline loading indicator so report creation itself never waits on Gemini.
- **Response (`201 Created`):**
```json
{
  "item": {
    "id": "b7c210e4-6a1f-4d23-9e81-112233445566",
    "type": "found",
    "status": "open",
    "ai_status": "pending",
    "ai_attributes": {},
    "has_private_notes": true
  },
  "matches_created": 1
}
```
- **Errors:** `400 VALIDATION_ERROR` (e.g., missing or too-short `private_notes` on `found` item), `401 UNAUTHORIZED`, `403 FORBIDDEN` (`image_path` ownership mismatch), `429 RATE_LIMITED`, `500 INTERNAL_ERROR` (atomic rollback ensures zero orphaned item rows).

#### `GET /api/items/[id]`
- **Auth:** Required
- **Response (`200 OK`):** Item record. Includes `has_private_notes` only if `item.user_id === user.id`. Never returns `private_notes_encrypted`.

#### `PATCH /api/items/[id]`
- **Auth:** Required (Owner only; `403` otherwise)
- **Request Body (Zod):** Partial update of `title`, `description`, `location_text`, or `status` (`'open' | 'closed'`).
- **Response (`200 OK`):** Updated item.

#### `DELETE /api/items/[id]`
- **Auth:** Required (Owner only; `403` otherwise)
- **Guard:** Returns `409 CONFLICT` if `status IN ('in_recovery', 'recovered')`. Also removes storage object if `image_path` is set.
- **Response (`200 OK`):** `{ "deleted": true, "id": "..." }`

#### `POST /api/items/[id]/analyze`
- **Auth:** Required (Owner only; `403 FORBIDDEN` otherwise)
- **Vercel Runtime & Function Limit:** `export const runtime = 'nodejs'` and `export const maxDuration = 60` (compatible with Vercel Hobby and Pro plans).
- **Responsibility:** Runs optional **Detective Agent** Gemini enrichment on the item synchronously within this dedicated HTTP call (triggered automatically by `/items/[id]` when `ai_status === 'pending'`, or manually via *"Retry AI Analysis"* when `ai_status === 'failed'` or after updating description/image):
  1. **Stage 1 — Attribute Extraction:** Calls Gemini Vision/text extraction (`15 s` timeout, max 1 retry with `500 ms` backoff on `429`/`503` -> `<= 30.5 s`) to populate `items.ai_attributes`, backfill empty structured metadata (`brand`, `primary_color`, `secondary_color`, `distinguishing_features`), and set `ai_status = 'completed'`.
  2. **Deterministic Re-Scoring:** Re-runs deterministic matching (`0–100`) and upserts any new or updated matches (`deterministic_score >= 45`).
  3. **Stage 2 — Advisory Semantic Explanations (Budget-Guarded):** Runs **only** if Stage 1 succeeded, qualifying matches exist, and elapsed request time is `< 30 s` (`>= 18 s` remaining inside `maxDuration = 60`). Calls Gemini (`15 s` timeout, **0 retries** -> `<= 15 s`) for top 5 matches to populate `ai_semantic_rating` and plain-English `explanation` (never modifying `deterministic_score` or ranking).
- **Client Behavior, Loading State & Failure-Tolerant Fallback:**
  - The client awaits this request on `/items/[id]` while displaying `"Analyzing item photo & details with AI..."` (`isAnalyzing` spinner/badge). Item details and initial deterministic matches remain readable and interactive during analysis, and navigating away does not affect already-persisted data.
  - If Gemini fails, times out, or returns invalid JSON, the server sets `ai_status = 'failed'`, refreshes deterministic matches with fallback explanations (`ai_semantic_rating = null`), and returns `200 OK` with `{ item: { ..., ai_status: "failed" }, matches_created, ai_error: "..." }` (never `500` and never deletes or corrupts the item or existing matches).
  - If `ai_status === 'failed'` or the client request times out/errors, the UI displays `"AI analysis unavailable — showing deterministic matches"` and enables the manual **"Retry AI Analysis"** button.
- **Performance:** Typical `2–8 s`; strictly bounded worst-case **`<= 46 s`** (`30.5 s` Stage 1 + `15 s` Stage 2 + DB overhead), safely within Vercel's `maxDuration = 60`.
- **Response (`200 OK`):**
```json
{
  "item": {
    "id": "b7c210e4-6a1f-4d23-9e81-112233445566",
    "ai_status": "completed",
    "ai_attributes": { "...": "..." }
  },
  "matches_created": 2,
  "ai_error": null
}
```
*(When Gemini degrades, `item.ai_status` is `"failed"` and `ai_error` contains a safe summary code/message while deterministic `matches_created` still reflects valid matches.)*

---

### 3.4 Matches

#### `GET /api/matches`
- **Auth:** Required
- **Query Params (Zod):** `itemId` (uuid, optional), `status` (`'suggested' | 'verification_pending' | 'verified' | 'rejected' | 'dismissed'`, optional).
- **Ordering:** Ranked strictly by `deterministic_score DESC`. Matches with `status !== 'verified'` are explicitly flagged as unverified AI-assisted suggestions (`is_verified_match: false`).
- **Response (`200 OK`):**
```json
{
  "matches": [
    {
      "id": "m1a2b3c4-0000-4000-8000-000000000001",
      "lost_item_id": "...",
      "found_item_id": "...",
      "deterministic_score": 82.0,
      "ai_semantic_rating": "high",
      "score_breakdown": {
        "category": 25,
        "color": 20,
        "brand": 20,
        "features": 10,
        "location": 5,
        "date": 2
      },
      "explanation": "Both reports describe a black Sony wireless earbuds case near Central Library within the same day.",
      "status": "suggested",
      "is_verified_match": false,
      "counterpart_summary": {
        "id": "...",
        "type": "found",
        "title": "Black Sony Earbuds Charging Case",
        "category": "electronics",
        "location_text": "Central Library 2nd Floor",
        "event_date": "2026-12-08",
        "can_view_image": false
      }
    }
  ]
}
```
  - `can_view_image`: `true` if `counterpart_summary.type === 'lost'` OR if `counterpart_summary.type === 'found'` and the current user has a `'verified'` match with a `recoveries` row in `('initiated', 'handover_scheduled', 'handover_confirmed_by_owner', 'handover_confirmed_by_finder', 'completed')`; `false` otherwise (including `'cancelled'`).

#### `GET /api/matches/[id]`
- **Auth:** Required (Participant: owner of `lost_item_id` or `found_item_id`)
- **Response (`200 OK`):** Detailed match object, including `active_verification_id` and `recovery_id` if present.

#### `POST /api/matches/[id]/dismiss`
- **Auth:** Required (Participant)
- **Guard:** Cannot dismiss if `status === 'verified'`.
- **Response (`200 OK`):** `{ "id": "...", "status": "dismissed" }`

---

### 3.5 Verification Agent

#### `POST /api/matches/[id]/verify` *(Question Generation / Challenge Initiation Only)*
- **Auth:** Required (Must be owner of the `lost_item_id` in the match; `403 FORBIDDEN` otherwise)
- **Vercel Runtime & Function Limit:** `export const runtime = 'nodejs'` and `export const maxDuration = 60` (`15 s` Gemini timeout, max 1 retry -> `<= 30.5 s` worst-case).
- **Responsibility:** Initiates an ownership challenge by generating 3 verification questions and storing their salted `scrypt` answer hashes. **Does not accept or evaluate claimant answers.**
- **Guard & Resume Behavior:** Match `status` must be `'suggested'` or `'verification_pending'` (returns `409 CONFLICT` if `'verified'`, `'rejected'`, or `'dismissed'`, or if a `'passed'`/`'locked'` session exists). If a `'pending'` `verification_sessions` row already exists for this match and claimant, returns that existing session (`200 OK`) **without calling Gemini** or regenerating questions.
- **Server Behavior (New Challenge):** Invokes **Verification Agent** (`startVerification`) to decrypt `found_item`'s `item_private_details` (finder-supplied private details) in memory, call Gemini to generate 3 concise questions + canonical answers strictly from those private details, immediately hash answers with per-question random salts using `scrypt` into `verification_secrets`, save `verification_sessions` (`max_attempts = 3`), set `matches.status = 'verification_pending'`, and notify the finder. Never exposes expected answers or private notes in API responses or logs.
- **Gemini Failure Behavior (`503 AI_UNAVAILABLE`):** Only affects creating a **brand-new** challenge when no `'pending'` session exists yet. No broken session is persisted so the user can retry safely. *Documented rationale:* Fetchly never falls back to generating questions from public item fields (which would let anyone reading the listing pass) and never exposes raw decrypted `private_notes` as questions (which would leak the finder's secret details). Existing `'pending'` sessions resume and can be answered deterministically even during a Gemini outage.
- **Errors:** `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 NOT_FOUND`, `409 CONFLICT`, `429 RATE_LIMITED`, `503 AI_UNAVAILABLE`.
- **Response (`201 Created` or `200 OK`):**
```json
{
  "verification_session": {
    "id": "v1112222-3333-4444-8555-666677778888",
    "match_id": "m1a2b3c4-0000-4000-8000-000000000001",
    "status": "pending",
    "attempts_used": 0,
    "max_attempts": 3,
    "questions": [
      {
        "id": "q1",
        "prompt": "What sticker design is inside the top lid of the case?",
        "format_hint": "1-2 words"
      },
      {
        "id": "q2",
        "prompt": "What color are the replacement ear tips inside the case?",
        "format_hint": "Single color word"
      },
      {
        "id": "q3",
        "prompt": "What are the last 3 characters etched on the bottom label?",
        "format_hint": "3 alphanumeric characters"
      }
    ]
  }
}
```

#### `GET /api/verifications/[id]`
- **Auth:** Required (`claimant_user_id` or `finder_user_id`)
- **Response (`200 OK`):** `verification_session` object (questions + status + attempts). Never returns expected answers or hashes.

#### `POST /api/verifications/[id]/submit` *(Deterministic Answer Submission Only)*
- **Auth:** Required (`claimant_user_id` only; `403 FORBIDDEN` otherwise)
- **Vercel Runtime & Latency:** `export const runtime = 'nodejs'`. Executes in **`< 500 ms`** with **zero Gemini calls**—Gemini outages never block or affect deterministic answer verification.
- **Responsibility:** Evaluates submitted answers against pre-hashed secrets for an existing `'pending'` verification session. **Does not generate or regenerate questions.**
- **Request Body (Zod):**
```json
{
  "answers": [
    { "question_id": "q1", "answer": "corgi" },
    { "question_id": "q2", "answer": "blue" },
    { "question_id": "q3", "answer": "7x9" }
  ]
}
```
- **Server Behavior (`submitVerificationAnswers`):**
  - **Atomic Attempt Gate & Single-Flight Lease (PostgreSQL):** Calls PostgreSQL RPC `public.claim_verification_attempt(session_id, user.id)` (`UPDATE ... WHERE status = 'pending' AND attempts_used < max_attempts AND (attempt_locked_until IS NULL OR attempt_locked_until < now()) RETURNING *`). This atomically reserves and increments `attempts_used` (enforcing `max_attempts = 3`) and sets an exclusive `attempt_lock_token` (`10 s` safety lease) under PostgreSQL row-level locking. Any concurrent overlapping request or already-terminal (`'passed'`/`'locked'`) session claims `0` rows and immediately receives `409 CONFLICT` without burning attempts or racing on state transitions.
  - **Deterministic `scrypt` Validation:** Normalizes each answer (`trim`, lowercase, collapse spaces, strip basic punctuation), hashes it with the question's stored `salt` via `crypto.scryptSync`, and compares against stored `verification_secrets.answer_hashes` using constant-time `crypto.timingSafeEqual` to compute `passed_count`.
  - **Atomic Finalization & Idempotent Recovery Creation (PostgreSQL):** Calls PostgreSQL RPC `public.finalize_verification_attempt(session_id, user.id, attempt_lock_token, passed_count)`, which locks `verification_sessions` and `matches` (`FOR UPDATE`), verifies `attempt_lock_token`, prevents overwriting terminal states (`'passed'` or `'locked'`), applies the `>= 2 of 3` passing rule (`passed_count >= 2`), and atomically updates state in a single transaction:
    - If `passed_count >= 2`: sets `verification_sessions.status = 'passed'`, `matches.status = 'verified'`, idempotently inserts the `recoveries` row (`ON CONFLICT (match_id) DO NOTHING`), and updates both items to `'in_recovery'`. Notifications (`verification_passed`) are sent only when `recovery_created = true`.
    - If `passed_count < 2` and `attempts_used < max_attempts`: clears the lease and keeps `verification_sessions.status = 'pending'` so the claimant can retry (`passed: false`).
    - If `passed_count < 2` and `attempts_used >= max_attempts`: sets `verification_sessions.status = 'locked'`, `matches.status = 'rejected'`, and notifies both parties (`verification_failed`).
- **Errors:** `400 VALIDATION_ERROR` (missing/invalid answer payload), `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 NOT_FOUND`, `409 CONFLICT` (in-flight concurrent submission, stale lease, session locked/passed, or attempt limit reached), `429 RATE_LIMITED`.
- **Response (`200 OK`):**
```json
{
  "passed": true,
  "status": "passed",
  "passed_count": 3,
  "total_questions": 3,
  "attempts_used": 1,
  "max_attempts": 3,
  "recovery_id": "r9998888-7777-4666-8555-444433332222"
}
```

---

### 3.6 Recoveries & Recovery Agent

#### `GET /api/recoveries`
- **Auth:** Required
- **Response (`200 OK`):** List of recoveries where user is `owner_user_id` or `finder_user_id`.

#### `GET /api/recoveries/[id]`
- **Auth:** Required (`owner_user_id` or `finder_user_id`)
- **Response (`200 OK`):**
```json
{
  "recovery": {
    "id": "r9998888-7777-4666-8555-444433332222",
    "match_id": "m1a2b3c4-0000-4000-8000-000000000001",
    "status": "handover_scheduled",
    "handover_location": "Central Library Security Desk",
    "handover_time": "2026-12-09T17:00:00.000Z",
    "coordination_notes": "Ask for Aarav at the front counter.",
    "owner_confirmed_at": null,
    "finder_confirmed_at": null,
    "completed_at": null
  },
  "counterpart": {
    "role": "finder",
    "full_name": "Aarav Patel",
    "email": "aarav@example.com",
    "phone": "+91-9123456780"
  }
}
```

#### `PATCH /api/recoveries/[id]`
- **Auth:** Required (`owner_user_id` or `finder_user_id`)
- **Request Body (Zod discriminated union):**
  - Schedule handover: `{ "action": "schedule", "handover_location": string (3..200), "handover_time": ISO datetime string, "coordination_notes"?: string (max 500) }`
  - Confirm handover: `{ "action": "confirm_handover" }`
  - Cancel recovery: `{ "action": "cancel", "reason"?: string (max 300) }`
- **Server Behavior:** **Recovery Agent** validates state transitions, updates `recoveries`, transitions `items.status` to `'recovered'` when both parties confirm (`status = 'completed'`), or reverts items to `'open'` if cancelled, and creates notifications.
- **Response (`200 OK`):** Updated `recovery` object.

---

### 3.7 Notifications

#### `GET /api/notifications`
- **Auth:** Required
- **Query Params (Zod):** `unreadOnly`: `'true' | 'false'` (optional), `limit`: `1..50` (default `20`)
- **Response (`200 OK`):** `{ "notifications": [...], "unread_count": 3 }`

#### `PATCH /api/notifications/[id]`
- **Auth:** Required (Owner only)
- **Request Body (Zod):** `{ "is_read": true }`
- **Response (`200 OK`):** Updated notification.

#### `POST /api/notifications/read-all`
- **Auth:** Required
- **Response (`200 OK`):** `{ "updated": 3 }`
