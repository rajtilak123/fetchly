# Fetchly — AI-Powered Lost & Found Platform

**Tagline:** *Lost. Found. Reconnected.*

Fetchly is a privacy-first Lost & Found platform built with **Next.js App Router**, **TypeScript**, **Tailwind CSS**, **Supabase (PostgreSQL + RLS + Private Storage)**, and **Google Gemini (`@google/genai`)**. It eliminates unredacted public photo galleries and false ownership claims by pairing fast deterministic matching with encrypted finder notes and salted cryptographic (`scrypt`) ownership challenges.

> **Hackathon MVP Notice — Controlled No-Auth Demo Mode:**  
> Fetchly currently defaults to a controlled **No-Auth Demo Mode** (`FETCHLY_DEMO_MODE=true`) with two fixed server-assigned personas (**Item Owner: Maya Lin** and **Finder: Devon Patel**) so evaluators can walk through the full recovery workflow without email confirmation friction. **This demo mode is not a production multi-user authentication system.** Setting `FETCHLY_DEMO_MODE=false` (or `FETCHLY_AUTH_MODE=supabase`) restores strict Supabase Auth enforcement (`401 UNAUTHORIZED` when unauthenticated).

---

## Core Architecture & Security Controls

1. **Three-Agent Backend Workflow**
   - **Detective Agent (`src/lib/agents/detective.ts`):** Item submission (`POST /api/items`) runs immediate deterministic scoring (`0–100` across category, color, brand/model, features, location, and date proximity). Optional multimodal Gemini enrichment (`POST /api/items/[id]/analyze`) runs server-side with bounded timeouts (`15s` per request, `maxDuration = 60` on Vercel) to extract normalized public visual attributes and advisory semantic explanations.
   - **Verification Agent (`src/lib/agents/verification.ts`):** Decrypts finder `private_notes_encrypted` strictly in server memory, generates 3 concise ownership questions via Gemini (`POST /api/matches/[id]/verify`), salts and hashes accepted answers with `scrypt` into `verification_secrets`, and validates owner answers deterministically (`POST /api/verifications/[id]/submit`) using atomic PostgreSQL attempt leases (`claim_verification_attempt` / `finalize_verification_attempt`, max 3 attempts, 2/3 threshold).
   - **Recovery Agent (`src/lib/agents/recovery.ts`):** Tracks handover scheduling, unlocks counterpart contact details and a 60-second signed private Storage URL (`GET /api/items/[id]/image`) only for valid non-cancelled recoveries, requires dual handover confirmation by both owner and finder, and revokes access upon completion or cancellation.
2. **Database Integrity & Privacy**
   - `item_private_details` stores required AES-256-GCM encrypted notes for `found` items atomically via `create_item_with_private_details` and deferrable PostgreSQL constraint triggers.
   - Private item photographs are stored in the private `item-images` bucket with magic-byte validation (`JPEG`, `PNG`, `WebP`, max `4 MB`).
   - All secrets (`SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `DATA_ENCRYPTION_KEY`) are protected with `import 'server-only'`.

---

## Project Structure

- `src/app/` — Next.js App Router landing page, workspace pages (`/dashboard`, `/report/*`, `/items/*`, `/matches/*`, `/verifications/*`, `/recoveries/*`), and API Route Handlers under `src/app/api/`
- `src/components/` — Editorial Utility UI components, accessible primitives, and the navbar Demo Persona switcher
- `src/lib/` — Agents, crypto (`AES-256-GCM`, `scrypt`), deterministic scoring, Gemini client, Supabase SSR/admin clients, demo persona registry, and Zod validators
- `supabase/migrations/` — PostgreSQL schema, RLS policies, atomic RPCs ([`001_initial_schema.sql`](supabase/migrations/001_initial_schema.sql)), and role privilege grants ([`002_schema_grants.sql`](supabase/migrations/002_schema_grants.sql))
- `docs/` — Phase 1 & Demo Mode specifications (`PRD.md`, `SYSTEM_ARCHITECTURE.md`, `DATABASE_SCHEMA.md`, `API_SPECIFICATION.md`, `AI_AGENT_DESIGN.md`, `SECURITY_AND_PRIVACY.md`, `TESTING_AND_DEPLOYMENT.md`, `IMPLEMENTATION_PLAN.md`)
- `tests/` — Vitest unit, security, and integration tests (including full mocked end-to-end workflow coverage)

---

## Setup & Local Development

### 1. Environment Configuration

Copy `.env.example` to `.env.local` and supply your own credentials:

```bash
cp .env.example .env.local
```

Required variables:
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (server-only)
- `GEMINI_API_KEY` (server-only)
- `GEMINI_MODEL` (defaults to `gemini-2.5-flash`)
- `DATA_ENCRYPTION_KEY` (64-character hex string / 32 bytes, server-only)
- `NEXT_PUBLIC_APP_URL` (`http://localhost:3000` locally)
- `FETCHLY_DEMO_MODE` (`true` for Demo Mode, `false` for Supabase Auth mode)

### 2. Supabase Database & Storage Setup

1. Run [`supabase/migrations/001_initial_schema.sql`](supabase/migrations/001_initial_schema.sql) in the Supabase SQL Editor.
2. Run [`supabase/migrations/002_schema_grants.sql`](supabase/migrations/002_schema_grants.sql) in the Supabase SQL Editor to ensure `service_role` and `authenticated` table grants are applied cleanly.
3. Create a **private** Supabase Storage bucket named `item-images`.

### 3. Install, Verify & Run

```bash
npm install
npm run typecheck
npm run lint
npx vitest run
npm run build
npm run dev
```

---

## Verification Status

- **Static & Test Suite (`npm run typecheck`, `npm run lint`, `npx vitest run`, `npm run build`):** Verified locally with 16 test files / 49 tests passing using mocked Supabase/Gemini/cookie boundaries and real cryptographic & deterministic matching modules.
- **Live Cloud Verification:** Full end-to-end execution against live Supabase and Google Gemini requires applying both SQL migrations, provisioning the private `item-images` bucket, and setting valid credentials in `.env.local`.
