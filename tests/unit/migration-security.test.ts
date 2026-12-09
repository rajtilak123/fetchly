import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const migrationPath = path.resolve(
  process.cwd(),
  'supabase/migrations/001_initial_schema.sql',
);
const sql = fs.readFileSync(migrationPath, 'utf8');

describe('001_initial_schema.sql security invariants (static contract checks)', () => {
  it('enforces found-item private details integrity across insert, update, delete, and cascade', () => {
    expect(sql).toContain('CREATE CONSTRAINT TRIGGER trg_items_require_found_private_details');
    expect(sql).toContain('AFTER INSERT OR UPDATE ON public.items');
    expect(sql).toContain('DEFERRABLE INITIALLY DEFERRED');

    expect(sql).toContain('CREATE CONSTRAINT TRIGGER trg_private_details_protect_found');
    expect(sql).toContain('AFTER INSERT OR UPDATE OR DELETE ON public.item_private_details');
    expect(sql).toContain('IF NEW.item_id IS DISTINCT FROM OLD.item_id THEN');
    expect(sql).toContain('IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN');
    expect(sql).toContain('AND d.user_id = NEW.user_id');
  });

  it('requires valid unexpired attempt lease in finalize_verification_attempt', () => {
    expect(sql).toContain('v_session.attempt_lock_token IS DISTINCT FROM p_attempt_token');
    expect(sql).toContain('v_session.attempt_locked_until IS NULL');
    expect(sql).toContain('v_session.attempt_locked_until < now()');
  });

  it('validates eligible match status before claiming or finalizing verification', () => {
    expect(sql).toContain("AND m.status IN ('suggested', 'verification_pending')");
    expect(sql).toContain("IF NOT FOUND OR v_match.status NOT IN ('suggested', 'verification_pending') THEN");
    expect(sql).toContain('ON CONFLICT (match_id) DO NOTHING');
  });

  it('restricts authenticated updates on public.matches to status dismissal only', () => {
    expect(sql).toContain('REVOKE UPDATE ON public.matches FROM anon, authenticated;');
    expect(sql).toContain('GRANT UPDATE (status) ON public.matches TO authenticated;');
    expect(sql).toContain('CREATE POLICY "matches_update_dismiss_participants" ON public.matches');
    expect(sql).toContain("status IN ('suggested', 'verification_pending')");
    expect(sql).toContain("status = 'dismissed'");
  });

  it('restricts direct profiles SELECT RLS to the authenticated user own row', () => {
    expect(sql).toContain('CREATE POLICY "profiles_select_own" ON public.profiles');
    expect(sql).not.toContain('profiles_select_own_or_recovery_counterpart');
  });
});
