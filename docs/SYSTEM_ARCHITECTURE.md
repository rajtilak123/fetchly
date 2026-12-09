# System Architecture Document — Fetchly

**Tagline:** *"Lost. Found. Reconnected."*  
**Version:** 1.0 (Phase 1 Documentation)  

---

## 1. Overall System Architecture

Fetchly is designed as a **single, monolithic full-stack Next.js (App Router) application** running on the **Vercel Node.js runtime**, deployed directly to **Vercel** (the official final deployment platform for PromptWars). It integrates with Supabase (PostgreSQL, Auth, Storage) and the Google Gemini API. There are **no microservices**, **no Express server**, **no LangChain**, **no Redis**, and **no external vector database**.

```mermaid
flowchart TB
    subgraph Client["Browser Client (Next.js App Router + React)"]
        UI["Pages & shadcn/ui Components"]
        AuthClient["Supabase Browser Client (@supabase/ssr)"]
    end

    subgraph Server["Next.js Server (Route Handlers & Server Components)"]
        MW["Session Middleware (@supabase/ssr)"]
        API["REST Route Handlers (/api/*) + Zod Validation"]
        Agents["Workflow Agents (src/lib/agents/)"]
        Crypto["Crypto & Hashing (AES-256-GCM + scrypt)"]
        Scorer["Deterministic Matching Engine"]
    end

    subgraph External["Managed Services"]
        SupaAuth["Supabase Auth"]
        SupaDB["Supabase PostgreSQL + RLS"]
        SupaStore["Supabase Storage (Private Bucket: item-images)"]
        Gemini["Google Gemini API (@google/genai)"]
    end

    UI -->|HTTPS JSON / FormData| API
    UI -->|Auth Session| AuthClient
    AuthClient <--> SupaAuth
    MW --> SupaAuth
    API --> Agents
    API --> Crypto
    Agents --> Scorer
    Agents -->|Server-side Only| Gemini
    API -->|User JWT & Service Role| SupaDB
    API -->|Signed URLs & Byte Upload| SupaStore
```

### Key Architectural Principles
1. **Server-Side Trust Boundary:** All Gemini API calls, cryptographic operations (`AES-256-GCM`, `scrypt`), deterministic match scoring, and authorization state transitions execute exclusively inside Node.js runtime Next.js Route Handlers / server modules (`export const runtime = 'nodejs'`).
2. **Defense-in-Depth Data Isolation:** User-facing queries respect Supabase Row Level Security (RLS) via the user's session JWT (`@supabase/ssr`), while privileged verification/agent steps use a server-only Supabase service-role client (`SUPABASE_SERVICE_ROLE_KEY`) with explicit ownership checks in Route Handlers.
3. **Deterministic Core + Decoupled AI Enrichment:** Item creation (`POST /api/items`) commits atomically via PostgreSQL RPC and runs deterministic TypeScript matching immediately (`< 2 s`, zero Gemini calls). Gemini runs in separate Vercel Route Handlers (`POST /api/items/[id]/analyze`, `POST /api/matches/[id]/verify`) with `export const maxDuration = 60` to extract structured attributes, identify advisory semantic similarities, and generate verification questions; deterministic TypeScript functions compute the authoritative match score, enforce atomic attempt limits, validate answers via cryptographic hashes, and drive state machines.
4. **Vercel Node.js Runtime Compatibility:** All API Route Handlers export `export const runtime = 'nodejs'` (never Edge runtime) so `node:crypto` (`AES-256-GCM`, `scryptSync`, `timingSafeEqual`) and `@google/genai` execute reliably on Vercel Functions, with `GET /api/health` for production health verification.

---

## 2. Frontend Architecture

Built with **Next.js App Router (TypeScript)**, **Tailwind CSS**, **shadcn/ui**, and **Lucide icons**.

### Route Structure (`src/app/`)
| Route | Rendering | Purpose |
| :--- | :--- | :--- |
| `/` | Server/Static | Landing page introducing Fetchly, tagline, workflow overview, and CTAs. |
| `/login` & `/register` | Client + Server | Email/password authentication backed by Supabase Auth. |
| `/auth/callback` | Route Handler | Exchanges Supabase auth codes for session cookies. |
| `/dashboard` | Server + Client | User hub: active lost/found reports, ranked matches, verifications, recoveries, notifications. |
| `/report/lost` | Client Form | Guided form + image uploader for reporting a lost item. |
| `/report/found` | Client Form | Guided form + image uploader + private verification details for reporting a found item. |
| `/items/[id]` | Server + Client | Item detail view, AI attribute status/retry, and ranked matches for that item (if owned). |
| `/matches/[id]` | Server + Client | Match explanation, score breakdown, and ownership verification flow. |
| `/recoveries/[id]` | Server + Client | Recovery timeline, authorized contact info, handover scheduling, and confirmation buttons. |

### Frontend State & Data Rules
- **No direct Gemini calls from the browser.**
- **No direct uploads to public buckets.** Files upload via `POST /api/uploads` (validated server-side) and display via short-lived signed URLs from `GET /api/items/[id]/image`.
- Client forms validate UX constraints early with shared **Zod** schemas (`src/lib/validators/`), while Route Handlers re-validate all payloads authoritatively.

---

## 3. Backend Architecture

The backend consists solely of **Next.js Route Handlers** (`src/app/api/...`) and modular server libraries (`src/lib/...`):

```text
src/
├── app/
│   ├── api/
│   │   ├── health/route.ts
│   │   ├── me/route.ts
│   │   ├── uploads/route.ts
│   │   ├── items/
│   │   │   ├── route.ts                 (GET list, POST atomic create + deterministic match)
│   │   │   └── [id]/
│   │   │       ├── route.ts             (GET, PATCH, DELETE)
│   │   │       ├── image/route.ts       (GET authorized signed URL)
│   │   │       └── analyze/route.ts     (POST optional/retry Detective Agent AI enrichment)
│   │   ├── matches/
│   │   │   ├── route.ts                 (GET user matches)
│   │   │   └── [id]/
│   │   │       ├── route.ts             (GET match detail)
│   │   │       ├── dismiss/route.ts     (POST dismiss match)
│   │   │       └── verify/route.ts      (POST question generation: start/resume challenge)
│   │   ├── verifications/
│   │   │   └── [id]/
│   │   │       ├── route.ts             (GET session + questions)
│   │   │       └── submit/route.ts      (POST answer submission: deterministic scrypt check)
│   │   ├── recoveries/
│   │   │   ├── route.ts                 (GET user recoveries)
│   │   │   └── [id]/route.ts            (GET detail, PATCH status/handover)
│   │   └── notifications/
│   │       ├── route.ts                 (GET notifications)
│   │       ├── read-all/route.ts        (POST mark all read)
│   │       └── [id]/route.ts            (PATCH mark one read)
└── lib/
    ├── supabase/
    │   ├── client.ts                    (Browser SSR client)
    │   ├── server.ts                    (Server Component / Route Handler client)
    │   └── admin.ts                     (Service-role client; server-only)
    ├── gemini/
    │   └── client.ts                    (Google GenAI SDK wrapper + timeout/retry)
    ├── crypto/
    │   ├── encryption.ts                (AES-256-GCM for item_private_details)
    │   └── verification-hash.ts         (scrypt + timingSafeEqual + canonicalization)
    ├── matching/
    │   └── scoring.ts                   (Deterministic match scoring engine)
    ├── agents/
    │   ├── detective.ts                 (Detective Agent orchestration)
    │   ├── verification.ts              (Verification Agent orchestration)
    │   └── recovery.ts                  (Recovery Agent orchestration)
    ├── validators/                      (Shared Zod schemas)
    └── rate-limit.ts                    (In-memory/best-effort sliding-window limiter)
```

---

## 4. Supabase Integration

Fetchly uses three Supabase capabilities:
1. **Supabase Auth:** Email/password registration and login, managed via `@supabase/ssr` HTTP-only cookies and refreshed in `src/middleware.ts`. A PostgreSQL trigger on `auth.users` automatically creates a matching row in `public.profiles`.
2. **Supabase PostgreSQL:** Stores 8 normalized tables (`profiles`, `items`, `item_private_details`, `matches`, `verification_sessions`, `verification_secrets`, `recoveries`, `notifications`) with strict RLS policies.
   - Regular user requests use the anon key + user cookie session (`createServerClient`).
   - Sensitive agent operations (reading `item_private_details`, writing `verification_secrets`, creating cross-user `matches` and `notifications`) run inside validated Route Handlers using `createAdminClient()` (`SUPABASE_SERVICE_ROLE_KEY`) after verifying the caller's identity and authorization.
3. **Supabase Storage:** Uses one private bucket (`item-images`). No public anonymous URLs are permitted.

---

## 5. Gemini API Integration

- **SDK:** Official `@google/genai` server-side package using `GEMINI_API_KEY` (never prefixed with `NEXT_PUBLIC_`).
- **Default Model:** `gemini-2.5-flash` (configurable via `GEMINI_MODEL` environment variable for fast multimodal structured output).
- **Structured Outputs:** Every Gemini call requests `responseMimeType: "application/json"` with strict JSON schema guidance, followed by server-side `JSON.parse` and **Zod** validation.
- **Usage Points (Strictly Scoped Outside Item Creation):**
  1. **Detective Agent — Image Understanding & Extraction (`POST /api/items/[id]/analyze`):** Takes item image bytes (fetched server-side from Supabase Storage) + user title/description and returns `AiAttributesSchema`. Never called during `POST /api/items`.
  2. **Detective Agent — Semantic Similarity & Explanation (`POST /api/items/[id]/analyze` — Advisory Only):** Compares top deterministically scored candidates against the source item to identify semantic similarities (`ai_semantic_rating`: `'high' | 'medium' | 'low'`) and generate human-readable match explanations (only when Stage 1 succeeds within the time budget). Gemini output does **not** alter `deterministic_score` or ranking order.
  3. **Verification Agent — Question Generation (`POST /api/matches/[id]/verify`):** Reads decrypted `private_notes` (supplied by the finder) on the server to produce 3 concise ownership verification questions and canonical short answers (which are immediately hashed and discarded).

---

## 6. Image Upload Workflow

```mermaid
sequenceDiagram
    actor User
    participant Browser as Next.js Client
    participant API as POST /api/uploads
    participant Storage as Supabase Storage (item-images)

    User->>Browser: Selects image (JPEG/PNG/WebP, <= 4MB)
    Browser->>API: Multipart FormData (file + itemType)
    API->>API: Authenticate user via Supabase SSR
    API->>API: Validate size (<= 4MB) & inspect file magic bytes
    API->>Storage: Upload to path "{userId}/{uuid}.{ext}" (private bucket)
    Storage-->>API: Upload OK
    API-->>Browser: 201 Created { imagePath }
```

- **Image Access Control (`GET /api/items/[id]/image`):**
  - Permanent public image URLs are **never** exposed. All images reside in the private `item-images` bucket and are served only via authenticated requests returning 60-second signed URLs.
  - Authorization is always checked server-side **before** generating a 60-second signed URL:
    - **Item Reporter / Finder (`item.user_id === currentUser.id`):** Always allowed (the finder retains access to their own found-item photograph regardless of match or recovery state).
    - **Lost Item Reference Photos (`item.type === 'lost'`):** Authenticated users may request a 60-second signed URL to help confirm if they found the item.
    - **Found Item Photos (`item.type === 'found'`, when `currentUser.id !== item.user_id`):** **Strictly restricted.** Access is granted **only** to a verified owner who has a valid `recoveries` row linking `recoveries.owner_user_id === currentUser.id` via a `'verified'` match (`matches.found_item_id === item.id`) with `recoveries.status IN ('initiated', 'handover_scheduled', 'handover_confirmed_by_owner', 'handover_confirmed_by_finder', 'completed')`.
    - **Denied Cases (`403 FORBIDDEN`):** Cancelled recoveries (`recoveries.status === 'cancelled'`) and unverified claimants (no recovery, pending/locked verification, or suggested/dismissed/rejected matches) strictly receive `403 FORBIDDEN`.

---

## 7. Item Matching & Enrichment Workflow

Matching is intentionally decoupled into **two independent stages** inside the single Next.js monolith (no Redis, no external worker queue):

### Stage A: Immediate Deterministic Matching (Synchronous in `POST /api/items`, `< 2 s`)
1. **Atomic Persistence:** `POST /api/items` encrypts `private_notes` (required for `found`, optional for `lost`) and calls PostgreSQL RPC `public.create_item_with_private_details` so `items` (`ai_status = 'pending'`) and `item_private_details` commit atomically.
2. **Candidate Pre-Filtering (SQL):** Queries `items` where `type != X.type`, `status = 'open'`, `user_id != X.user_id`, and `event_date` is within a plausible window (for `lost`, `found.event_date >= lost.event_date - 2 days`; vice versa for `found`), limiting to top 25 recent candidates (prioritizing matching `category`).
3. **Authoritative Deterministic Scoring (`src/lib/matching/scoring.ts`):** Computes the primary, authoritative `0–100` `deterministic_score` from user-supplied metadata (and any existing `ai_attributes`) across explicit weighted rules:
   - Category match (`25 pts`)
   - Primary & secondary color match (`20 pts`)
   - Brand / model match (`20 pts`)
   - Distinguishing feature & keyword token overlap (`20 pts`)
   - Location token overlap (`10 pts`)
   - Event date proximity (`5 pts`)
4. **Immediate Match Persistence & Response:** Candidates with `deterministic_score >= 45` are upserted into `matches` (`status = 'suggested'`, `ai_semantic_rating = null`, deterministic fallback `explanation`) and trigger `match_found` notifications. `POST /api/items` returns `201 Created` immediately without calling Gemini.

### Stage B: Optional AI Enrichment (`POST /api/items/[id]/analyze`, `maxDuration = 60`)
1. **Client Trigger & Loading State:** After `POST /api/items` returns `201 Created`, the client navigates immediately to `/items/[id]` (where the item and deterministic matches are already visible). When `item.ai_status === 'pending'`, the client initiates `POST /api/items/[id]/analyze` while displaying an inline `"Analyzing item photo & details with AI..."` loading state; the user can continue viewing deterministic matches or navigate away without losing the saved report.
2. **Gemini Attribute Extraction (Stage 1):** Runs inside the Vercel function (`15 s` timeout, max 1 retry with `500 ms` backoff -> `<= 30.5 s`) to extract `AiAttributesSchema`, update `items.ai_attributes`, backfill empty structured fields, and set `ai_status = 'completed'`.
3. **Deterministic Re-Scoring:** Re-runs Stage A matching with the enriched attributes to discover or refine matches.
4. **Advisory Semantic Explanations (Stage 2 — Top 5 `>= 45`, Budget-Guarded):** Only runs if Stage 1 succeeded, qualifying matches exist, and elapsed request time is `< 30 s` (leaving `>= 18 s` margin inside Vercel's `60 s` limit). Uses a `15 s` timeout with **0 retries** (`<= 15 s`) to populate `ai_semantic_rating` and plain-English `explanation`. Gemini never modifies `deterministic_score` or ranking order (`deterministic_score DESC`). Total worst-case `/analyze` execution is **`<= 46 s`**, safely within `maxDuration = 60` on Vercel Hobby and Pro plans.
5. **Failure Tolerance & Retry:** If Gemini is slow, rate-limited, or invalid, `items.ai_status` is set to `'failed'`, Stage A deterministic matching still executes/persists with fallback explanations, and the endpoint returns `200 OK` without corrupting the item or matches. The UI shows `"AI analysis unavailable — showing deterministic matches"` with a manual **"Retry AI Analysis"** button.

---

## 8. Agent Orchestration

Agents are **modular TypeScript orchestrators** in `src/lib/agents/` invoked inside dedicated Next.js Route Handlers—not autonomous loops or external worker queues.

```mermaid
flowchart LR
    CreateItem["POST /api/items (< 2s)"] -->|Atomic RPC + Deterministic Match| DB[(PostgreSQL)]
    CreateItem -->|match_found| Notif["Notifications"]

    AnalyzeItem["POST /api/items/[id]/analyze (<= 46s, maxDuration=60)"] --> DA["Detective Agent (Gemini + Re-score)"]
    DA -->|Updates ai_attributes & matches| DB
    DA -->|match_found| Notif

    StartVerify["POST /api/matches/[id]/verify (Question Gen, maxDuration=60)"] --> VA["Verification Agent"]
    VA -->|Reads encrypted private details| DB
    VA -->|Writes questions + scrypt hashes| DB

    SubmitVerify["POST /api/verifications/[id]/submit (Answer Check, < 500ms, No Gemini)"] --> VerifyCheck["Atomic RPC + scrypt Check (>= 2/3, max 3)"]
    VerifyCheck -->|Passed| RA["Recovery Agent"]
    RA -->|Creates recovery + notifies both| DB

    UpdateRecovery["PATCH /api/recoveries/[id]"] --> RA
    RA -->|Updates recovery & item status| DB
```

---

## 9. Error Handling Strategy

- **Structured Error Envelope:** All Route Handlers return consistent JSON errors:
  `{ "error": { "code": "VALIDATION_ERROR", "message": "...", "details": ... } }`
- **AI Resilience & Vercel Duration Guard:**
  - Gemini calls use `AbortSignal.timeout(15000)` (`15 s` timeout). Stage 1 attribute extraction and verification question generation permit at most 1 retry (`500 ms` backoff) on transient `429`/`503` errors (`<= 30.5 s`). Optional Stage 2 advisory match explanations use **0 retries** and are skipped if `< 18 s` remains in the request budget, keeping `POST /api/items/[id]/analyze` bounded to **`<= 46 s`** within Vercel's `maxDuration = 60`.
  - Because `POST /api/items` never calls Gemini, AI outages or slow responses **never** block item creation or initial deterministic matching.
  - In `POST /api/items/[id]/analyze`, malformed, timed-out, or Zod-invalid Gemini output sets `items.ai_status = 'failed'`, logs a structured warning without secrets, and still runs deterministic metadata matching with fallback explanations (`200 OK` graceful degradation).
  - Verification is split cleanly into two separate operations:
    1. **Question Generation (`POST /api/matches/[id]/verify`):** Uses Gemini only when creating a *new* challenge from unstructured `private_notes` (existing `'pending'` sessions return immediately without Gemini). If Gemini fails while generating a new challenge, returns `503 AI_UNAVAILABLE` without persisting partial state—rather than falling back to weak public-field questions or leaking raw `private_notes`.
    2. **Answer Submission (`POST /api/verifications/[id]/submit`):** Executes **zero Gemini calls** (`< 500 ms`), verifying answers strictly via PostgreSQL atomic attempt claiming + deterministic `scrypt` (`>= 2/3` pass, max 3 attempts), so Gemini outages never prevent verifying an active session.
- **Atomicity, Idempotency & Concurrency:**
  - `POST /api/items` commits `items` and `item_private_details` atomically via `public.create_item_with_private_details` RPC, backed by PostgreSQL `DEFERRABLE INITIALLY DEFERRED` constraint triggers so a `found` item can never exist without valid encrypted private details.
  - `matches` enforces `UNIQUE(lost_item_id, found_item_id)` via upsert.
  - `verification_sessions` enforces concurrency-safe verification via two PostgreSQL RPCs:
    1. `public.claim_verification_attempt` atomically verifies `status = 'pending' AND attempts_used < max_attempts` (`max_attempts = 3`), increments `attempts_used`, and acquires a short-lived single-flight attempt lease (`attempt_lock_token`, `attempt_locked_until = now() + 10s`), returning `409 CONFLICT` to overlapping submissions so a failing attempt cannot race ahead of a passing attempt.
    2. After deterministic `scrypt` validation in Node.js, `public.finalize_verification_attempt` locks `verification_sessions` and `matches` (`FOR UPDATE`), verifies `attempt_lock_token`, guards terminal states (`'passed'` and `'locked'` can never be overwritten), atomically transitions `verification_sessions.status` and `matches.status` together (`'passed'`/`'verified'` or `'locked'`/`'rejected'`), and idempotently creates the `recoveries` row (`ON CONFLICT (match_id) DO NOTHING`).

---

## 10. Architectural Decisions & Trade-offs

| Decision | Chosen Approach | Alternative Considered | Rationale & Trade-off |
| :--- | :--- | :--- | :--- |
| **Deployment Platform** | **Vercel** (Next.js App Router, Node.js runtime, `maxDuration = 60` on AI routes) as the official final platform | Self-managed container hosting or separate Express API | Zero-config Next.js deployment, automatic Preview/Production URLs, and native Node.js function execution with zero container boilerplate. Trade-off: AI Route Handlers must stay strictly under the `60 s` `maxDuration` budget (`<= 46 s` enforced). |
| **Application Topology** | Single Next.js App Router monolith | Separate Express API + worker queue | Eliminates cross-service deployment, CORS, and solo-dev maintenance overhead. Each Gemini operation runs inside its own bounded Route Handler (`POST /api/items/[id]/analyze`, `POST /api/matches/[id]/verify`). |
| **Matching Architecture** | SQL pre-filter + immediate deterministic scoring on `POST /api/items` + follow-up Gemini enrichment on `/analyze` | Synchronous Gemini during item creation, or blending AI confidence (`25%`) into score, or Pinecone/pgvector | Keeps item creation + deterministic matching `< 2 s` (`< 5 s` target) and 100% resilient when Gemini is slow or down; AI confidence is uncalibrated and excluded from numeric scoring. |
| **Verification Answer Storage** | Salted `scrypt` hashes in isolated `verification_secrets` table | Storing plaintext answers or letting an LLM judge raw claimant answers directly | Satisfies strict security rules (zero plaintext answers) and prevents prompt-injection attacks by claimants. Trade-off: questions must target concise 1–3 word / digit answers rather than long essays. |
| **Found Image Privacy** | Private bucket + server-authorized 60s signed URLs restricted to finder or verified owner with non-cancelled recovery | Public Storage URLs or post-verification permanent unlock | Prevents fraudsters from reading clues off the found-item photo and immediately revokes owner access if a recovery is `'cancelled'`. |
| **Decoupled AI Orchestration** | Immediate deterministic response on `POST /api/items` (`< 2 s`) + client-triggered `/api/items/[id]/analyze` (`<= 46 s` bounded) + manual retry | Background queue / Redis / BullMQ, or blocking `POST /api/items` on Gemini | Zero extra infrastructure (no Redis or worker service), avoids serverless background-promise termination on Vercel, and guarantees report submission is never blocked by Gemini timeouts. |
