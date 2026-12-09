export type DemoPersonaKey = 'owner' | 'finder';

export const DEMO_PERSONA_COOKIE = 'fetchly_demo_persona';
export const DEFAULT_DEMO_PERSONA: DemoPersonaKey = 'owner';

export interface DemoPersonaInfo {
  key: DemoPersonaKey;
  id: string;
  email: string;
  fullName: string;
  roleLabel: string;
  description: string;
}

/**
 * Fixed, server-controlled demo personas for the no-login hackathon MVP.
 * Arbitrary client-supplied user IDs are never accepted.
 */
export const DEMO_PERSONAS: Record<DemoPersonaKey, DemoPersonaInfo> = {
  owner: {
    key: 'owner',
    id: '11111111-1111-4111-8111-111111111111',
    email: 'maya.owner@demo.fetchly.local',
    fullName: 'Maya Lin',
    roleLabel: 'Lost-Item Owner',
    description: 'Reports lost belongings, reviews potential matches, and completes ownership verification.',
  },
  finder: {
    key: 'finder',
    id: '22222222-2222-4222-8222-222222222222',
    email: 'devon.finder@demo.fetchly.local',
    fullName: 'Devon Patel',
    roleLabel: 'Finder',
    description: 'Logs found items with encrypted private identifying details and coordinates handovers.',
  },
};

/**
 * Returns true when Fetchly runs in controlled hackathon Demo Mode (no-login).
 * Explicitly isolated from real Supabase Auth mode via FETCHLY_AUTH_MODE / FETCHLY_DEMO_MODE.
 */
export function isDemoMode(
  source: Record<string, string | undefined> = process.env,
): boolean {
  if (source.FETCHLY_AUTH_MODE === 'supabase' || source.NEXT_PUBLIC_FETCHLY_AUTH_MODE === 'supabase') {
    return false;
  }
  if (source.FETCHLY_DEMO_MODE === 'false' || source.NEXT_PUBLIC_FETCHLY_DEMO_MODE === 'false') {
    return false;
  }
  return true;
}

/**
 * Strictly maps a cookie or input string to one of the two fixed demo personas.
 */
export function parseDemoPersonaKey(raw: string | null | undefined): DemoPersonaKey {
  return raw === 'finder' ? 'finder' : DEFAULT_DEMO_PERSONA;
}

export function getDemoPersona(key: DemoPersonaKey): DemoPersonaInfo {
  return DEMO_PERSONAS[key];
}
