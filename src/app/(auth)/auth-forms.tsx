"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { authClient } from "@/platform/auth/client";
import { Button, Card, Input, Label, Notice } from "@/components/ui/primitives";

function safeNext(next: string | undefined): string {
  // Only same-site relative paths (open-redirect defense).
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

export function SignInForm({ next }: { next?: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    const { error } = await authClient.signIn.email({
      email: String(form.get("email")),
      password: String(form.get("password")),
    });
    setPending(false);
    if (error) {
      setError(error.status === 429 ? "Too many attempts. Please wait a minute." : (error.message ?? "Invalid email or password."));
      return;
    }
    router.replace(safeNext(next));
    router.refresh();
  }

  return (
    <Card className="p-6">
      <h1 className="text-xl font-semibold">Sign in</h1>
      <form onSubmit={onSubmit} className="mt-5 space-y-4">
        {error ? <Notice tone="danger">{error}</Notice> : null}
        <div>
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required className="mt-1.5" />
        </div>
        <div>
          <Label htmlFor="password">Password</Label>
          <Input id="password" name="password" type="password" autoComplete="current-password" required className="mt-1.5" />
        </div>
        <Button type="submit" className="w-full" disabled={pending}>
          {pending ? "Signing in…" : "Sign in"}
        </Button>
      </form>
      <div className="mt-5 flex justify-between text-sm">
        <Link href="/forgot-password" className="text-accent hover:underline">
          Forgot password?
        </Link>
        <Link href={`/sign-up${next ? `?next=${encodeURIComponent(next)}` : ""}`} className="text-accent hover:underline">
          Create account
        </Link>
      </div>
    </Card>
  );
}

export function SignUpForm({ next, email: presetEmail }: { next?: string; email?: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password"));
    if (password !== String(form.get("confirm"))) {
      setError("Passwords do not match.");
      return;
    }
    setPending(true);
    setError(null);
    const { data, error } = await authClient.signUp.email({
      name: String(form.get("name")),
      email: String(form.get("email")),
      password,
    });
    setPending(false);
    if (error) {
      setError(error.message ?? "Could not create the account.");
      return;
    }
    if (data && !data.token) {
      setInfo("Check your email to verify your address, then sign in.");
      return;
    }
    router.replace(safeNext(next));
    router.refresh();
  }

  return (
    <Card className="p-6">
      <h1 className="text-xl font-semibold">Create your account</h1>
      <form onSubmit={onSubmit} className="mt-5 space-y-4">
        {error ? <Notice tone="danger">{error}</Notice> : null}
        {info ? <Notice tone="positive">{info}</Notice> : null}
        <div>
          <Label htmlFor="name">Name</Label>
          <Input id="name" name="name" autoComplete="name" required className="mt-1.5" />
        </div>
        <div>
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="email" defaultValue={presetEmail} required className="mt-1.5" />
        </div>
        <div>
          <Label htmlFor="password">Password</Label>
          <Input id="password" name="password" type="password" autoComplete="new-password" minLength={12} required className="mt-1.5" />
          <p className="mt-1 text-xs text-faint">At least 12 characters.</p>
        </div>
        <div>
          <Label htmlFor="confirm">Confirm password</Label>
          <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required className="mt-1.5" />
        </div>
        <Button type="submit" className="w-full" disabled={pending}>
          {pending ? "Creating account…" : "Create account"}
        </Button>
      </form>
      <p className="mt-5 text-center text-sm">
        Already have an account?{" "}
        <Link href={`/sign-in${next ? `?next=${encodeURIComponent(next)}` : ""}`} className="text-accent hover:underline">
          Sign in
        </Link>
      </p>
    </Card>
  );
}

export function ForgotPasswordForm({ mailEnabled }: { mailEnabled: boolean }) {
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    const form = new FormData(event.currentTarget);
    await authClient.requestPasswordReset({ email: String(form.get("email")), redirectTo: "/reset-password" });
    setPending(false);
    setDone(true); // Same response whether or not the account exists (AUTH-004).
  }

  if (!mailEnabled) {
    return (
      <Card className="p-6">
        <h1 className="text-xl font-semibold">Reset password</h1>
        <p className="mt-3 text-sm text-muted">
          Email is not configured on this instance, so reset links cannot be sent. Ask the person who runs this Finance OS instance
          to reset your password.
        </p>
      </Card>
    );
  }
  return (
    <Card className="p-6">
      <h1 className="text-xl font-semibold">Reset password</h1>
      {done ? (
        <p className="mt-4 text-sm text-muted">If an account exists for that email, a reset link is on its way. It is valid for 1 hour.</p>
      ) : (
        <form onSubmit={onSubmit} className="mt-5 space-y-4">
          <div>
            <Label htmlFor="email">Email</Label>
            <Input id="email" name="email" type="email" required className="mt-1.5" />
          </div>
          <Button type="submit" className="w-full" disabled={pending}>
            Send reset link
          </Button>
        </form>
      )}
    </Card>
  );
}

export function ResetPasswordForm({ token }: { token?: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const { error } = await authClient.resetPassword({ newPassword: String(form.get("password")), token: token ?? "" });
    if (error) {
      setError(error.message ?? "The link is invalid or has expired.");
      return;
    }
    router.replace("/sign-in");
  }

  return (
    <Card className="p-6">
      <h1 className="text-xl font-semibold">Choose a new password</h1>
      <form onSubmit={onSubmit} className="mt-5 space-y-4">
        {error ? <Notice tone="danger">{error}</Notice> : null}
        <div>
          <Label htmlFor="password">New password</Label>
          <Input id="password" name="password" type="password" minLength={12} required className="mt-1.5" />
        </div>
        <Button type="submit" className="w-full">
          Save password
        </Button>
      </form>
    </Card>
  );
}
