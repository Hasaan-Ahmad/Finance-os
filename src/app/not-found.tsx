import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 px-4 text-center">
      <h1 className="text-2xl font-semibold">Not found</h1>
      <p className="max-w-sm text-sm text-muted">This page doesn&apos;t exist or you don&apos;t have access to it.</p>
      <Link href="/" className="text-sm text-accent hover:underline">
        Go to your workspace
      </Link>
    </main>
  );
}
