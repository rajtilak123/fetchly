'use client';

import { useState } from 'react';
import { ShieldAlert, UserCheck, Users } from 'lucide-react';
import { DEMO_PERSONAS, type DemoPersonaKey } from '@/lib/demo/config';
import { cn } from '@/lib/utils';

interface DemoPersonaSwitcherProps {
  activePersona: DemoPersonaKey;
  compact?: boolean;
}

export function DemoPersonaSwitcher({
  activePersona,
  compact = false,
}: DemoPersonaSwitcherProps) {
  const [switchingTo, setSwitchingTo] = useState<DemoPersonaKey | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSwitch(target: DemoPersonaKey) {
    if (target === activePersona || switchingTo) return;
    setSwitchingTo(target);
    setError(null);
    try {
      const res = await fetch('/api/demo/persona', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ persona: target }),
      });

      if (!res.ok) {
        setError('Switch failed');
        setSwitchingTo(null);
        return;
      }

      window.location.reload();
    } catch {
      setError('Switch failed');
      setSwitchingTo(null);
    }
  }

  return (
    <div className={cn('flex items-center gap-2', compact && 'w-full justify-between')}>
      <span
        className="inline-flex items-center gap-1 rounded-full border border-[#F06436]/40 bg-[#F06436]/10 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-[#9c3211] uppercase"
        title="Controlled no-auth hackathon demo mode. Server assigns fixed Owner or Finder persona."
      >
        <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
        Demo Mode
      </span>

      <div
        className="inline-flex rounded-md border border-[#D9D0C1] bg-[#F5F1E8] p-0.5"
        role="group"
        aria-label="Switch demo persona"
      >
        {(['owner', 'finder'] as const).map((key) => {
          const persona = DEMO_PERSONAS[key];
          const isActive = activePersona === key;
          const isBusy = switchingTo === key;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={isActive}
              disabled={Boolean(switchingTo)}
              onClick={() => void handleSwitch(key)}
              title={`${persona.fullName} — ${persona.roleLabel}`}
              className={cn(
                'inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors',
                isActive
                  ? 'bg-[#20201D] text-[#FFFEFA] shadow-xs'
                  : 'text-[#20201D]/80 hover:text-[#20201D]',
              )}
            >
              {key === 'owner' ? (
                <UserCheck className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Users className="h-3 w-3" aria-hidden="true" />
              )}
              <span>{isBusy ? 'Switching...' : key === 'owner' ? 'Owner' : 'Finder'}</span>
            </button>
          );
        })}
      </div>

      {error && (
        <span role="alert" className="text-[11px] font-medium text-red-800">
          {error}
        </span>
      )}
    </div>
  );
}
