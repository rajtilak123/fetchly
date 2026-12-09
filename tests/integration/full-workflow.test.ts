import crypto from 'node:crypto';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEMO_PERSONAS, type DemoPersonaKey } from '@/lib/demo/config';
import { clearProvisionedDemoUsersForTest } from '@/lib/demo/server';
import { clearRateLimitsForTest } from '@/lib/rate-limit';

type Row = Record<string, unknown>;

interface MemoryDb {
  profiles: Row[];
  items: Row[];
  item_private_details: Row[];
  matches: Row[];
  verification_sessions: Row[];
  verification_secrets: Row[];
  recoveries: Row[];
  notifications: Row[];
  storageObjects: Map<string, Uint8Array>;
}

const db: MemoryDb = {
  profiles: [],
  items: [],
  item_private_details: [],
  matches: [],
  verification_sessions: [],
  verification_secrets: [],
  recoveries: [],
  notifications: [],
  storageObjects: new Map(),
};

let activePersonaCookie: DemoPersonaKey = 'owner';
const mockGenerateStructured = vi.fn();

function applyFilters(rows: Row[], filters: Array<(r: Row) => boolean>): Row[] {
  return rows.filter((row) => filters.every((fn) => fn(row)));
}

function makeQueryBuilder(table: keyof Omit<MemoryDb, 'storageObjects'>) {
  let op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
  let payload: Row | Row[] = {};
  let upsertConflictCols: string[] = [];
  let headOnly = false;
  let wantCount = false;
  let wantSingle: 'single' | 'maybeSingle' | null = null;
  const filters: Array<(r: Row) => boolean> = [];
  let orderBy: { col: string; asc: boolean } | null = null;
  let rangeSlice: [number, number] | null = null;
  let limitCount: number | null = null;

  const execute = async (): Promise<{
    data: unknown;
    count?: number;
    error: { message: string } | null;
  }> => {
    const tableRows = db[table];

    if (op === 'insert') {
      const itemsToInsert = (Array.isArray(payload) ? payload : [payload]).map((row) => ({
        id: (row.id as string) || crypto.randomUUID(),
        created_at: (row.created_at as string) || new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...row,
      }));
      tableRows.push(...itemsToInsert);
      const out = wantSingle ? itemsToInsert[0] : itemsToInsert;
      return { data: out, error: null };
    }

    if (op === 'upsert') {
      const incoming = Array.isArray(payload) ? payload : [payload];
      const results: Row[] = [];
      for (const row of incoming) {
        const existingIdx = tableRows.findIndex((r) =>
          upsertConflictCols.every((col) => r[col] === row[col]),
        );
        if (existingIdx >= 0) {
          tableRows[existingIdx] = {
            ...tableRows[existingIdx],
            ...row,
            updated_at: new Date().toISOString(),
          };
          results.push(tableRows[existingIdx]);
        } else {
          const created = {
            id: (row.id as string) || crypto.randomUUID(),
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            ...row,
          };
          tableRows.push(created);
          results.push(created);
        }
      }
      return { data: wantSingle ? results[0] : results, error: null };
    }

    if (op === 'update') {
      const matched = applyFilters(tableRows, filters);
      for (const row of matched) {
        Object.assign(row, payload, { updated_at: new Date().toISOString() });
      }
      if (wantSingle === 'single') {
        return { data: matched[0] ?? null, error: matched[0] ? null : { message: 'Not found' } };
      }
      if (wantSingle === 'maybeSingle') {
        return { data: matched[0] ?? null, error: null };
      }
      return { data: matched, error: null };
    }

    if (op === 'delete') {
      const remaining: Row[] = [];
      const deleted: Row[] = [];
      for (const row of tableRows) {
        if (filters.every((fn) => fn(row))) {
          deleted.push(row);
        } else {
          remaining.push(row);
        }
      }
      db[table] = remaining;
      return { data: deleted, error: null };
    }

    let result = applyFilters(tableRows, filters);
    if (orderBy) {
      const { col, asc } = orderBy;
      result = [...result].sort((a, b) => {
        const av = a[col];
        const bv = b[col];
        if (av === bv) return 0;
        if (typeof av === 'number' && typeof bv === 'number') {
          return asc ? av - bv : bv - av;
        }
        return asc
          ? String(av ?? '').localeCompare(String(bv ?? ''))
          : String(bv ?? '').localeCompare(String(av ?? ''));
      });
    }
    const totalCount = result.length;
    if (rangeSlice) {
      result = result.slice(rangeSlice[0], rangeSlice[1] + 1);
    }
    if (limitCount !== null) {
      result = result.slice(0, limitCount);
    }

    if (headOnly) {
      return { data: null, count: wantCount ? totalCount : undefined, error: null };
    }
    if (wantSingle === 'single') {
      return { data: result[0] ?? null, error: result[0] ? null : { message: 'Not found' } };
    }
    if (wantSingle === 'maybeSingle') {
      return { data: result[0] ?? null, error: null };
    }
    return { data: result, count: wantCount ? totalCount : undefined, error: null };
  };

  const builder = {
    select: (_cols?: string, opts?: { count?: string; head?: boolean }) => {
      if (opts?.count === 'exact') wantCount = true;
      if (opts?.head) headOnly = true;
      return builder;
    },
    insert: (rows: Row | Row[]) => {
      op = 'insert';
      payload = rows;
      return builder;
    },
    upsert: (rows: Row | Row[], opts?: { onConflict?: string }) => {
      op = 'upsert';
      payload = rows;
      upsertConflictCols = opts?.onConflict ? opts.onConflict.split(',').map((s) => s.trim()) : ['id'];
      return builder;
    },
    update: (vals: Row) => {
      op = 'update';
      payload = vals;
      return builder;
    },
    delete: () => {
      op = 'delete';
      return builder;
    },
    eq: (col: string, val: unknown) => {
      filters.push((r) => r[col] === val);
      return builder;
    },
    neq: (col: string, val: unknown) => {
      filters.push((r) => r[col] !== val);
      return builder;
    },
    gte: (col: string, val: string) => {
      filters.push((r) => String(r[col] ?? '') >= val);
      return builder;
    },
    lte: (col: string, val: string) => {
      filters.push((r) => String(r[col] ?? '') <= val);
      return builder;
    },
    in: (col: string, vals: unknown[]) => {
      filters.push((r) => vals.includes(r[col]));
      return builder;
    },
    or: (expr: string) => {
      const clauses = expr.split(',');
      filters.push((r) =>
        clauses.some((clause) => {
          const eqMatch = /^([^.]+)\.eq\.(.+)$/.exec(clause.trim());
          if (eqMatch) return String(r[eqMatch[1]]) === eqMatch[2];
          const inMatch = /^([^.]+)\.in\.\(([^)]*)\)$/.exec(clause.trim());
          if (inMatch) {
            const list = inMatch[2].split(',').filter(Boolean);
            return list.includes(String(r[inMatch[1]]));
          }
          return false;
        }),
      );
      return builder;
    },
    order: (col: string, opts?: { ascending?: boolean }) => {
      orderBy = { col, asc: opts?.ascending ?? true };
      return builder;
    },
    range: (from: number, to: number) => {
      rangeSlice = [from, to];
      return builder;
    },
    limit: (n: number) => {
      limitCount = n;
      return builder;
    },
    single: () => {
      wantSingle = 'single';
      return execute();
    },
    maybeSingle: () => {
      wantSingle = 'maybeSingle';
      return execute();
    },
    then: (resolve: (val: unknown) => void, reject?: (err: unknown) => void) =>
      execute().then(resolve, reject),
  };

  return builder;
}

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) =>
      name === 'fetchly_demo_persona' ? { value: activePersonaCookie } : undefined,
  })),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: null }, error: null }) },
  })),
}));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => ({
    auth: {
      admin: {
        getUserById: async (id: string) => {
          const p = db.profiles.find((row) => row.id === id);
          return p ? { data: { user: { id } }, error: null } : { data: { user: null }, error: { message: 'not found' } };
        },
        createUser: async ({ id, email, user_metadata }: { id: string; email: string; user_metadata?: { full_name?: string } }) => {
          db.profiles.push({
            id,
            email,
            full_name: user_metadata?.full_name ?? 'Demo User',
            phone: '+1-555-0100',
          });
          return { data: { user: { id } }, error: null };
        },
      },
    },
    from: (table: keyof Omit<MemoryDb, 'storageObjects'>) => makeQueryBuilder(table),
    storage: {
      from: () => ({
        upload: async (path: string, buf: Buffer) => {
          db.storageObjects.set(path, new Uint8Array(buf));
          return { error: null };
        },
        download: async (path: string) => {
          const bytes = db.storageObjects.get(path);
          if (!bytes) return { data: null, error: { message: 'missing' } };
          return {
            data: { arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) },
            error: null,
          };
        },
        createSignedUrl: async (path: string) => ({
          data: { signedUrl: `https://signed.example.local/${path}?ttl=60` },
          error: null,
        }),
        remove: async (paths: string[]) => {
          paths.forEach((p) => db.storageObjects.delete(p));
          return { error: null };
        },
      }),
    },
    rpc: async (fnName: string, args: Record<string, unknown>) => {
      if (fnName === 'create_item_with_private_details') {
        const itemId = crypto.randomUUID();
        const itemRow: Row = {
          id: itemId,
          user_id: args.p_user_id,
          type: args.p_type,
          status: 'open',
          title: args.p_title,
          description: args.p_description,
          category: args.p_category,
          brand: args.p_brand,
          primary_color: args.p_primary_color,
          secondary_color: args.p_secondary_color,
          distinguishing_features: args.p_distinguishing_features,
          ai_attributes: {},
          ai_status: 'pending',
          location_text: args.p_location_text,
          event_date: args.p_event_date,
          image_path: args.p_image_path,
          has_private_notes: Boolean(args.p_private_notes_encrypted),
          created_at: new Date().toISOString(),
        };
        if (args.p_type === 'found' && !args.p_private_notes_encrypted) {
          return { data: null, error: { message: 'Found items require private details' } };
        }
        db.items.push(itemRow);
        if (args.p_private_notes_encrypted) {
          db.item_private_details.push({
            item_id: itemId,
            private_notes_encrypted: args.p_private_notes_encrypted,
            has_private_notes: true,
          });
        }
        return { data: [itemRow], error: null };
      }

      if (fnName === 'claim_verification_attempt') {
        const session = db.verification_sessions.find(
          (s) => s.id === args.p_session_id && s.claimant_user_id === args.p_claimant_id,
        );
        if (!session || session.status !== 'pending' || Number(session.attempts_used) >= Number(session.max_attempts)) {
          return { data: [], error: null };
        }
        const token = crypto.randomUUID();
        session.attempts_used = Number(session.attempts_used) + 1;
        session.attempt_lock_token = token;
        return {
          data: [
            {
              id: session.id,
              match_id: session.match_id,
              finder_user_id: session.finder_user_id,
              attempts_used: session.attempts_used,
              max_attempts: session.max_attempts,
              attempt_lock_token: token,
            },
          ],
          error: null,
        };
      }

      if (fnName === 'finalize_verification_attempt') {
        const session = db.verification_sessions.find(
          (s) =>
            s.id === args.p_session_id &&
            s.claimant_user_id === args.p_claimant_id &&
            s.attempt_lock_token === args.p_attempt_token,
        );
        if (!session) {
          return { data: [{ conflict: true }], error: null };
        }
        const passed = Number(args.p_passed_count) >= 2;
        session.passed_count = args.p_passed_count;
        session.attempt_lock_token = null;
        if (passed) {
          session.status = 'passed';
          const match = db.matches.find((m) => m.id === session.match_id);
          if (match) match.status = 'verified';
          let recovery = db.recoveries.find((r) => r.match_id === session.match_id);
          let created = false;
          if (!recovery) {
            recovery = {
              id: crypto.randomUUID(),
              match_id: session.match_id,
              verification_session_id: session.id,
              owner_user_id: session.claimant_user_id,
              finder_user_id: session.finder_user_id,
              status: 'initiated',
              handover_location: null,
              handover_time: null,
              coordination_notes: null,
              owner_confirmed_at: null,
              finder_confirmed_at: null,
              completed_at: null,
              created_at: new Date().toISOString(),
            };
            db.recoveries.push(recovery);
            created = true;
          }
          return {
            data: [
              {
                status: 'passed',
                passed: true,
                passed_count: args.p_passed_count,
                attempts_used: session.attempts_used,
                max_attempts: session.max_attempts,
                recovery_id: recovery.id,
                recovery_created: created,
                conflict: false,
              },
            ],
            error: null,
          };
        }
        const locked = Number(session.attempts_used) >= Number(session.max_attempts);
        session.status = locked ? 'locked' : 'pending';
        return {
          data: [
            {
              status: session.status,
              passed: false,
              passed_count: args.p_passed_count,
              attempts_used: session.attempts_used,
              max_attempts: session.max_attempts,
              recovery_id: null,
              recovery_created: false,
              conflict: false,
            },
          ],
          error: null,
        };
      }

      throw new Error(`Unexpected RPC: ${fnName}`);
    },
  })),
}));

vi.mock('@/lib/gemini/client', () => ({
  AiUnavailableError: class extends Error {},
  generateStructuredJson: (...args: unknown[]) => mockGenerateStructured(...args),
}));

import { POST as switchDemoPersona } from '@/app/api/demo/persona/route';
import { POST as analyzeItem } from '@/app/api/items/[id]/analyze/route';
import { GET as getItemImage } from '@/app/api/items/[id]/image/route';
import { GET as getItemDetail } from '@/app/api/items/[id]/route';
import { POST as createItem } from '@/app/api/items/route';
import { POST as startVerify } from '@/app/api/matches/[id]/verify/route';
import { GET as listMatches } from '@/app/api/matches/route';
import { GET as getRecovery, PATCH as patchRecovery } from '@/app/api/recoveries/[id]/route';
import { POST as uploadImage } from '@/app/api/uploads/route';
import { POST as submitVerification } from '@/app/api/verifications/[id]/submit/route';

describe('Full Lost & Found Demo Mode workflow (stateful mocked Supabase + Gemini)', () => {
  const validPngBytes = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ]);

  beforeEach(() => {
    vi.clearAllMocks();
    clearRateLimitsForTest();
    clearProvisionedDemoUsersForTest();
    process.env.FETCHLY_DEMO_MODE = 'true';
    process.env.DATA_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

    db.profiles = [
      {
        id: DEMO_PERSONAS.owner.id,
        email: DEMO_PERSONAS.owner.email,
        full_name: DEMO_PERSONAS.owner.fullName,
        phone: '+1-555-0101',
      },
      {
        id: DEMO_PERSONAS.finder.id,
        email: DEMO_PERSONAS.finder.email,
        full_name: DEMO_PERSONAS.finder.fullName,
        phone: '+1-555-0202',
      },
    ];
    db.items = [];
    db.item_private_details = [];
    db.matches = [];
    db.verification_sessions = [];
    db.verification_secrets = [];
    db.recoveries = [];
    db.notifications = [];
    db.storageObjects.clear();
    activePersonaCookie = 'owner';
  });

  it('executes complete Owner lost -> Finder found -> match -> Gemini analysis -> verification -> dual recovery handover', async () => {
    // 1. Owner uploads lost photo & files lost report (also test invalid upload rejection)
    const badForm = new FormData();
    badForm.append('file', new File(['plain text not image'], 'bad.txt', { type: 'text/plain' }));
    const badUploadRes = await uploadImage(
      new NextRequest('http://localhost:3000/api/uploads', { method: 'POST', body: badForm }),
    );
    expect(badUploadRes.status).toBe(400);

    const ownerForm = new FormData();
    ownerForm.append('file', new File([validPngBytes], 'earbuds-lost.png', { type: 'image/png' }));
    const ownerUploadRes = await uploadImage(
      new NextRequest('http://localhost:3000/api/uploads', { method: 'POST', body: ownerForm }),
    );
    expect(ownerUploadRes.status).toBe(201);
    const { imagePath: ownerImagePath } = (await ownerUploadRes.json()) as { imagePath: string };

    const lostRes = await createItem(
      new NextRequest('http://localhost:3000/api/items', {
        method: 'POST',
        body: JSON.stringify({
          type: 'lost',
          title: 'Black Sony Wireless Earbuds Case',
          description: 'Matte black Sony WF-1000XM5 charging case lost near Central Library.',
          category: 'electronics',
          brand: 'Sony',
          primary_color: 'black',
          distinguishing_features: ['corner scratch', 'matte finish'],
          location_text: 'Central Library 2nd Floor',
          event_date: '2026-12-08',
          image_path: ownerImagePath,
        }),
      }),
    );
    expect(lostRes.status).toBe(201);

    // 2. Switch persona to Finder
    const switchRes = await switchDemoPersona(
      new NextRequest('http://localhost:3000/api/demo/persona', {
        method: 'POST',
        body: JSON.stringify({ persona: 'finder' }),
      }),
    );
    expect(switchRes.status).toBe(200);
    activePersonaCookie = 'finder';

    const finderForm = new FormData();
    finderForm.append('file', new File([validPngBytes], 'found-case.png', { type: 'image/png' }));
    const finderUploadRes = await uploadImage(
      new NextRequest('http://localhost:3000/api/uploads', { method: 'POST', body: finderForm }),
    );
    expect(finderUploadRes.status).toBe(201);
    const { imagePath: finderImagePath } = (await finderUploadRes.json()) as { imagePath: string };

    // Found report triggers deterministic match against Owner's lost report
    const foundRes = await createItem(
      new NextRequest('http://localhost:3000/api/items', {
        method: 'POST',
        body: JSON.stringify({
          type: 'found',
          title: 'Black Sony Earbuds Charging Case',
          description: 'Found matte black Sony charging case with slight corner scuff.',
          category: 'electronics',
          brand: 'Sony',
          primary_color: 'black',
          distinguishing_features: ['corner scratch', 'matte finish'],
          location_text: 'Central Library 2nd Floor',
          event_date: '2026-12-08',
          image_path: finderImagePath,
          private_notes: 'Corgi sticker inside lid, blue foam tips, serial ending 7X9.',
        }),
      }),
    );
    expect(foundRes.status).toBe(201);
    const foundJson = (await foundRes.json()) as {
      item: { id: string; has_private_notes: boolean };
      matches_created: number;
    };
    expect(foundJson.item.has_private_notes).toBe(true);
    expect(foundJson.matches_created).toBe(1);
    const foundItemId = foundJson.item.id;

    // 3. Gemini analysis updates structured visual attributes + advisory semantic explanation
    mockGenerateStructured
      .mockResolvedValueOnce({
        category: 'electronics',
        brand: 'Sony',
        model: 'WF-1000XM5',
        primary_color: 'black',
        secondary_color: 'silver',
        material: 'matte plastic',
        distinguishing_features: ['corner scratch', 'matte finish'],
        visible_text: 'SONY',
        condition: 'good',
        summary: 'Matte black Sony wireless earbuds case with visible corner wear.',
        confidence: 0.94,
      })
      .mockResolvedValueOnce({
        evaluations: [
          {
            candidate_id: db.matches[0].id as string,
            ai_semantic_rating: 'high',
            explanation: 'Advisory Gemini check confirms matching Sony charging case traits and location.',
          },
        ],
      });

    const analyzeRes = await analyzeItem(
      new NextRequest(`http://localhost:3000/api/items/${foundItemId}/analyze`, { method: 'POST' }),
      { params: Promise.resolve({ id: foundItemId }) },
    );
    expect(analyzeRes.status).toBe(200);
    const analyzeJson = (await analyzeRes.json()) as {
      item: { ai_status: string; ai_attributes: { visible_text?: string } };
    };
    expect(analyzeJson.item.ai_status).toBe('completed');
    expect(analyzeJson.item.ai_attributes.visible_text).toBe('SONY');

    // 4. Switch back to Owner: view match, verify private notes & found photo remain sealed before passing
    activePersonaCookie = 'owner';

    const matchesRes = await listMatches(new NextRequest('http://localhost:3000/api/matches'));
    expect(matchesRes.status).toBe(200);
    const matchesJson = (await matchesRes.json()) as {
      matches: Array<{
        id: string;
        deterministic_score: number;
        ai_semantic_rating: string;
        counterpart_summary: { can_view_image: boolean };
      }>;
    };
    expect(matchesJson.matches).toHaveLength(1);
    const match = matchesJson.matches[0];
    expect(match.deterministic_score).toBeGreaterThanOrEqual(80);
    expect(match.ai_semantic_rating).toBe('high');
    expect(match.counterpart_summary.can_view_image).toBe(false);

    // Owner inspects found item JSON -> private notes & encryption never exposed
    const inspectFoundRes = await getItemDetail(
      new NextRequest(`http://localhost:3000/api/items/${foundItemId}`),
      { params: Promise.resolve({ id: foundItemId }) },
    );
    expect(inspectFoundRes.status).toBe(200);
    const inspectFoundJson = (await inspectFoundRes.json()) as { item: Record<string, unknown> };
    expect(inspectFoundJson.item.private_notes).toBeUndefined();
    expect(inspectFoundJson.item.has_private_notes).toBeUndefined();

    // Found photo blocked before verification
    const lockedPhotoRes = await getItemImage(
      new NextRequest(`http://localhost:3000/api/items/${foundItemId}/image`),
      { params: Promise.resolve({ id: foundItemId }) },
    );
    expect(lockedPhotoRes.status).toBe(403);

    // 5. Owner initiates 3-question challenge -> Gemini reads decrypted private notes in memory
    mockGenerateStructured.mockResolvedValueOnce({
      questions: [
        {
          id: 'q1',
          prompt: 'What animal sticker is placed inside the top lid?',
          format_hint: '1-2 words',
          accepted_answers: ['corgi', 'corgi sticker'],
        },
        {
          id: 'q2',
          prompt: 'What color are the replacement ear tips inside?',
          format_hint: '1 word color',
          accepted_answers: ['blue'],
        },
        {
          id: 'q3',
          prompt: 'What 3 characters appear at the end of the etched code?',
          format_hint: '3 alphanumeric chars',
          accepted_answers: ['7x9'],
        },
      ],
    });

    const verifyStartRes = await startVerify(
      new NextRequest(`http://localhost:3000/api/matches/${match.id}/verify`, { method: 'POST' }),
      { params: Promise.resolve({ id: match.id }) },
    );
    expect(verifyStartRes.status).toBe(201);
    const { verification_session: vs } = (await verifyStartRes.json()) as {
      verification_session: { id: string; questions: unknown[] };
    };
    expect(vs.questions).toHaveLength(3);

    // Finder cannot submit owner verification answers
    activePersonaCookie = 'finder';
    const finderSubmitRes = await submitVerification(
      new NextRequest(`http://localhost:3000/api/verifications/${vs.id}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          answers: [
            { question_id: 'q1', answer: 'corgi' },
            { question_id: 'q2', answer: 'blue' },
            { question_id: 'q3', answer: '000' },
          ],
        }),
      }),
      { params: Promise.resolve({ id: vs.id }) },
    );
    expect(finderSubmitRes.status).toBe(403);

    // 6. Owner passes verification (2/3 match -> scrypt constant-time verified, recovery created)
    activePersonaCookie = 'owner';
    const ownerPassRes = await submitVerification(
      new NextRequest(`http://localhost:3000/api/verifications/${vs.id}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          answers: [
            { question_id: 'q1', answer: 'Corgi' },
            { question_id: 'q2', answer: 'BLUE' },
            { question_id: 'q3', answer: 'wrong' },
          ],
        }),
      }),
      { params: Promise.resolve({ id: vs.id }) },
    );
    expect(ownerPassRes.status).toBe(200);
    const passJson = (await ownerPassRes.json()) as {
      passed: boolean;
      passed_count: number;
      recovery_id: string;
    };
    expect(passJson.passed).toBe(true);
    expect(passJson.passed_count).toBe(2);
    expect(passJson.recovery_id).toBeTruthy();

    // 7. Unlocked signed URL works now
    const unlockedPhotoRes = await getItemImage(
      new NextRequest(`http://localhost:3000/api/items/${foundItemId}/image`),
      { params: Promise.resolve({ id: foundItemId }) },
    );
    expect(unlockedPhotoRes.status).toBe(200);

    // 8. Owner schedules handover & confirms receipt; Finder confirms handover -> completed!
    const schedRes = await patchRecovery(
      new NextRequest(`http://localhost:3000/api/recoveries/${passJson.recovery_id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          action: 'schedule',
          handover_location: 'Central Library Security Desk',
          handover_time: '2026-12-10T15:30:00.000Z',
          coordination_notes: 'Meeting at front desk.',
        }),
      }),
      { params: Promise.resolve({ id: passJson.recovery_id }) },
    );
    expect(schedRes.status).toBe(200);

    const ownerConfirmRes = await patchRecovery(
      new NextRequest(`http://localhost:3000/api/recoveries/${passJson.recovery_id}`, {
        method: 'PATCH',
        body: JSON.stringify({ action: 'confirm_handover' }),
      }),
      { params: Promise.resolve({ id: passJson.recovery_id }) },
    );
    expect(ownerConfirmRes.status).toBe(200);

    activePersonaCookie = 'finder';
    const finderConfirmRes = await patchRecovery(
      new NextRequest(`http://localhost:3000/api/recoveries/${passJson.recovery_id}`, {
        method: 'PATCH',
        body: JSON.stringify({ action: 'confirm_handover' }),
      }),
      { params: Promise.resolve({ id: passJson.recovery_id }) },
    );
    expect(finderConfirmRes.status).toBe(200);
    const finalRecJson = (await finderConfirmRes.json()) as {
      recovery: { status: string; completed_at: string | null };
    };
    expect(finalRecJson.recovery.status).toBe('completed');
    expect(finalRecJson.recovery.completed_at).toBeTruthy();

    // Both items marked recovered & counterpart contact withheld post-completion
    expect(db.items.every((i) => i.status === 'recovered')).toBe(true);
    const completedView = await getRecovery(
      new NextRequest(`http://localhost:3000/api/recoveries/${passJson.recovery_id}`),
      { params: Promise.resolve({ id: passJson.recovery_id }) },
    );
    expect(completedView.status).toBe(200);
    const completedBody = (await completedView.json()) as {
      counterpart: { email: string | null; phone: string | null };
    };
    expect(completedBody.counterpart.email).toBeNull();
    expect(completedBody.counterpart.phone).toBeNull();
  });
});
