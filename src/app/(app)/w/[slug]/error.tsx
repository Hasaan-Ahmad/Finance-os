"use client";
// Segment error boundary: friendly message plus a reference, never a stack trace.
import { Button, Card } from "@/components/ui/primitives";

export default function WorkspaceError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const forbidden = /permission/i.test(error.message);
  return (
    <Card className="mx-auto max-w-lg p-6 text-center">
      <h1 className="text-lg font-semibold">{forbidden ? "You don't have access to this" : "Something went wrong"}</h1>
      <p className="mt-2 text-sm text-muted">
        {forbidden ? "Ask a workspace owner or admin if you need this permission." : "Please try again. If it keeps happening, report the reference below."}
      </p>
      {error.digest ? <p className="mt-3 font-mono text-xs text-faint">Reference: {error.digest}</p> : null}
      {!forbidden ? (
        <Button className="mt-4" onClick={reset}>
          Try again
        </Button>
      ) : null}
    </Card>
  );
}
