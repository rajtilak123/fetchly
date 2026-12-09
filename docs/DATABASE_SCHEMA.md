# Database Schema Document — Fetchly

**Database Engine:** Supabase PostgreSQL (PostgreSQL 15+)  
**Storage:** Supabase Storage  
**Version:** 1.0 (Phase 1 Documentation)  

---

## 1. Entity-Relationship Overview

Fetchly uses **8 normalized PostgreSQL tables** designed for minimal complexity and strict separation between public/matchable item data and private verification secrets.

```mermaid
erDiagram
    profiles ||--o{ items : "reports"
    profiles ||--o{ notifications : "receives"
    items ||--o| item_private_details : "has encrypted private info"
    items ||--o{ matches : "lost_item_id"
    items ||--o{ matches : "found_item_id"
    matches ||--o{ verification_sessions : "verifies"
    verification_sessions ||--|| verification_secrets : "stores salted answer hashes"
    matches ||--o| recoveries : "initiates"
    verification_sessions ||--o| recoveries : "authorizes"
    profiles ||--o{ recoveries : "owner / finder"
```

---

## 2. Table Specifications

### 2.1 `public.profiles`
Mirrors authenticated users in `auth.users`. Created automatically via a PostgreSQL trigger on `auth.users` insert.

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PRIMARY KEY`, `REFERENCES auth.users(id) ON DELETE CASCADE` | User UUID from Supabase Auth. |
| `email` | `text` | `NOT NULL` | User email address. |
| `full_name` | `text` | `NOT NULL` | Display name shown during recovery. |
| `phone` | `text` | `NULL` | Optional contact phone revealed only to verified recovery counterpart. |
| `avatar_url` | `text` | `NULL` | Optional profile avatar URL. |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Creation timestamp. |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Last update timestamp. |

---

### 2.2 `public.items`
Stores both `lost` and `found` reports. Contains **only non-secret attributes** safe for matching and authorized listing.

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | Item ID. |
| `user_id` | `uuid` | `NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | Reporting user. |
| `type` | `text` | `NOT NULL CHECK (type IN ('lost', 'found'))` | Report type. |
| `status` | `text` | `NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'matched', 'in_recovery', 'recovered', 'closed'))` | Lifecycle status. |
| `title` | `text` | `NOT NULL` | Short title (e.g., `"Black Sony Wireless Earbuds"`). |
| `description` | `text` | `NOT NULL` | General non-sensitive description. |
| `category` | `text` | `NOT NULL CHECK (category IN ('electronics', 'wallet_bag', 'keys', 'documents_id', 'accessories', 'clothing', 'other'))` | Normalized item category. |
| `brand` | `text` | `NULL` | Brand name (user-entered or AI-extracted). |
| `primary_color` | `text` | `NULL` | Normalized primary color (lowercase). |
| `secondary_color` | `text` | `NULL` | Normalized secondary color (lowercase). |
| `distinguishing_features` | `text[]` | `NOT NULL DEFAULT '{}'` | Non-secret visible features used in matching. |
| `ai_attributes` | `jsonb` | `NOT NULL DEFAULT '{}'::jsonb` | Full Zod-validated Gemini extraction payload. |
| `ai_status` | `text` | `NOT NULL DEFAULT 'pending' CHECK (ai_status IN ('pending', 'completed', 'failed'))` | Gemini analysis state. |
| `location_text` | `text` | `NOT NULL` | General area/venue where lost or found. |
| `event_date` | `date` | `NOT NULL` | Date item was lost or found. |
| `image_path` | `text` | `NULL` | Storage object path inside `item-images` bucket (`{user_id}/{uuid}.{ext}`). |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Creation timestamp. |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Last update timestamp. |

---

### 2.3 `public.item_private_details`
Isolated table for sensitive ownership/hidden details supplied by the reporter (required for `found` items, optional for `lost` items—omitted when a `lost` item has no private details). Protected so only the item owner (`user_id`) and server-side service role can read it.

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | Record ID. |
| `item_id` | `uuid` | `UNIQUE NOT NULL REFERENCES public.items(id) ON DELETE CASCADE` | Associated item. |
| `user_id` | `uuid` | `NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | Reporting user. |
| `private_notes_encrypted` | `text` | `NOT NULL CHECK (length(trim(private_notes_encrypted)) > 0)` | AES-256-GCM ciphertext (`iv:authTag:ciphertext`, base64) of hidden details. Never `NULL` or plaintext. |
| `has_private_notes` | `boolean` | `NOT NULL DEFAULT true CHECK (has_private_notes = true)` | Indicator flag safe for UI status badges (rows exist only when encrypted private notes exist). |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Creation timestamp. |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Last update timestamp. |

> **Found-Item Integrity Guarantees:**
> - `private_notes_encrypted` is strictly `NOT NULL` and non-empty.
> - `POST /api/items` uses the atomic PostgreSQL RPC `public.create_item_with_private_details(...)` so `items` and `item_private_details` are inserted inside one transaction (a failed `item_private_details` insert rolls back the `items` insert automatically).
> - Deferred constraint triggers (`trg_items_require_found_private_details` and `trg_private_details_protect_found`) enforce at `COMMIT` time that no `found` item can ever exist without valid `item_private_details`, while `lost` items retain optional private-details behavior.

---

### 2.4 `public.matches`
Candidate pairs linking a `lost` item and a `found` item.

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | Match ID. |
| `lost_item_id` | `uuid` | `NOT NULL REFERENCES public.items(id) ON DELETE CASCADE` | Lost item reference. |
| `found_item_id` | `uuid` | `NOT NULL REFERENCES public.items(id) ON DELETE CASCADE` | Found item reference. |
| `deterministic_score` | `numeric(5,2)` | `NOT NULL CHECK (deterministic_score >= 0 AND deterministic_score <= 100)` | Primary and authoritative ranking score from the deterministic backend engine. |
| `ai_semantic_rating` | `text` | `NULL CHECK (ai_semantic_rating IN ('high', 'medium', 'low'))` | Advisory Gemini semantic similarity indicator only (0% weight in ranking). |
| `score_breakdown` | `jsonb` | `NOT NULL DEFAULT '{}'::jsonb` | Per-dimension points (`category`, `color`, `brand`, `features`, `location`, `date`). |
| `explanation` | `text` | `NOT NULL` | Human-readable match explanation. |
| `status` | `text` | `NOT NULL DEFAULT 'suggested' CHECK (status IN ('suggested', 'verification_pending', 'verified', 'rejected', 'dismissed'))` | Match state. |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Creation timestamp. |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Last update timestamp. |
| — | `UNIQUE` | `UNIQUE (lost_item_id, found_item_id)` | Prevents duplicate match rows for the same pair. |

---

### 2.5 `public.verification_sessions`
Tracks ownership challenge sessions for a match. Contains **only questions and attempt metadata**—never expected answers or hashes.

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | Verification session ID. |
| `match_id` | `uuid` | `NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE` | Target match. |
| `claimant_user_id` | `uuid` | `NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | User claiming ownership (owner of `lost` item). |
| `finder_user_id` | `uuid` | `NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | User who reported the `found` item. |
| `status` | `text` | `NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'passed', 'failed', 'locked'))` | Challenge state. |
| `attempts_used` | `integer` | `NOT NULL DEFAULT 0 CHECK (attempts_used >= 0)` | Number of submitted attempts (`CHECK (attempts_used <= max_attempts)`). |
| `max_attempts` | `integer` | `NOT NULL DEFAULT 3 CHECK (max_attempts > 0)` | Lockout threshold (default `3`). |
| `attempt_lock_token` | `uuid` | `NULL` | Single-flight attempt lease token set by `claim_verification_attempt` and cleared by `finalize_verification_attempt`. |
| `attempt_locked_until` | `timestamptz` | `NULL` | Short safety TTL (`10 s`) on active attempt lease to prevent concurrent races without deadlocking on crashes. |
| `questions` | `jsonb` | `NOT NULL` | Array of `{ "id": "q1", "prompt": "...", "format_hint": "..." }`. |
| `passed_count` | `integer` | `NULL` | Score on last submission (e.g., `3` of `3`). |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Creation timestamp. |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Last update timestamp. |

---

### 2.6 `public.verification_secrets`
Server-only table storing salted `scrypt` hashes of canonicalized expected answers. **RLS denies all client roles (`authenticated`, `anon`)**; only the server-side `service_role` reads/writes it.

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | Secret record ID. |
| `verification_session_id` | `uuid` | `UNIQUE NOT NULL REFERENCES public.verification_sessions(id) ON DELETE CASCADE` | Parent session. |
| `answer_hashes` | `jsonb` | `NOT NULL` | Array of `{ "question_id": "q1", "salt": "<hex>", "accepted_hashes": ["<scrypt_hex>", ...] }`. |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Creation timestamp. |

---

### 2.7 `public.recoveries`
Created automatically by the **Recovery Agent** once a `verification_session` passes.

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | Recovery ID. |
| `match_id` | `uuid` | `UNIQUE NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE` | Verified match. |
| `verification_session_id` | `uuid` | `UNIQUE NOT NULL REFERENCES public.verification_sessions(id) ON DELETE CASCADE` | Passing verification session. |
| `owner_user_id` | `uuid` | `NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | Verified owner. |
| `finder_user_id` | `uuid` | `NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | Finder holding the item. |
| `status` | `text` | `NOT NULL DEFAULT 'initiated' CHECK (status IN ('initiated', 'handover_scheduled', 'handover_confirmed_by_owner', 'handover_confirmed_by_finder', 'completed', 'cancelled'))` | Recovery workflow status. |
| `handover_location` | `text` | `NULL` | Agreed public meetup spot (e.g., `"Library Front Desk"`). |
| `handover_time` | `timestamptz` | `NULL` | Proposed handover date/time. |
| `coordination_notes` | `text` | `NULL` | Logistics notes between verified parties. |
| `owner_confirmed_at` | `timestamptz` | `NULL` | Timestamp when owner confirmed receipt. |
| `finder_confirmed_at` | `timestamptz` | `NULL` | Timestamp when finder confirmed handover. |
| `completed_at` | `timestamptz` | `NULL` | Timestamp when both confirmed. |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Creation timestamp. |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Last update timestamp. |

---

### 2.8 `public.notifications`
In-app notification feed for match alerts, verification events, and recovery updates.

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | Notification ID. |
| `user_id` | `uuid` | `NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | Recipient user. |
| `type` | `text` | `NOT NULL CHECK (type IN ('match_found', 'verification_requested', 'verification_passed', 'verification_failed', 'recovery_updated', 'recovery_completed'))` | Event category. |
| `title` | `text` | `NOT NULL` | Short heading. |
| `message` | `text` | `NOT NULL` | Detailed message. |
| `related_item_id` | `uuid` | `NULL REFERENCES public.items(id) ON DELETE SET NULL` | Optional item link. |
| `related_match_id` | `uuid` | `NULL REFERENCES public.matches(id) ON DELETE SET NULL` | Optional match link. |
| `related_recovery_id` | `uuid` | `NULL REFERENCES public.recoveries(id) ON DELETE SET NULL` | Optional recovery link. |
| `is_read` | `boolean` | `NOT NULL DEFAULT false` | Read flag. |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Creation timestamp. |

---

## 3. Indexes

| Index Name | Table & Columns | Purpose |
| :--- | :--- | :--- |
| `idx_items_type_status_category` | `items (type, status, category, created_at DESC)` | Fast SQL pre-filtering in the matching engine. |
| `idx_items_user_id` | `items (user_id, created_at DESC)` | Fast user dashboard queries. |
| `idx_matches_lost_score` | `matches (lost_item_id, deterministic_score DESC)` | Authoritative ranked matches per lost report. |
| `idx_matches_found_score` | `matches (found_item_id, deterministic_score DESC)` | Authoritative ranked matches per found report. |
| `idx_verification_sessions_match` | `verification_sessions (match_id, created_at DESC)` | Lookup active verification for a match. |
| `idx_recoveries_owner` | `recoveries (owner_user_id, status)` | Owner recovery dashboard. |
| `idx_recoveries_finder` | `recoveries (finder_user_id, status)` | Finder recovery dashboard. |
| `idx_notifications_user_unread` | `notifications (user_id, is_read, created_at DESC)` | Unread count & notification inbox. |

---

## 4. Supabase Row Level Security (RLS) Policies

RLS is enabled on **all 8 tables**.

| Table | `SELECT` | `INSERT` | `UPDATE` | `DELETE` |
| :--- | :--- | :--- | :--- | :--- |
| `profiles` | Own row (`auth.uid() = id`) OR user shares an active `recoveries` record with `id` | Trigger only (or `auth.uid() = id`) | Own row (`auth.uid() = id`) | Denied (cascade from `auth.users`) |
| `items` | Own rows OR `status = 'open'` for authenticated users | Authenticated user with `auth.uid() = user_id` | Own rows (`auth.uid() = user_id`) | Own rows (`auth.uid() = user_id`) |
| `item_private_details` | Own rows (`auth.uid() = user_id`) | Own rows (`auth.uid() = user_id`) | Own rows (`auth.uid() = user_id`) | Own rows (`auth.uid() = user_id`) |
| `matches` | Authenticated user owns `lost_item_id` OR `found_item_id` | Service role only (Detective Agent) | User owns either item (for dismiss) or Service role | Service role only |
| `verification_sessions` | `auth.uid() IN (claimant_user_id, finder_user_id)` | Service role only (Verification Agent) | Service role only | Service role only |
| `verification_secrets` | **DENY ALL** (Service role bypasses RLS) | **DENY ALL** | **DENY ALL** | **DENY ALL** |
| `recoveries` | `auth.uid() IN (owner_user_id, finder_user_id)` | Service role only (Recovery Agent) | Service role only (via validated Route Handler) | Service role only |
| `notifications` | Own rows (`auth.uid() = user_id`) | Service role only | Own rows (`auth.uid() = user_id`, `is_read` only) | Own rows (`auth.uid() = user_id`) |

---

## 5. Supabase Storage Bucket Structure

- **Bucket Name:** `item-images`
- **Public Access:** `false` (Strictly Private)
- **Allowed MIME Types:** `image/jpeg`, `image/png`, `image/webp`
- **Max Object Size:** `4194304` bytes (4 MB)
- **Object Key Convention:** `{user_id}/{item_uuid_or_upload_uuid}.{ext}` (e.g., `3f8a...-9c12/a1b2...-77e1.jpg`)
- **Storage Policies:**
  - Uploads and deletions are performed through server-side Route Handlers (or owner-scoped folder policy `bucket_id = 'item-images' AND (storage.foldername(name))[1] = auth.uid()::text`).
  - Downloads are **never public** and permanent public URLs are **never** generated. Route Handler `GET /api/items/[id]/image` authenticates the caller and checks authorization server-side before issuing a 60-second signed URL via `supabaseAdmin.storage.from('item-images').createSignedUrl(path, 60)`:
    - `item.user_id === currentUser.id`: Always allowed (the finder retains access to their own `found`-item photograph).
    - `item.type === 'lost'`: Allowed for any authenticated user via a 60-second signed URL.
    - `item.type === 'found'`: Allowed **only** for the finder (`item.user_id`) OR a verified owner (`recoveries.owner_user_id === currentUser.id` via a `'verified'` match with `matches.found_item_id === item.id`) where `recoveries.status IN ('initiated', 'handover_scheduled', 'handover_confirmed_by_owner', 'handover_confirmed_by_finder', 'completed')`. Recoveries with `status = 'cancelled'` and unverified claimants receive `403 FORBIDDEN`.

---

## 6. Complete SQL Schema

```sql
-- Enable pgcrypto if not already enabled
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. PROFILES
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  full_name text NOT NULL,
  phone text NULL,
  avatar_url text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. ITEMS
CREATE TABLE public.items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('lost', 'found')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'matched', 'in_recovery', 'recovered', 'closed')),
  title text NOT NULL,
  description text NOT NULL,
  category text NOT NULL CHECK (category IN ('electronics', 'wallet_bag', 'keys', 'documents_id', 'accessories', 'clothing', 'other')),
  brand text NULL,
  primary_color text NULL,
  secondary_color text NULL,
  distinguishing_features text[] NOT NULL DEFAULT '{}',
  ai_attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
  ai_status text NOT NULL DEFAULT 'pending' CHECK (ai_status IN ('pending', 'completed', 'failed')),
  location_text text NOT NULL,
  event_date date NOT NULL,
  image_path text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. ITEM PRIVATE DETAILS
CREATE TABLE public.item_private_details (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid UNIQUE NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  private_notes_encrypted text NOT NULL CHECK (length(trim(private_notes_encrypted)) > 0),
  has_private_notes boolean NOT NULL DEFAULT true CHECK (has_private_notes = true),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. MATCHES
CREATE TABLE public.matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lost_item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
  found_item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
  deterministic_score numeric(5,2) NOT NULL CHECK (deterministic_score >= 0 AND deterministic_score <= 100),
  ai_semantic_rating text NULL CHECK (ai_semantic_rating IN ('high', 'medium', 'low')),
  score_breakdown jsonb NOT NULL DEFAULT '{}'::jsonb,
  explanation text NOT NULL,
  status text NOT NULL DEFAULT 'suggested' CHECK (status IN ('suggested', 'verification_pending', 'verified', 'rejected', 'dismissed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lost_item_id, found_item_id)
);

-- 5. VERIFICATION SESSIONS
CREATE TABLE public.verification_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  claimant_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  finder_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'passed', 'failed', 'locked')),
  attempts_used integer NOT NULL DEFAULT 0 CHECK (attempts_used >= 0),
  max_attempts integer NOT NULL DEFAULT 3 CHECK (max_attempts > 0),
  attempt_lock_token uuid NULL,
  attempt_locked_until timestamptz NULL,
  questions jsonb NOT NULL,
  passed_count integer NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (attempts_used <= max_attempts)
);

-- 6. VERIFICATION SECRETS (Server-only; never exposed to client roles)
CREATE TABLE public.verification_secrets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  verification_session_id uuid UNIQUE NOT NULL REFERENCES public.verification_sessions(id) ON DELETE CASCADE,
  answer_hashes jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 7. RECOVERIES
CREATE TABLE public.recoveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid UNIQUE NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  verification_session_id uuid UNIQUE NOT NULL REFERENCES public.verification_sessions(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  finder_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'initiated' CHECK (status IN ('initiated', 'handover_scheduled', 'handover_confirmed_by_owner', 'handover_confirmed_by_finder', 'completed', 'cancelled')),
  handover_location text NULL,
  handover_time timestamptz NULL,
  coordination_notes text NULL,
  owner_confirmed_at timestamptz NULL,
  finder_confirmed_at timestamptz NULL,
  completed_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 8. NOTIFICATIONS
CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('match_found', 'verification_requested', 'verification_passed', 'verification_failed', 'recovery_updated', 'recovery_completed')),
  title text NOT NULL,
  message text NOT NULL,
  related_item_id uuid NULL REFERENCES public.items(id) ON DELETE SET NULL,
  related_match_id uuid NULL REFERENCES public.matches(id) ON DELETE SET NULL,
  related_recovery_id uuid NULL REFERENCES public.recoveries(id) ON DELETE SET NULL,
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- INDEXES
CREATE INDEX idx_items_type_status_category ON public.items (type, status, category, created_at DESC);
CREATE INDEX idx_items_user_id ON public.items (user_id, created_at DESC);
CREATE INDEX idx_matches_lost_score ON public.matches (lost_item_id, deterministic_score DESC);
CREATE INDEX idx_matches_found_score ON public.matches (found_item_id, deterministic_score DESC);
CREATE INDEX idx_verification_sessions_match ON public.verification_sessions (match_id, created_at DESC);
CREATE INDEX idx_recoveries_owner ON public.recoveries (owner_user_id, status);
CREATE INDEX idx_recoveries_finder ON public.recoveries (finder_user_id, status);
CREATE INDEX idx_notifications_user_unread ON public.notifications (user_id, is_read, created_at DESC);

-- UPDATED_AT TRIGGER
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_items_updated_at BEFORE UPDATE ON public.items FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_item_private_details_updated_at BEFORE UPDATE ON public.item_private_details FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_matches_updated_at BEFORE UPDATE ON public.matches FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_verification_sessions_updated_at BEFORE UPDATE ON public.verification_sessions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_recoveries_updated_at BEFORE UPDATE ON public.recoveries FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- AUTO-CREATE PROFILE ON AUTH SIGNUP
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(COALESCE(NEW.email, 'User'), '@', 1))
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ENFORCE FOUND-ITEM PRIVATE DETAILS INTEGRITY AT COMMIT TIME
CREATE OR REPLACE FUNCTION public.enforce_found_item_private_details()
RETURNS trigger AS $$
BEGIN
  IF NEW.type = 'found' AND NOT EXISTS (
    SELECT 1
    FROM public.item_private_details d
    WHERE d.item_id = NEW.id
      AND length(trim(d.private_notes_encrypted)) > 0
  ) THEN
    RAISE EXCEPTION 'Found items require non-empty encrypted private details'
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER trg_items_require_found_private_details
  AFTER INSERT OR UPDATE ON public.items
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.enforce_found_item_private_details();

CREATE OR REPLACE FUNCTION public.prevent_orphan_found_private_details()
RETURNS trigger AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.items i
    WHERE i.id = OLD.item_id
      AND i.type = 'found'
  ) AND NOT EXISTS (
    SELECT 1
    FROM public.item_private_details d
    WHERE d.item_id = OLD.item_id
      AND length(trim(d.private_notes_encrypted)) > 0
  ) THEN
    RAISE EXCEPTION 'Cannot remove encrypted private details for an existing found item'
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER trg_private_details_protect_found
  AFTER DELETE OR UPDATE ON public.item_private_details
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.prevent_orphan_found_private_details();

-- ATOMIC ITEM + PRIVATE DETAILS CREATION (Single transaction; prevents incomplete found items)
CREATE OR REPLACE FUNCTION public.create_item_with_private_details(
  p_user_id uuid,
  p_type text,
  p_title text,
  p_description text,
  p_category text,
  p_brand text DEFAULT NULL,
  p_primary_color text DEFAULT NULL,
  p_secondary_color text DEFAULT NULL,
  p_distinguishing_features text[] DEFAULT '{}',
  p_location_text text DEFAULT '',
  p_event_date date DEFAULT CURRENT_DATE,
  p_image_path text DEFAULT NULL,
  p_private_notes_encrypted text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  user_id uuid,
  type text,
  status text,
  title text,
  description text,
  category text,
  brand text,
  primary_color text,
  secondary_color text,
  distinguishing_features text[],
  ai_attributes jsonb,
  ai_status text,
  location_text text,
  event_date date,
  image_path text,
  has_private_notes boolean,
  created_at timestamptz,
  updated_at timestamptz
) AS $$
DECLARE
  v_item public.items%ROWTYPE;
  v_has_notes boolean := (p_private_notes_encrypted IS NOT NULL AND length(trim(p_private_notes_encrypted)) > 0);
BEGIN
  IF p_type = 'found' AND NOT v_has_notes THEN
    RAISE EXCEPTION 'Found items require encrypted private details'
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.items (
    user_id,
    type,
    title,
    description,
    category,
    brand,
    primary_color,
    secondary_color,
    distinguishing_features,
    ai_status,
    location_text,
    event_date,
    image_path
  )
  VALUES (
    p_user_id,
    p_type,
    p_title,
    p_description,
    p_category,
    p_brand,
    p_primary_color,
    p_secondary_color,
    COALESCE(p_distinguishing_features, '{}'),
    'pending',
    p_location_text,
    p_event_date,
    p_image_path
  )
  RETURNING * INTO v_item;

  IF v_has_notes THEN
    INSERT INTO public.item_private_details (
      item_id,
      user_id,
      private_notes_encrypted,
      has_private_notes
    )
    VALUES (
      v_item.id,
      p_user_id,
      p_private_notes_encrypted,
      true
    );
  END IF;

  RETURN QUERY
  SELECT
    v_item.id,
    v_item.user_id,
    v_item.type,
    v_item.status,
    v_item.title,
    v_item.description,
    v_item.category,
    v_item.brand,
    v_item.primary_color,
    v_item.secondary_color,
    v_item.distinguishing_features,
    v_item.ai_attributes,
    v_item.ai_status,
    v_item.location_text,
    v_item.event_date,
    v_item.image_path,
    v_has_notes,
    v_item.created_at,
    v_item.updated_at;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.create_item_with_private_details(
  uuid, text, text, text, text, text, text, text, text[], text, date, text, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_item_with_private_details(
  uuid, text, text, text, text, text, text, text, text[], text, date, text, text
) TO service_role;

-- ATOMIC VERIFICATION ATTEMPT CLAIM (Prevents concurrent submission races & attempt bypass)
CREATE OR REPLACE FUNCTION public.claim_verification_attempt(
  p_session_id uuid,
  p_claimant_id uuid
)
RETURNS TABLE (
  id uuid,
  match_id uuid,
  finder_user_id uuid,
  attempts_used integer,
  max_attempts integer,
  attempt_lock_token uuid
) AS $$
BEGIN
  RETURN QUERY
  UPDATE public.verification_sessions vs
  SET attempts_used = vs.attempts_used + 1,
      attempt_lock_token = gen_random_uuid(),
      attempt_locked_until = now() + interval '10 seconds',
      updated_at = now()
  WHERE vs.id = p_session_id
    AND vs.claimant_user_id = p_claimant_id
    AND vs.status = 'pending'
    AND vs.attempts_used < vs.max_attempts
    AND (vs.attempt_locked_until IS NULL OR vs.attempt_locked_until < now())
  RETURNING vs.id, vs.match_id, vs.finder_user_id, vs.attempts_used, vs.max_attempts, vs.attempt_lock_token;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.claim_verification_attempt(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_verification_attempt(uuid, uuid) TO service_role;

-- ATOMIC VERIFICATION FINALIZATION & IDEMPOTENT RECOVERY CREATION
CREATE OR REPLACE FUNCTION public.finalize_verification_attempt(
  p_session_id uuid,
  p_claimant_id uuid,
  p_attempt_token uuid,
  p_passed_count integer
)
RETURNS TABLE (
  status text,
  passed boolean,
  passed_count integer,
  attempts_used integer,
  max_attempts integer,
  recovery_id uuid,
  recovery_created boolean,
  conflict boolean
) AS $$
DECLARE
  v_session public.verification_sessions%ROWTYPE;
  v_match public.matches%ROWTYPE;
  v_passed boolean := (p_passed_count >= 2);
  v_recovery_id uuid := NULL;
  v_recovery_created boolean := false;
BEGIN
  SELECT * INTO v_session
  FROM public.verification_sessions vs
  WHERE vs.id = p_session_id
    AND vs.claimant_user_id = p_claimant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Verification session not found' USING ERRCODE = 'P0002';
  END IF;

  -- Terminal state guard: never overwrite 'passed' or 'locked'
  IF v_session.status IN ('passed', 'locked') THEN
    IF v_session.status = 'passed' THEN
      SELECT r.id INTO v_recovery_id
      FROM public.recoveries r
      WHERE r.match_id = v_session.match_id;
    END IF;

    RETURN QUERY
    SELECT
      v_session.status,
      (v_session.status = 'passed'),
      COALESCE(v_session.passed_count, 0),
      v_session.attempts_used,
      v_session.max_attempts,
      v_recovery_id,
      false,
      true;
    RETURN;
  END IF;

  -- Reject stale or mismatched lease tokens
  IF v_session.attempt_lock_token IS DISTINCT FROM p_attempt_token THEN
    RETURN QUERY
    SELECT
      v_session.status,
      false,
      COALESCE(v_session.passed_count, 0),
      v_session.attempts_used,
      v_session.max_attempts,
      NULL::uuid,
      false,
      true;
    RETURN;
  END IF;

  SELECT * INTO v_match
  FROM public.matches m
  WHERE m.id = v_session.match_id
  FOR UPDATE;

  IF v_passed THEN
    UPDATE public.verification_sessions vs
    SET status = 'passed',
        passed_count = p_passed_count,
        attempt_lock_token = NULL,
        attempt_locked_until = NULL,
        updated_at = now()
    WHERE vs.id = v_session.id
    RETURNING * INTO v_session;

    UPDATE public.matches m
    SET status = 'verified',
        updated_at = now()
    WHERE m.id = v_match.id
      AND m.status <> 'verified';

    INSERT INTO public.recoveries (
      match_id,
      verification_session_id,
      owner_user_id,
      finder_user_id,
      status
    )
    VALUES (
      v_match.id,
      v_session.id,
      v_session.claimant_user_id,
      v_session.finder_user_id,
      'initiated'
    )
    ON CONFLICT (match_id) DO NOTHING
    RETURNING id INTO v_recovery_id;

    IF v_recovery_id IS NOT NULL THEN
      v_recovery_created := true;
      UPDATE public.items i
      SET status = 'in_recovery',
          updated_at = now()
      WHERE i.id IN (v_match.lost_item_id, v_match.found_item_id)
        AND i.status IN ('open', 'matched');
    ELSE
      SELECT r.id INTO v_recovery_id
      FROM public.recoveries r
      WHERE r.match_id = v_match.id;
    END IF;

    RETURN QUERY
    SELECT
      v_session.status,
      true,
      v_session.passed_count,
      v_session.attempts_used,
      v_session.max_attempts,
      v_recovery_id,
      v_recovery_created,
      false;
    RETURN;
  END IF;

  -- Failed attempt: lock atomically on attempt 3, otherwise remain pending
  UPDATE public.verification_sessions vs
  SET status = CASE WHEN vs.attempts_used >= vs.max_attempts THEN 'locked' ELSE 'pending' END,
      passed_count = p_passed_count,
      attempt_lock_token = NULL,
      attempt_locked_until = NULL,
      updated_at = now()
  WHERE vs.id = v_session.id
  RETURNING * INTO v_session;

  IF v_session.status = 'locked' THEN
    UPDATE public.matches m
    SET status = 'rejected',
        updated_at = now()
    WHERE m.id = v_match.id
      AND m.status IN ('suggested', 'verification_pending');
  END IF;

  RETURN QUERY
  SELECT
    v_session.status,
    false,
    v_session.passed_count,
    v_session.attempts_used,
    v_session.max_attempts,
    NULL::uuid,
    false,
    false;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.finalize_verification_attempt(uuid, uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_verification_attempt(uuid, uuid, uuid, integer) TO service_role;

-- ROW LEVEL SECURITY
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_private_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recoveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- PROFILES POLICIES
CREATE POLICY "profiles_select_own_or_recovery_counterpart" ON public.profiles
  FOR SELECT TO authenticated
  USING (
    auth.uid() = id
    OR EXISTS (
      SELECT 1 FROM public.recoveries r
      WHERE r.status <> 'cancelled'
        AND ((r.owner_user_id = auth.uid() AND r.finder_user_id = profiles.id)
          OR (r.finder_user_id = auth.uid() AND r.owner_user_id = profiles.id))
    )
  );

CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- ITEMS POLICIES
CREATE POLICY "items_select_own_or_open" ON public.items
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR status = 'open');

CREATE POLICY "items_insert_own" ON public.items
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "items_update_own" ON public.items
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "items_delete_own" ON public.items
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- ITEM PRIVATE DETAILS POLICIES
CREATE POLICY "private_details_owner_all" ON public.item_private_details
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- MATCHES POLICIES
CREATE POLICY "matches_select_participants" ON public.matches
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.items i
      WHERE (i.id = matches.lost_item_id OR i.id = matches.found_item_id)
        AND i.user_id = auth.uid()
    )
  );

CREATE POLICY "matches_update_dismiss_participants" ON public.matches
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.items i
      WHERE (i.id = matches.lost_item_id OR i.id = matches.found_item_id)
        AND i.user_id = auth.uid()
    )
  )
  WITH CHECK (status = 'dismissed');

-- VERIFICATION SESSIONS POLICIES
CREATE POLICY "verification_sessions_select_participants" ON public.verification_sessions
  FOR SELECT TO authenticated
  USING (auth.uid() IN (claimant_user_id, finder_user_id));

-- VERIFICATION SECRETS POLICIES (Explicitly deny all client access)
CREATE POLICY "verification_secrets_deny_all" ON public.verification_secrets
  FOR ALL TO authenticated, anon
  USING (false)
  WITH CHECK (false);

-- RECOVERIES POLICIES
CREATE POLICY "recoveries_select_participants" ON public.recoveries
  FOR SELECT TO authenticated
  USING (auth.uid() IN (owner_user_id, finder_user_id));

-- NOTIFICATIONS POLICIES
CREATE POLICY "notifications_select_own" ON public.notifications
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "notifications_update_own" ON public.notifications
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "notifications_delete_own" ON public.notifications
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);
```

---

## 7. Sample Records

### Sample `items` Row (Found Item)
```json
{
  "id": "b7c210e4-6a1f-4d23-9e81-112233445566",
  "user_id": "2a1b3c4d-1111-4222-8333-444455556666",
  "type": "found",
  "status": "open",
  "title": "Black Sony Wireless Earbuds Case",
  "description": "Found a matte black earbuds charging case near the 2nd floor study tables.",
  "category": "electronics",
  "brand": "Sony",
  "primary_color": "black",
  "secondary_color": "silver",
  "distinguishing_features": ["small corner scratch", "matte finish"],
  "ai_attributes": {
    "category": "electronics",
    "brand": "Sony",
    "model": "WF-1000XM5",
    "primary_color": "black",
    "secondary_color": "silver",
    "material": "matte plastic",
    "distinguishing_features": ["small scratch on hinge", "copper-colored accent ring"],
    "visible_text": "SONY",
    "condition": "good",
    "summary": "Matte black Sony wireless earbud charging case with minor hinge wear.",
    "confidence": 0.91
  },
  "ai_status": "completed",
  "location_text": "Central Library, 2nd Floor",
  "event_date": "2026-12-08",
  "image_path": "2a1b3c4d-1111-4222-8333-444455556666/b7c210e4-6a1f-4d23-9e81-112233445566.jpg"
}
```

### Sample `verification_sessions` & `verification_secrets` Pair
`verification_sessions.questions`:
```json
[
  {
    "id": "q1",
    "prompt": "What sticker design is inside the top lid of the case?",
    "format_hint": "1-2 words (e.g., star, cat)"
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
```

`verification_secrets.answer_hashes` (server-only, zero plaintext):
```json
[
  {
    "question_id": "q1",
    "salt": "9f8e7d6c5b4a3210fedcba9876543210",
    "accepted_hashes": [
      "a4f2c90e8b12...scrypt_hex_for_corgi",
      "7d19be441a03...scrypt_hex_for_dog"
    ]
  }
]
```
