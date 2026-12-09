'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { signUpWithEmail } from '@/lib/auth/client';
import { Button, FieldLabel, Input, Notice } from '@/components/ui/primitives';

export function RegisterForm() {
  const router = useRouter();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);

    const result = await signUpWithEmail({
      full_name: fullName,
      email,
      password,
    });
    setSubmitting(false);

    if (!result.ok) {
      setError(result.error ?? 'Unable to create account.');
      return;
    }

    if (result.needsEmailConfirmation) {
      setNotice('Check your email to confirm your account before signing in.');
      return;
    }

    router.push('/dashboard');
    router.refresh();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && (
        <Notice tone="danger" title="Registration failed">
          {error}
        </Notice>
      )}

      {notice && (
        <Notice tone="sage" title="Confirm your email">
          {notice}
        </Notice>
      )}

      <div>
        <FieldLabel htmlFor="full_name" required>
          Full name
        </FieldLabel>
        <Input
          id="full_name"
          name="full_name"
          type="text"
          required
          minLength={2}
          maxLength={80}
          autoComplete="name"
          placeholder="Maya Sharma"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
        />
      </div>

      <div>
        <FieldLabel htmlFor="email" required>
          Email
        </FieldLabel>
        <Input
          id="email"
          name="email"
          type="email"
          required
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>

      <div>
        <FieldLabel htmlFor="password" required>
          Password
        </FieldLabel>
        <Input
          id="password"
          name="password"
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          placeholder="Minimum 8 characters"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>

      <Button type="submit" variant="primary" size="lg" disabled={submitting} className="w-full">
        {submitting ? 'Creating account...' : 'Create account'}
      </Button>

      <p className="text-center text-sm text-[#20201D]/70">
        Already have an account?{' '}
        <Link href="/login" className="font-medium text-[#20201D] underline underline-offset-4">
          Sign in
        </Link>
      </p>
    </form>
  );
}
