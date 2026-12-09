# Fetchly — Lost. Found. Reconnected.

**An AI-powered, privacy-first Lost & Found platform that helps people reconnect with their missing belongings.**

[![Next.js](https://img.shields.io/badge/Next.js-App_Router-black?logo=next.js)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-blue?logo=typescript)](https://www.typescriptlang.org/)
[![Supabase](https://img.shields.io/badge/Database-Supabase-3ECF8E?logo=supabase)](https://supabase.com/)
[![Google Gemini](https://img.shields.io/badge/AI-Google_Gemini-4285F4?logo=google)](https://ai.google.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Styling-Tailwind_CSS-06B6D4?logo=tailwindcss)](https://tailwindcss.com/)

Deployed Link - https://fetchly-kohl-five.vercel.app/

---

## Overview

Losing a personal belonging can be frustrating. Finding an item without knowing its owner can be equally difficult. Traditional Lost & Found systems often depend on scattered social media posts, unorganized public listings, and manual communication. These approaches make it difficult to identify genuine matches and can expose personal information to strangers.

**Fetchly** addresses this problem through an intelligent Lost & Found platform that combines deterministic item matching, AI-powered image understanding, encrypted private information, and secure ownership verification.

Instead of simply comparing item titles, Fetchly analyzes multiple attributes to identify potential matches. It uses Google Gemini to enrich item descriptions and provide additional semantic insights, while a deterministic scoring engine remains responsible for the authoritative match score.

The platform also protects sensitive information by keeping finder-only notes encrypted and requiring ownership verification before private recovery information can be accessed.

**Our goal:** Make finding lost belongings more organized, reliable, and privacy-conscious.

## The Problem We Solve

Existing Lost & Found processes have several limitations:

- **Scattered reporting:** Lost and found information is distributed across different platforms and communities.
- **Weak matching:** Similar item descriptions do not necessarily mean two reports refer to the same belonging.
- **False ownership claims:** Someone may claim an item without knowing its identifying details.
- **Privacy risks:** Publicly sharing photographs and identifying information can expose valuable personal details.
- **Unstructured recovery:** Even after finding a potential match, coordinating a safe handover can be difficult.

Fetchly brings reporting, intelligent matching, ownership verification, and recovery coordination into one platform.

## Key Features

### 1. Intelligent Lost & Found Reporting

Users can submit lost and found reports with:

- Item name and description.
- Category and identifying attributes.
- Last-seen or found location.
- Relevant dates.
- Item photographs.

Images are validated for supported formats and size before being uploaded to private storage.

### 2. Deterministic Matching Engine

Fetchly evaluates potential matches using six dimensions:

| Matching Parameter | Purpose |
|---|---|
| Category | Checks whether the reported items belong to the same category. |
| Color | Compares their visual color attributes. |
| Brand / Model | Identifies similarities in brand or model information. |
| Features | Compares distinctive item characteristics. |
| Location | Evaluates geographical proximity. |
| Date Proximity | Considers the time difference between reports. |

Each dimension contributes to a deterministic matching score between **0 and 100**.

This score is the authoritative matching result. Gemini-generated explanations and semantic assessments provide additional context but do not replace the deterministic score.

### 3. Google Gemini AI Integration

Fetchly integrates Google's Gemini model through the official `@google/genai` SDK.

The AI integration supports:

- Multimodal item understanding using uploaded images and item descriptions.
- Extraction of normalized visual attributes.
- Additional semantic evaluation of potential matches.
- AI-assisted generation of ownership verification questions.

All Gemini requests execute on the server. API credentials are never exposed to the browser.

AI responses are validated before being used by the application. Requests have bounded execution times and retry handling.

### 4. Privacy-First Ownership Verification

A potential match should not automatically mean that someone owns an item.

Fetchly introduces an additional ownership verification stage:

1. Finder-only information is collected separately from public item details.
2. Private notes are encrypted using AES-256-GCM.
3. Verification questions are generated using the private information.
4. Accepted answers are stored as salted `scrypt` hashes.
5. The claimant must correctly answer at least 2 out of 3 questions.
6. Verification attempts are restricted to a maximum of three.

PostgreSQL functions manage verification attempt locking and finalization atomically to prevent concurrent attempts from bypassing the limits.

### 5. Secure Recovery Coordination

After successful ownership verification, Fetchly supports structured recovery coordination.

- Owner and finder can coordinate a handover.
- Counterpart contact information becomes available through authorized recovery flows.
- Private image access is provided through short-lived signed URLs.
- Both parties must confirm the handover.
- The recovery is marked as completed only after the required confirmations.

The system restricts private image access to eligible, verified, non-cancelled recoveries.

### 6. Controlled Demo Mode

Fetchly currently includes a controlled No-Auth Demo Mode for hackathon evaluation.

It provides two fixed demonstration personas:

| Persona | Name | Role |
|---|---|---|
| Item Owner | Maya Lin | Reports lost items and verifies ownership. |
| Finder | Devon Patel | Reports found items and coordinates recovery. |

Evaluators can switch between the personas to experience the complete workflow without email confirmation.

**Important:** Demo Mode is intended for demonstration purposes. It is not a production multi-user authentication system. Visitors to a publicly deployed demo can switch between the two demonstration personas.

Setting `FETCHLY_DEMO_MODE=false` restores the Supabase Auth enforcement path.

---

## How Fetchly Works

The application follows a three-agent backend workflow.

### 1. Detective Agent

**Purpose:** Discover potential matches between lost and found reports.

- Processes submitted item information.
- Calculates deterministic matching scores.
- Uses Gemini for additional image understanding and semantic evaluation.
- Generates potential matches for review.

**Main implementation:** `src/lib/agents/detective.ts`

### 2. Verification Agent

**Purpose:** Establish whether a claimant is the legitimate owner.

- Accesses encrypted finder-only information on the server.
- Generates ownership verification questions.
- Hashes accepted answers using salted `scrypt`.
- Validates submitted answers.
- Enforces atomic attempt limits.

**Main implementation:** `src/lib/agents/verification.ts`

### 3. Recovery Agent

**Purpose:** Coordinate the return of a matched item.

- Manages recovery states.
- Controls access to private recovery information.
- Supports handover scheduling.
- Requires confirmation from both parties.
- Updates the final recovery status.

**Main implementation:** `src/lib/agents/recovery.ts`

### Complete Workflow

```mermaid
flowchart TD
    A["Owner reports a lost item"] --> B["Finder reports a found item"]
    B --> C["Detective Agent"]
    C --> D["Deterministic Matching Score"]
    D --> E["Gemini AI Enrichment"]
    E --> F["Potential Match"]
    F --> G["Ownership Verification"]
    G --> H{"Verification Passed?"}
    H -->|No| I["Access Remains Restricted"]
    H -->|Yes| J["Recovery Coordination"]
    J --> K["Owner Confirms Handover"]
    K --> L["Finder Confirms Handover"]
    L --> M["Item Marked Recovered"]
```

---

## Technology Stack

| Technology | Usage |
|---|---|
| Next.js App Router | Full-stack application and API routes |
| TypeScript | Type-safe development |
| React | Interactive user interface |
| Tailwind CSS | Responsive styling |
| Supabase PostgreSQL | Relational database |
| Supabase Auth | Authentication enforcement outside Demo Mode |
| Supabase Storage | Private item image storage |
| Google Gemini | Multimodal understanding and semantic AI |
| `@google/genai` | Gemini SDK |
| Zod | Input and AI response validation |
| Node.js Crypto | AES-256-GCM encryption and `scrypt` hashing |
| Vitest | Unit and integration testing |
| Vercel | Deployment platform |

## Architecture and Security

Fetchly uses a single Next.js application rather than a collection of independent backend services.

```mermaid
flowchart TD
    U["Web Application"] --> N["Next.js App Router"]
    N --> API["Server-side API Routes"]
    API --> A["Detective Agent"]
    API --> V["Verification Agent"]
    API --> R["Recovery Agent"]
    A --> G["Google Gemini API"]
    A --> DB["Supabase PostgreSQL"]
    V --> DB
    R --> DB
    API --> S["Private Supabase Storage"]
```

### Security Controls

| Area | Implementation |
|---|---|
| Database access | Supabase Row Level Security and role-specific grants |
| Private notes | AES-256-GCM encryption |
| Verification answers | Salted `scrypt` hashes |
| Verification attempts | Atomic PostgreSQL attempt leases |
| Image storage | Private Supabase Storage bucket |
| Image validation | MIME and magic-byte checks |
| Signed image URLs | Short-lived, 60-second access |
| API validation | Zod schemas |
| Secret management | Server-only environment variables |
| AI requests | Server-side execution with timeouts and bounded retries |

The Supabase service-role key, Gemini API key, and encryption key must never be exposed to client-side code or committed to the repository.

---

## Project Structure

```text
fetchly/
│
├── docs/
│   ├── PRD.md
│   ├── SYSTEM_ARCHITECTURE.md
│   ├── DATABASE_SCHEMA.md
│   ├── API_SPECIFICATION.md
│   ├── AI_AGENT_DESIGN.md
│   ├── SECURITY_AND_PRIVACY.md
│   ├── TESTING_AND_DEPLOYMENT.md
│   └── IMPLEMENTATION_PLAN.md
│
├── src/
│   ├── app/
│   │   ├── api/
│   │   ├── dashboard/
│   │   ├── report/
│   │   ├── items/
│   │   ├── matches/
│   │   ├── verifications/
│   │   └── recoveries/
│   │
│   ├── components/
│   │   ├── dashboard/
│   │   ├── items/
│   │   ├── layout/
│   │   ├── matches/
│   │   ├── recoveries/
│   │   └── ui/
│   │
│   └── lib/
│       ├── agents/
│       ├── crypto/
│       ├── demo/
│       ├── gemini/
│       ├── matching/
│       ├── supabase/
│       └── validators/
│
├── supabase/
│   └── migrations/
│       ├── 001_initial_schema.sql
│       └── 002_schema_grants.sql
│
├── tests/
│   ├── integration/
│   ├── security/
│   └── unit/
│
├── .env.example
├── .gitignore
├── package.json
├── README.md
└── tsconfig.json
```

---

## Getting Started

### Prerequisites

Before running Fetchly locally, make sure you have:

- Node.js installed.
- npm installed.
- A Supabase project.
- A Google Gemini API key.
- Git installed.

### 1. Clone the Repository

```bash
git clone https://github.com/rajtilak123/fetchly.git
cd fetchly
```

### 2. Install Dependencies

```bash
npm install
```

### 3. Configure Environment Variables

Create a local environment file:

```bash
cp .env.example .env.local
```

On Windows PowerShell, you can use:

```powershell
Copy-Item .env.example .env.local
```

Configure the following variables:

| Variable | Description |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase publishable/anonymous key |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only Supabase service-role key |
| `GEMINI_API_KEY` | Google Gemini API key |
| `GEMINI_MODEL` | Gemini model; defaults to `gemini-2.5-flash` |
| `DATA_ENCRYPTION_KEY` | 64-character hexadecimal encryption key |
| `NEXT_PUBLIC_APP_URL` | Application URL |
| `FETCHLY_DEMO_MODE` | `true` for the controlled demonstration mode; `false` for Supabase Auth enforcement |

**Security note:** Never commit `.env.local` or share your private credentials. Use `.env.example` as the configuration template.

### 4. Configure Supabase

Create a Supabase project and configure the database.

Open the Supabase SQL Editor and execute the migrations in this order:

1. `supabase/migrations/001_initial_schema.sql`
2. `supabase/migrations/002_schema_grants.sql`

Create a Storage bucket with these settings:

| Setting | Value |
|---|---|
| Bucket name | `item-images` |
| Visibility | Private |
| Maximum file size | 4 MB |
| Allowed formats | JPEG, PNG, WebP |

### 5. Configure Google Gemini

Obtain an API key through [Google AI Studio](https://aistudio.google.com/).

Add it to `.env.local`:

```env
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-2.5-flash
```

Keep this key server-side.

### 6. Generate the Encryption Key

Generate a cryptographically secure 32-byte key and encode it as 64 hexadecimal characters.

For example, using Node.js:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Add the generated value to `.env.local`:

```env
DATA_ENCRYPTION_KEY=your_64_character_hex_key
```

Do not use a publicly shared or hardcoded encryption key.

### 7. Run the Application

Start the development server:

```bash
npm run dev
```

Open:

```text
http://localhost:3000
```

---

## Testing and Quality Checks

Fetchly includes automated tests for its core business logic, security-sensitive operations, and application workflows.

Run the following commands:

| Command | Purpose |
|---|---|
| `npm run typecheck` | TypeScript type checking |
| `npm run lint` | Code quality and lint checks |
| `npx vitest run` | Automated test suite |
| `npm run build` | Production build validation |
| `npm run dev` | Start local development server |

### Current Verification Results

The latest reported local verification:

| Check | Result |
|---|---|
| TypeScript | Passed |
| ESLint | Passed |
| Vitest | 49 tests passed across 16 files |
| Production build | Passed |
| Static client bundle secret scan | Zero secret-pattern hits |

The test suite uses mocked Supabase, Gemini, and framework boundaries for many integration scenarios, alongside real cryptographic and deterministic matching logic.

**Testing limitation:** Passing automated tests does not establish that every external service integration works in every deployment environment. Live Supabase and Gemini behavior should be verified separately.

---

## Design Philosophy

Fetchly follows an **Editorial Utility × Modern Consumer Technology** design direction.

The interface uses:

- Warm ivory backgrounds.
- Strong, readable typography.
- Clear information hierarchy.
- Restrained orange accents.
- Accessible interactive controls.
- Responsive layouts.

The intention is to make a potentially stressful experience—losing a personal belonging—feel clear, organized, and trustworthy.

## Assumptions and Limitations

- Demo Mode uses two fixed demonstration personas and is not suitable as production authentication.
- Public item attributes are used for matching; private finder notes are reserved for ownership verification.
- Gemini output is advisory and does not independently establish ownership.
- Deterministic matching scores are authoritative within the matching system.
- Recovery coordination depends on successful ownership verification and required handover confirmations.
- Live service availability depends on valid Supabase and Gemini configuration.

## Future Improvements

Potential areas for future development include:

- Production-grade user authentication and account management.
- Real-time notifications for newly discovered matches.
- More advanced location-aware matching.
- Multilingual reporting and conversational assistance.
- Improved moderation and abuse prevention.
- Analytics for recovery success and platform usage.

These are future directions, not claims about existing functionality.

---

## Project Links

- **GitHub Repository:** https://github.com/rajtilak123/fetchly
- **Live Application:** Add the verified deployment URL here.
- **Demo:** Use the Owner and Finder personas in Demo Mode.

## Challenge Vertical

**Lost & Found — AI-powered item discovery and recovery.**

Fetchly demonstrates how AI-assisted understanding, deterministic decision-making, privacy-preserving verification, and structured recovery coordination can address a practical everyday problem.

---

## Built With Purpose

Fetchly is built around one simple idea:

**Finding a lost belonging should be easier. Proving ownership should be safer. Returning it should be simpler.**

*Lost. Found. Reconnected.*
