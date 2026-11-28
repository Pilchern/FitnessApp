"use client";

import { useEffect } from "react";
import { RouteErrorState } from "@/components/shared/route-error-state";

type ProtectedErrorProps = {
  error: Error & { digest?: string };
  reset: () => void;
};

export default function ProtectedError({ error, reset }: ProtectedErrorProps) {
  useEffect(() => {
    console.error("[route-error]", error);
  }, [error]);

  // Client errors keep their message. Server errors arrive with the message
  // stripped in production, so the digest is what to search the Vercel logs for.
  const detail = [
    `${error.name}: ${error.message}`,
    error.digest ? `digest ${error.digest}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <RouteErrorState
      title="Something went wrong"
      description="We couldn't load this page. Try again — if the issue continues, refreshing the whole app usually helps."
      detail={detail}
      reset={reset}
    />
  );
}
