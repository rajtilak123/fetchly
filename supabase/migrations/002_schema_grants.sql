-- Fetchly Schema Privileges Migration (002)
-- Fixes "permission denied for table profiles" when tables are queried via PostgREST/Supabase roles.
-- Preserves all RLS policies, verification_secrets denials, and matches column-level restrictions.

GRANT USAGE ON SCHEMA public TO postgres, anon, authenticated, service_role;

-- Server-side service_role access across all Fetchly tables, sequences, and routines
GRANT ALL ON ALL TABLES IN SCHEMA public TO postgres, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO postgres, service_role;
GRANT ALL ON ALL ROUTINES IN SCHEMA public TO postgres, service_role;

-- Minimal table-level grants for authenticated clients (PostgreSQL RLS enforces row ownership)
GRANT SELECT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.items TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.item_private_details TO authenticated;

GRANT SELECT ON public.matches TO authenticated;
REVOKE UPDATE ON public.matches FROM anon, authenticated;
GRANT UPDATE (status) ON public.matches TO authenticated;

GRANT SELECT ON public.verification_sessions TO authenticated;
REVOKE ALL ON public.verification_secrets FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.recoveries TO authenticated;
GRANT SELECT, UPDATE, DELETE ON public.notifications TO authenticated;
