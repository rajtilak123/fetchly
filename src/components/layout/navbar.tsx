'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell, CheckCheck, Compass, Menu, Plus, X } from 'lucide-react';
import { DemoPersonaSwitcher } from '@/components/layout/demo-persona-switcher';
import { DEFAULT_DEMO_PERSONA, DEMO_PERSONAS, type DemoPersonaKey } from '@/lib/demo/config';
import { cn, formatDateShort } from '@/lib/utils';

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  message: string;
  related_item_id: string | null;
  related_match_id: string | null;
  related_recovery_id: string | null;
  is_read: boolean;
  created_at: string;
}

const NAV_LINKS = [
  { href: '/dashboard', label: 'Dashboard' },
  { href: '/items', label: 'My Items' },
  { href: '/matches', label: 'Matches' },
  { href: '/recoveries', label: 'Recoveries' },
];

export function Navbar({
  userEmail,
  activePersona = DEFAULT_DEMO_PERSONA,
  isDemo = true,
}: {
  userEmail?: string | null;
  activePersona?: DemoPersonaKey;
  isDemo?: boolean;
}) {
  const personaInfo = DEMO_PERSONAS[activePersona];
  const pathname = usePathname();
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [bellOpen, setBellOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const loadNotifications = useCallback(async () => {
    try {
      const res = await fetch('/api/notifications?limit=10');
      if (!res.ok) return;
      const data = (await res.json()) as {
        notifications: NotificationItem[];
        unread_count: number;
      };
      setNotifications(data.notifications ?? []);
      setUnreadCount(data.unread_count ?? 0);
    } catch {
      // Ignore transient polling failures
    }
  }, []);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications, pathname]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setBellOpen(false);
        setMobileOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  async function markOneRead(id: string) {
    const res = await fetch(`/api/notifications/${id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ is_read: true }),
    });
    if (res.ok) {
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)),
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    }
  }

  async function markAllRead() {
    const res = await fetch('/api/notifications/read-all', { method: 'POST' });
    if (res.ok) {
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
    }
  }

  function notificationTarget(n: NotificationItem): string {
    if (n.related_recovery_id) return `/recoveries/${n.related_recovery_id}`;
    if (n.related_match_id) return `/matches/${n.related_match_id}`;
    if (n.related_item_id) return `/items/${n.related_item_id}`;
    return '/dashboard';
  }

  return (
    <header className="sticky top-0 z-30 border-b border-[#D9D0C1] bg-[#FFFEFA]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-[#20201D] focus:px-3 focus:py-2 focus:text-xs focus:font-medium focus:text-[#FFFEFA]"
      >
        Skip to main content
      </a>
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <div className="flex items-center gap-6">
          <Link href="/dashboard" className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-[#20201D] text-[#FFFEFA]">
              <Compass className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="font-display text-lg font-bold tracking-tight text-[#20201D]">
              Fetchly
            </span>
          </Link>

          <nav className="hidden items-center gap-1 md:flex" aria-label="Main navigation">
            {NAV_LINKS.map((link) => {
              const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                    active
                      ? 'bg-[#F5F1E8] text-[#20201D]'
                      : 'text-[#20201D]/80 hover:text-[#20201D]',
                  )}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2">
          <div className="hidden items-center gap-2 sm:flex">
            <Link
              href="/report/lost"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#D9D0C1] bg-[#FFFEFA] px-3 text-xs font-medium text-[#20201D] hover:bg-[#F5F1E8]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Report Lost
            </Link>
            <Link
              href="/report/found"
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#CD441A] px-3 text-xs font-medium text-[#FFFEFA] hover:bg-[#B53913]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Report Found
            </Link>
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setBellOpen((o) => !o)}
              aria-label={`Toggle notifications (${unreadCount} unread)`}
              aria-expanded={bellOpen}
              aria-haspopup="dialog"
              className="relative flex h-9 w-9 items-center justify-center rounded-md border border-[#D9D0C1] bg-[#FFFEFA] text-[#20201D] hover:bg-[#F5F1E8]"
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#CD441A] px-1 text-[10px] font-semibold text-[#FFFEFA] tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>

            {bellOpen && (
              <div className="absolute right-0 mt-2 w-80 rounded-lg border border-[#D9D0C1] bg-[#FFFEFA] shadow-md sm:w-96">
                <div className="flex items-center justify-between border-b border-[#D9D0C1] px-4 py-2.5">
                  <span className="font-display text-sm font-semibold">Notifications</span>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={markAllRead}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#F06436] hover:underline"
                    >
                      <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      Mark all read
                    </button>
                  )}
                </div>
                <div className="max-h-80 divide-y divide-[#D9D0C1]/70 overflow-y-auto">
                  {notifications.length === 0 ? (
                    <p className="px-4 py-6 text-center text-xs text-[#20201D]/60">
                      No notifications yet.
                    </p>
                  ) : (
                    notifications.map((n) => (
                      <div
                        key={n.id}
                        className={cn(
                          'px-4 py-3 text-xs',
                          !n.is_read ? 'bg-[#F5F1E8]/70' : 'bg-[#FFFEFA]',
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <Link
                            href={notificationTarget(n)}
                            onClick={() => {
                              if (!n.is_read) void markOneRead(n.id);
                              setBellOpen(false);
                            }}
                            className="font-semibold text-[#20201D] hover:underline"
                          >
                            {n.title}
                          </Link>
                          <span className="shrink-0 text-[11px] text-[#20201D]/55 tabular-nums">
                            {formatDateShort(n.created_at)}
                          </span>
                        </div>
                        <p className="mt-1 text-[#20201D]/75">{n.message}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="hidden items-center gap-2 md:flex">
            {isDemo ? (
              <DemoPersonaSwitcher activePersona={activePersona} />
            ) : (
              userEmail && (
                <span className="max-w-36 truncate text-xs text-[#20201D]/65" title={userEmail}>
                  {userEmail}
                </span>
              )
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileOpen((o) => !o)}
            aria-label="Toggle navigation menu"
            aria-expanded={mobileOpen}
            className="flex h-9 w-9 items-center justify-center rounded-md border border-[#D9D0C1] bg-[#FFFEFA] text-[#20201D] md:hidden"
          >
            {mobileOpen ? <X className="h-4 w-4" aria-hidden="true" /> : <Menu className="h-4 w-4" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-[#D9D0C1] bg-[#FFFEFA] px-4 py-3 md:hidden">
          <nav className="flex flex-col gap-1">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setMobileOpen(false)}
                className="rounded-md px-3 py-2 text-sm font-medium text-[#20201D] hover:bg-[#F5F1E8]"
              >
                {link.label}
              </Link>
            ))}
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Link
                href="/report/lost"
                onClick={() => setMobileOpen(false)}
                className="rounded-md border border-[#D9D0C1] px-3 py-2 text-center text-xs font-medium"
              >
                Report Lost
              </Link>
              <Link
                href="/report/found"
                onClick={() => setMobileOpen(false)}
                className="rounded-md bg-[#F06436] px-3 py-2 text-center text-xs font-medium text-[#FFFEFA]"
              >
                Report Found
              </Link>
            </div>
            <div className="mt-3 flex flex-col gap-2 border-t border-[#D9D0C1] pt-3">
              {isDemo ? (
                <>
                  <DemoPersonaSwitcher activePersona={activePersona} compact />
                  <p className="text-[11px] text-[#20201D]/65">
                    Active persona: {personaInfo.fullName} ({personaInfo.roleLabel})
                  </p>
                </>
              ) : (
                <span className="truncate text-xs text-[#20201D]/70">{userEmail}</span>
              )}
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
