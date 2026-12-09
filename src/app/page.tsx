import Link from 'next/link';
import {
  ArrowRight,
  CheckCircle2,
  Compass,
  FileSearch,
  Handshake,
  Lock,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

export default function HomePage() {
  return (
    <div className="min-h-screen bg-[#F5F1E8] text-[#20201D]">
      <header className="border-b border-[#D9D0C1] bg-[#FFFEFA]">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-[#20201D] text-[#FFFEFA]">
              <Compass className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="font-display text-lg font-bold tracking-tight">Fetchly</span>
          </Link>

          <nav className="flex items-center gap-3">
            <span className="hidden rounded-full border border-[#F06436]/40 bg-[#F06436]/10 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-[#9c3211] uppercase sm:inline-flex">
              No-Auth Demo Mode
            </span>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 rounded-md bg-[#20201D] px-4 py-2 text-sm font-medium text-[#FFFEFA] hover:bg-[#353530]"
            >
              Enter Demo Dashboard
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </nav>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
        <div className="mb-8 rounded-lg border border-[#F06436]/35 bg-[#FFFEFA] px-4 py-3 text-xs text-[#20201D]/85">
          <strong className="font-semibold text-[#9c3211] uppercase">Hackathon Demo Mode:</strong>{' '}
          Authentication is bypassed for live judging. Switch between the server-assigned{' '}
          <strong className="font-semibold">Item Owner (Maya Lin)</strong> and{' '}
          <strong className="font-semibold">Finder (Devon Patel)</strong> personas inside the
          dashboard to test the full encrypted recovery workflow without creating an account.
        </div>

        <section className="grid gap-10 border-b border-[#D9D0C1] pb-14 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-8">
            <p className="inline-flex items-center gap-2 rounded-full border border-[#D9D0C1] bg-[#FFFEFA] px-3 py-1 text-xs font-medium tracking-wide uppercase">
              <ShieldCheck className="h-3.5 w-3.5 text-[#F06436]" aria-hidden="true" />
              Lost. Found. Reconnected.
            </p>
            <h1 className="mt-5 font-display text-4xl font-bold tracking-tight text-[#20201D] sm:text-5xl lg:text-6xl">
              Return lost belongings without leaking ownership proof.
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-[#20201D]/80 sm:text-lg">
              Public lost-and-found boards expose unredacted photos that invite false claims.
              Fetchly pairs fast deterministic matching with blinded cryptographic verification so
              only the true owner unlocks found-item photos and contact details.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                href="/dashboard"
                className="inline-flex h-11 items-center gap-2 rounded-md bg-[#CD441A] px-5 text-sm font-medium text-[#FFFEFA] hover:bg-[#B53913]"
              >
                Go to Dashboard
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/report/lost"
                className="inline-flex h-11 items-center gap-2 rounded-md border border-[#20201D] bg-[#FFFEFA] px-5 text-sm font-medium text-[#20201D] hover:bg-[#F5F1E8]"
              >
                Report Lost Item
              </Link>
              <Link
                href="/report/found"
                className="inline-flex h-11 items-center gap-2 rounded-md border border-[#D9D0C1] bg-[#FFFEFA] px-5 text-sm font-medium text-[#20201D] hover:bg-[#F5F1E8]"
              >
                Report Found Item
              </Link>
            </div>
          </div>

          <aside className="rounded-lg border border-[#D9D0C1] bg-[#FFFEFA] p-5 lg:col-span-4">
            <p className="text-xs font-semibold tracking-wide text-[#20201D]/65 uppercase">
              Privacy Guarantee
            </p>
            <ul className="mt-4 space-y-3 text-sm">
              <li className="flex items-start gap-2.5">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#F06436]" aria-hidden="true" />
                <span>
                  Found-item photos stay in private storage and are withheld until verification passes.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#20201D]" aria-hidden="true" />
                <span>
                  Finder private notes are encrypted at rest with AES-256-GCM and never exposed to claimants.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#20201D]" aria-hidden="true" />
                <span>
                  Authoritative scores come from deterministic rules; Gemini provides advisory explanations only.
                </span>
              </li>
            </ul>
          </aside>
        </section>

        <section className="border-b border-[#D9D0C1] py-14">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold tracking-wide text-[#F06436] uppercase">
                How Fetchly Works
              </p>
              <h2 className="mt-1 font-display text-2xl font-bold sm:text-3xl">
                Three-stage recovery pipeline
              </h2>
            </div>
            <p className="text-sm text-[#20201D]/70">
              Built around verifiable ownership instead of unscreened public galleries.
            </p>
          </div>

          <div className="grid gap-6 md:grid-cols-3">
            <div className="rounded-lg border border-[#D9D0C1] bg-[#FFFEFA] p-6">
              <div className="flex items-center justify-between">
                <span className="font-display text-xs font-semibold tracking-wider text-[#20201D]/60 uppercase tabular-nums">
                  01 / Detective
                </span>
                <FileSearch className="h-4 w-4 text-[#F06436]" aria-hidden="true" />
              </div>
              <h3 className="mt-4 font-display text-lg font-semibold">
                Deterministic Matching
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#20201D]/75">
                Reports immediately run through a weighted 100-point scoring engine across category,
                color, brand, distinguishing features, location, and date proximity, followed by
                optional Gemini visual enrichment.
              </p>
            </div>

            <div className="rounded-lg border border-[#D9D0C1] bg-[#FFFEFA] p-6">
              <div className="flex items-center justify-between">
                <span className="font-display text-xs font-semibold tracking-wider text-[#20201D]/60 uppercase tabular-nums">
                  02 / Verification
                </span>
                <ShieldCheck className="h-4 w-4 text-[#F06436]" aria-hidden="true" />
              </div>
              <h3 className="mt-4 font-display text-lg font-semibold">
                3-Question Hash Challenge
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#20201D]/75">
                Questions are generated strictly from the finder&apos;s encrypted private notes and
                salted-hashed with scrypt. Claimants must match at least 2 of 3 answers within 3
                server-locked attempts.
              </p>
            </div>

            <div className="rounded-lg border border-[#D9D0C1] bg-[#FFFEFA] p-6">
              <div className="flex items-center justify-between">
                <span className="font-display text-xs font-semibold tracking-wider text-[#20201D]/60 uppercase tabular-nums">
                  03 / Recovery
                </span>
                <Handshake className="h-4 w-4 text-[#F06436]" aria-hidden="true" />
              </div>
              <h3 className="mt-4 font-display text-lg font-semibold">
                Tracked Dual Handover
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#20201D]/75">
                Passing unlocks counterpart contact details and a 60-second signed photo URL so
                both parties can schedule a meetup and confirm return together.
              </p>
            </div>
          </div>
        </section>

        <section className="pt-14">
          <div className="rounded-lg border border-[#D9D0C1] bg-[#FFFEFA] p-6 sm:p-8">
            <div className="grid gap-8 md:grid-cols-2">
              <div>
                <h2 className="font-display text-xl font-bold">Lost your item?</h2>
                <p className="mt-2 text-sm text-[#20201D]/75">
                  Share general attributes, location, and an optional reference photo to receive
                  ranked matches and answer ownership challenges safely.
                </p>
                <Link
                  href="/report/lost"
                  className="mt-5 inline-flex items-center gap-2 rounded-md bg-[#20201D] px-4 py-2 text-sm font-medium text-[#FFFEFA] hover:bg-[#353530]"
                >
                  File a Lost Report
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
              <div className="border-t border-[#D9D0C1] pt-6 md:border-t-0 md:border-l md:pt-0 md:pl-8">
                <h2 className="font-display text-xl font-bold">Found an unattended item?</h2>
                <p className="mt-2 text-sm text-[#20201D]/75">
                  Upload a private photo and add hidden details only the real owner knows. Fetchly
                  screens claimants automatically before revealing your contact details.
                </p>
                <Link
                  href="/report/found"
                  className="mt-5 inline-flex items-center gap-2 rounded-md bg-[#F06436] px-4 py-2 text-sm font-medium text-[#FFFEFA] hover:bg-[#d95328]"
                >
                  File a Found Report
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
