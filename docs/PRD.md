# Product Requirements Document (PRD) — Fetchly

**Tagline:** *"Lost. Found. Reconnected."*  
**Project Type:** AI-Powered Lost and Found Platform (PromptWars Hackathon)  
**Version:** 1.0 (Phase 1 Documentation)  
**Team:** Solo Developer  

> **Hackathon MVP Mode Note:** For live demonstration without email verification setup, Fetchly runs in a controlled **No-Auth Demo Mode** (`FETCHLY_DEMO_MODE=true`) using two server-assigned personas (**Item Owner** and **Finder**) switchable from the navigation bar, leading directly from `/` to `/dashboard`. This demo mode does not represent production multi-user authentication; setting `FETCHLY_DEMO_MODE=false` restores full Supabase Auth login. All privacy controls—AES-256-GCM encrypted notes, `scrypt` verification hashes, private image signed URLs, and RLS schema protections—remain fully enforced.

---

## 1. Product Overview

**Fetchly** is a full-stack, AI-powered Lost and Found web platform built to help individuals recover lost belongings quickly, safely, and without leaking sensitive ownership details.

Traditional lost-and-found boards rely on unstructured free-text posts and public photo galleries. Finders struggle to describe items accurately, owners struggle to search inconsistent listings, and public photos or detailed descriptions often allow bad actors to fraudulently claim items they do not own.

Fetchly solves this using a three-agent workflow running inside a single Next.js application backed by Supabase and Google Gemini:
1. **Detective Agent** — Understands uploaded item images, extracts structured visual attributes, ranks potential matches using a deterministic backend scoring engine as the authoritative score, and uses Gemini to surface semantic similarities and clear explanations.
2. **Verification Agent** — Generates 3 targeted ownership verification questions strictly from private details supplied by the finder, protects sensitive information, and validates claimant answers securely using salted cryptographic hashes (never plaintext).
3. **Recovery Agent** — Coordinates post-verification handover scheduling, sends in-app notifications, tracks mutual handover confirmation, and transitions items to `recovered`.

---

## 2. Problem Statement

People lose everyday valuables (electronics, wallets, keys, bags, IDs, accessories) on campuses, in transit hubs, offices, and public venues. Existing solutions fail in three critical ways:

1. **High Reporting Friction & Poor Metadata:** Users under stress write vague descriptions (*"black bag lost near cafe"*). Without structured attributes (brand, model, color, material, distinguishing marks), keyword search misses obvious matches.
2. **Unsafe Public Exposure:** Posting unredacted photos or full descriptions of found items lets opportunistic claimants pretend to be the owner by repeating details already visible on the listing.
3. **Broken Handoff & No Accountability:** Once a potential match is spotted in a forum or chat group, there is no structured ownership challenge, no privacy boundary before proof of ownership, and no state tracking through handover completion.

---

## 3. Proposed Solution

Fetchly introduces a structured, privacy-first recovery pipeline:

- **Guided Lost & Found Reporting:** Users submit item reports with an image, basic context (category, general location, date), and private ownership details (required and atomically persisted for `found` reports, optional for `lost` reports — e.g., contents of a wallet, engraving, lock-screen text, partial serial number).
- **Decoupled AI Attribute Extraction (Detective Agent):** Item creation (`POST /api/items`) persists the report and executes fast deterministic matching immediately (`< 2 s`) without waiting on external AI calls. After navigating to `/items/[id]`, the client invokes `POST /api/items/[id]/analyze` (`maxDuration = 60`, bounded `<= 46 s`) to run server-side Google Gemini Vision/text extraction into normalized JSON attributes (`category`, `brand`, `model`, `primary_color`, `secondary_color`, `material`, `distinguishing_features`, `visible_text`, `summary`) and re-run matching while showing an inline loading indicator.
- **Deterministic Ranking + AI-Assisted Explanations:** A deterministic backend scoring engine computes the primary, authoritative match score (`0–100`) across category, color, brand, attribute overlap, location, and date proximity, and runs independently of Gemini. When available, Gemini assists during enrichment by identifying semantic similarities and writing human-readable explanations—clearly labeled as AI-assisted suggestions and never treated as proof of ownership.
- **Privacy-Preserving Verification (Verification Agent):** Found-item images and `item_private_details` remain hidden from prospective claimants. When an owner initiates a claim on a match, the Verification Agent generates 3 concise ownership questions from the finder's private details whose expected answers are immediately salted and hashed (`scrypt`) in `verification_secrets`. Only upon passing (`>= 2/3` correct within `3` attempts) does a valid recovery relationship unlock contact details and the found-item photo (revoked if the recovery is cancelled).
- **Tracked Recovery Workflow (Recovery Agent):** A dedicated recovery record tracks scheduling, handover location/time, and dual confirmation by both owner and finder, supported by real-time-ready in-app notifications.

---

## 4. Target Users

| User Segment | Description | Primary Needs |
| :--- | :--- | :--- |
| **Item Owners (Losers)** | Individuals who have lost a personal item and want to find and reclaim it safely. | Fast reporting, automated match discovery, clear match explanations, safe handover. |
| **Finders (Good Samaritans / Desk Staff)** | Individuals or venue staff who find an unattended item and want to return it to its rightful owner without handling spam claims. | Quick photo-first reporting, confidence that the claimant is the true owner, structured handover tracking. |

---

## 5. User Personas

### Persona A: Maya — The University Student (Owner)
- **Context:** Left her matte-black wireless headphone case with a small scuff and a specific sticker inside the outer pouch at a campus library.
- **Pain Point:** Scrolling through dozens of campus chat threads and generic *"found headphones"* posts; worried someone else will claim them if she posts too many details.
- **Fetchly Value:** Uploads a reference photo of her headphones, adds a private note about the sticker inside the pouch, and receives a ranked match notification with an explanation and a 3-question verification challenge.

### Persona B: Aarav — The Café Barista / Commuter (Finder)
- **Context:** Finds a brown leather bifold wallet near a transit stop containing a transit pass and a gym card.
- **Pain Point:** Does not want to post photos of cards/IDs online or deal with 10 strangers messaging *"that's mine"* without proof.
- **Fetchly Value:** Snaps one photo, enters brief private notes on what is inside, and lets Fetchly's Detective and Verification agents screen matches automatically before ever sharing his contact info.

---

## 6. Main User Journeys

### Journey 1: Lost Item Reporting & Match Discovery (Owner)
```mermaid
flowchart LR
    A[Sign In] --> B[Create Lost Report + Upload Photo]
    B --> C[Immediate Deterministic Matching < 2s]
    C --> D[201 Created -> Navigate to Item Page]
    D --> E[Client Calls /analyze with Loading Badge]
    E --> F[Review Ranked Matches & Explanations]
```

### Journey 2: Found Item Reporting & Privacy Protection (Finder)
1. Finder signs in and opens **Report Found Item**.
2. Finder uploads an item photo (stored in private Supabase Storage, with no permanent public URL) and enters required private verification details (e.g., *"Red gym tag inside zip pocket"*).
3. Server encrypts `private_notes` (`AES-256-GCM`), atomically persists `items` + `item_private_details` in a single database transaction, runs fast deterministic matching immediately against open `lost` reports, and returns `201 Created` (`ai_status = 'pending'`) without calling Gemini.
4. The client navigates to `/items/[id]` (with deterministic matches already visible) and triggers `POST /api/items/[id]/analyze` while displaying an AI analysis loading state to extract visual `ai_attributes`, refresh deterministic matches, and add advisory explanations; the finder's photo and private notes stay hidden from claimants until ownership verification creates a valid non-cancelled recovery.

### Journey 3: Ownership Verification & Recovery Handover
```mermaid
flowchart TD
    A[Owner Selects Ranked Match] --> B[Click 'Verify Ownership']
    B --> C[Verification Agent Generates 3 Questions]
    C --> D[Owner Submits Concise Answers]
    D --> E{All Required Answers Match Hashes?}
    E -- No & Attempts < 3 --> F[Decrement Remaining Attempts & Retry]
    E -- No & Attempts == 3 --> G[Session Locked + Match Rejected]
    E -- Yes --> H[Verification Passed]
    H --> I[Recovery Agent Creates Recovery Record]
    I --> J[Authorized Contact Info & Handover UI Unlocked]
    J --> K[Schedule Handover & Both Confirm]
    K --> L[Item & Recovery Marked 'Recovered / Completed']
```

---

## 7. Functional Requirements

| ID | Requirement | Priority |
| :--- | :--- | :--- |
| **FR-01** | **Authentication:** Users can register, sign in, and sign out using Supabase Auth (email/password) and manage basic profile details (`full_name`, `phone`). | Must Have |
| **FR-02** | **Lost Item Reporting:** Authenticated users can create, view, edit, and close `lost` item reports with title, description, category, location text, event date, optional image, and optional private details. | Must Have |
| **FR-03** | **Found Item Reporting:** Authenticated users can create, view, edit, and close `found` item reports with an image, general location, date, and required private verification details supplied by the finder (atomically committed with the item so no incomplete found report can exist). | Must Have |
| **FR-04** | **Secure Image Upload & Private Access:** Users can upload JPEG/PNG/WebP images (max 4 MB) validated server-side and stored in a private Supabase Storage bucket (`item-images`) with no permanent public URLs; access uses server-authorized 60-second signed URLs (`found` photos are accessible only to the finder or a verified owner with a recovery in `'initiated'`, `'handover_scheduled'`, `'handover_confirmed_by_owner'`, `'handover_confirmed_by_finder'`, or `'completed'` status; `'cancelled'` recoveries do not grant access). | Must Have |
| **FR-05** | **Decoupled Gemini Image Understanding:** Server-side Detective Agent analyzes item images and descriptions via Google Gemini API in a separate enrichment endpoint (`POST /api/items/[id]/analyze`) outside item creation, storing structured JSON attributes in `items.ai_attributes`. | Must Have |
| **FR-06** | **Failure-Tolerant AI & Manual Retry:** If Gemini is skipped, fails, or times out (`ai_status = 'failed'`), the report and its deterministic matches are already saved using user-provided metadata, and the UI lets the user retry analysis (`POST /api/items/[id]/analyze`) from the item page or dashboard. | Must Have |
| **FR-07** | **Intelligent Matching & Ranking:** Whenever a lost or found item is created (synchronously via deterministic matching) or enriched (asynchronously via Detective Agent), the engine evaluates opposite-type `open` items, ranks candidates using the authoritative deterministic scoring engine (`0–100`), and optionally adds Gemini semantic similarity signals and plain-English explanations. AI-assisted suggestions are clearly distinguished from verified matches. | Must Have |
| **FR-08** | **Verification Question Generation:** When an owner starts verification on a match, the Verification Agent generates 3 concise ownership questions based on private details supplied by the finder and stores only salted `scrypt` hashes of canonicalized answers. | Must Have |
| **FR-09** | **Secure Answer Validation:** Claimant answers are normalized (case, extra spaces, basic punctuation) and compared against stored hashes using constant-time comparison (`>= 2 of 3` correct required). Attempt limits (`max_attempts = 3`) are enforced atomically on the server to prevent concurrent bypass. | Must Have |
| **FR-10** | **Recovery Coordination:** Passing verification creates a `recoveries` record, unlocks counterpart contact details solely for the two matched users, and allows scheduling handover location/time plus dual confirmation (`owner` and `finder`). | Must Have |
| **FR-11** | **In-App Notifications:** Users receive notifications for `match_found`, `verification_requested`, `verification_passed`, `verification_failed`, `recovery_updated`, and `recovery_completed`, with unread counts and mark-as-read actions. | Must Have |
| **FR-12** | **User Dashboard:** Authenticated dashboard showing the user's lost/found reports, ranked matches, active verifications, recovery progress, and notifications. | Must Have |

---

## 8. Non-Functional Requirements

| Category | Requirement |
| :--- | :--- |
| **Security** | All Gemini API calls and encryption/hashing run strictly on the server. Zero API keys or plaintext verification answers are exposed to the client or stored in plaintext in the database. Row Level Security (RLS) is enabled on every table. |
| **Validation** | Every API request body, query param, and AI JSON response is strictly validated with **Zod** schemas before processing or persistence. |
| **Reliability & Graceful Degradation** | Deterministic matching executes independently of Gemini. If Gemini API is slow, rate-limited, or returns malformed JSON during enrichment, item creation is unaffected and deterministic matching (category, color, brand, location, date) still succeeds without crashing. |
| **Performance** | Standard CRUD endpoints and verification answer submission respond in `< 500 ms`. Item creation + deterministic matching (`POST /api/items`, zero Gemini calls) responds in `< 2 s` end-to-end (well within a `< 5 s` target). Gemini AI endpoints run outside the item creation path with `export const maxDuration = 60` on Vercel Node.js functions: `POST /api/items/[id]/analyze` runs Stage 1 extraction (`15 s` timeout, max 1 retry -> `<= 30.5 s`) plus optional Stage 2 advisory explanation (`15 s` timeout, 0 retries, skipped if `< 18 s` budget remains), bounding total worst-case duration to `<= 46 s` (typical `2–8 s`); `POST /api/matches/[id]/verify` runs a single Gemini call (`15 s` timeout, max 1 retry -> `<= 30.5 s`). Image uploads capped at 4 MB. |
| **Simplicity & Maintainability** | Single Next.js App Router codebase; zero microservices; modular TypeScript services under `src/lib/` tested with Vitest. |
| **Portability & Deployment** | Application runs on Node.js 20+ via Next.js App Router (`export const runtime = 'nodejs'` for API routes) and deploys to **Vercel** as the official production deployment platform, with `/api/health` for liveness verification. |

---

## 9. MVP Scope

Included in Phase 2 implementation:
- Email/password authentication (Supabase Auth) + user profile management.
- Create/View/Update/Delete lost & found reports with image upload (`4 MB` limit, JPEG/PNG/WebP).
- Server-side Detective Agent (Gemini Vision attribute extraction + deterministic match scoring + ranked explanations).
- Server-side Verification Agent (3-question challenge generation + salted `scrypt` answer verification + 3-attempt lockout).
- Server-side Recovery Agent (handover scheduling, status tracking, mutual confirmation).
- In-app notification center (polling/fetch on dashboard & navbar badge).
- Responsive UI built with Tailwind CSS, shadcn/ui, and Lucide icons.

---

## 10. Out-of-Scope Features (Post-MVP)

To keep the solo-developer hackathon timeline realistic and focused on quality, the following are explicitly **excluded** from the MVP:
- Real-time WebSocket chat / direct messaging threads (replaced by structured handover scheduling & authorized contact reveal post-verification).
- Vector databases (e.g., Pinecone, pgvector) or custom ML model training (deterministic attribute scoring + Gemini handles matching cleanly without extra infrastructure).
- Interactive map / GPS geofencing / live location tracking (MVP uses structured `location_text` + token overlap).
- Email, SMS, or push notifications (e.g., Resend, Twilio, FCM) — MVP uses in-app notifications only.
- OAuth social logins (Google/GitHub) — optional later via Supabase Auth, not required for MVP.
- Monetary rewards, escrow payments, or shipping integrations.
- Admin moderation dashboard or multi-tenant organization portals.
- Native mobile apps (iOS/Android).

---

## 11. Success Criteria

Fetchly MVP is considered complete and hackathon-ready when:
1. A new user can register, sign in, and view an empty dashboard with zero errors.
2. A finder can upload a photo of a found item + required private notes; the item and encrypted private notes are committed atomically, deterministic matching runs immediately, and optional Gemini enrichment extracts structured attributes without blocking report creation.
3. An owner can submit a lost item report; fast deterministic matching ranks the matching found item immediately (`< 2 s`) with a clear score breakdown, and optional Detective Agent enrichment adds semantic explanations with a clear distinction from verified matches.
4. The Verification Agent generates 3 relevant questions from the finder's private notes without leaking private notes or the found-item photo; submitting wrong answers fails safely (locking atomically on attempt 3 even under concurrent requests), and submitting at least 2 of 3 correct answers passes verification.
5. Upon verification pass, the Recovery Agent creates a recovery record, unlocks authorized contact info and the found-item 60-second signed URL for valid non-cancelled recovery statuses (denied if cancelled), and allows both users to confirm handover until status reaches `completed` / `recovered`.
6. All Vitest unit and route-handler tests pass (`npm test`), `npm run build` succeeds cleanly, zero secrets or plaintext verification answers appear in the client bundle or database, and the app is deployed to a live **Vercel production URL** passing `/api/health`.
