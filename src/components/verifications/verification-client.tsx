'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, Lock, ShieldCheck } from 'lucide-react';
import { Badge, Button, FieldLabel, Input, Notice, Panel } from '@/components/ui/primitives';

interface Question {
  id: 'q1' | 'q2' | 'q3';
  prompt: string;
  format_hint: string;
}

interface VerificationSessionPayload {
  id: string;
  match_id: string;
  status: string;
  attempts_used: number;
  max_attempts: number;
  questions: Question[];
  passed_count: number | null;
  is_claimant: boolean;
  recovery_id: string | null;
}

export function VerificationClient({ sessionId }: { sessionId: string }) {
  const [session, setSession] = useState<VerificationSessionPayload | null>(null);
  const [answers, setAnswers] = useState<Record<'q1' | 'q2' | 'q3', string>>({
    q1: '',
    q2: '',
    q3: '',
  });
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: 'sage' | 'signal' | 'danger';
    title: string;
    message: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSession = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/verifications/${sessionId}`);
      if (!res.ok) {
        setError('Verification session could not be loaded.');
        return;
      }
      const data = (await res.json()) as { verification_session: VerificationSessionPayload };
      setSession(data.verification_session);
    } catch {
      setError('Network error while loading verification challenge.');
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session) return;
    setSubmitting(true);
    setError(null);
    setFeedback(null);

    try {
      const res = await fetch(`/api/verifications/${session.id}/submit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          answers: [
            { question_id: 'q1', answer: answers.q1 },
            { question_id: 'q2', answer: answers.q2 },
            { question_id: 'q3', answer: answers.q3 },
          ],
        }),
      });

      const data = (await res.json()) as {
        passed?: boolean;
        status?: string;
        passed_count?: number;
        total_questions?: number;
        attempts_used?: number;
        max_attempts?: number;
        recovery_id?: string | null;
        error?: { message?: string };
      };

      if (!res.ok) {
        setError(data.error?.message ?? 'Unable to validate answers.');
        await loadSession();
        return;
      }

      if (data.passed) {
        setFeedback({
          tone: 'sage',
          title: 'Ownership verified',
          message: `Matched ${data.passed_count}/${data.total_questions} questions. Counterpart contact details and the found-item photo are now unlocked.`,
        });
      } else if (data.status === 'locked') {
        setFeedback({
          tone: 'danger',
          title: 'Session locked',
          message: 'Maximum verification attempts (3) reached without passing. This match has been rejected.',
        });
      } else {
        const remaining = (data.max_attempts ?? 3) - (data.attempts_used ?? 0);
        setFeedback({
          tone: 'signal',
          title: 'Verification not passed yet',
          message: `Matched ${data.passed_count}/${data.total_questions} questions (at least 2 required). You have ${remaining} attempt(s) remaining.`,
        });
      }

      await loadSession();
    } catch {
      setError('Network error while submitting answers.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="h-64 animate-pulse rounded-lg border border-[#D9D0C1] bg-[#FFFEFA]" />
    );
  }

  if (error && !session) {
    return (
      <Notice tone="danger" title="Unavailable">
        {error}
      </Notice>
    );
  }

  if (!session) return null;

  const remainingAttempts = Math.max(0, session.max_attempts - session.attempts_used);

  return (
    <div className="space-y-6">
      <div className="border-b border-[#D9D0C1] pb-5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            tone={
              session.status === 'passed'
                ? 'sage'
                : session.status === 'locked'
                  ? 'danger'
                  : 'signal'
            }
          >
            Status: {session.status}
          </Badge>
          <span className="text-xs font-semibold text-[#20201D] tabular-nums">
            Attempts used: {session.attempts_used} / {session.max_attempts}
          </span>
        </div>
        <h1 className="mt-2 font-display text-3xl font-bold text-[#20201D]">
          Ownership Verification Challenge
        </h1>
        <p className="mt-1 text-sm text-[#20201D]/75">
          Questions are derived strictly from the finder&apos;s encrypted private notes. Answer at
          least 2 of 3 concisely to unlock recovery.
        </p>
      </div>

      {error && (
        <Notice tone="danger" title="Submission error">
          {error}
        </Notice>
      )}

      {feedback && (
        <Notice tone={feedback.tone} title={feedback.title}>
          {feedback.message}
        </Notice>
      )}

      {session.status === 'passed' && (
        <Panel className="p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-5 w-5 text-[#20201D]" aria-hidden="true" />
              <div>
                <h2 className="font-display text-lg font-semibold">Verification Passed</h2>
                <p className="text-sm text-[#20201D]/75">
                  A recovery record has been created. Coordinate handover location and timing now.
                </p>
              </div>
            </div>
            {session.recovery_id && (
              <Link
                href={`/recoveries/${session.recovery_id}`}
                className="inline-flex h-10 items-center gap-2 rounded-md bg-[#F06436] px-5 text-sm font-medium text-[#FFFEFA] hover:bg-[#d95328]"
              >
                Open Recovery Tracker
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}
          </div>
        </Panel>
      )}

      {session.status === 'locked' && (
        <Notice tone="danger" title="Challenge Locked">
          <span className="inline-flex items-center gap-2">
            <Lock className="h-4 w-4" aria-hidden="true" />
            All 3 attempts were exhausted. Found-item photos and contact details remain sealed.
          </span>
        </Notice>
      )}

      {!session.is_claimant && (
        <Notice tone="neutral" title="Finder View (Read-Only)">
          You are viewing this challenge as the finder. Only the claimant can submit answers.
        </Notice>
      )}

      <Panel className="p-6">
        <form onSubmit={handleSubmit} className="space-y-5">
          {session.questions.map((q, index) => (
            <div key={q.id} className="border-b border-[#D9D0C1]/70 pb-5 last:border-b-0 last:pb-0">
              <div className="flex items-center justify-between gap-2">
                <FieldLabel htmlFor={q.id} required>
                  Question {index + 1}
                </FieldLabel>
                <span className="text-xs text-[#20201D]/60">Format: {q.format_hint}</span>
              </div>
              <p className="mt-1 text-sm font-medium text-[#20201D]">{q.prompt}</p>
              {session.is_claimant && session.status === 'pending' && (
                <Input
                  id={q.id}
                  required
                  maxLength={100}
                  placeholder={`Short answer (${q.format_hint})`}
                  value={answers[q.id]}
                  onChange={(e) =>
                    setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                  }
                />
              )}
            </div>
          ))}

          {session.is_claimant && session.status === 'pending' && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <span className="text-xs text-[#20201D]/70 tabular-nums">
                Remaining attempts: {remainingAttempts} · Deterministic scrypt check (&lt; 500ms)
              </span>
              <Button type="submit" variant="primary" size="lg" disabled={submitting}>
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                {submitting ? 'Verifying Hashes...' : 'Submit Answers'}
              </Button>
            </div>
          )}
        </form>
      </Panel>
    </div>
  );
}
