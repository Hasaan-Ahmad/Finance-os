"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/platform/auth/client";
import { Button, Notice } from "@/components/ui/primitives";

export function AcceptInvitationButton({ invitationId, slug }: { invitationId: string; slug: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <div className="space-y-3">
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <Button
        disabled={pending}
        onClick={async () => {
          setPending(true);
          const { error } = await authClient.organization.acceptInvitation({ invitationId });
          setPending(false);
          if (error) {
            setError(error.message ?? "Could not accept the invitation.");
            return;
          }
          router.replace(`/w/${slug}`);
        }}
      >
        {pending ? "Joining…" : "Accept invitation"}
      </Button>
    </div>
  );
}
