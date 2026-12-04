"use client";
import { Button } from "@/components/ui/button";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-md py-24 text-center">
      <h2 className="font-display text-lg font-semibold">Something went wrong</h2>
      <p className="mt-2 text-sm text-zinc-500">
        {error.digest
          ? "A server error occurred. The details are hidden here for security but are recorded in your hosting logs."
          : error.message || "An unexpected error occurred."}
      </p>
      {error.digest && (
        <p className="mt-3 text-xs text-zinc-400">
          Error ID: <code className="rounded bg-zinc-100 px-1.5 py-0.5 text-zinc-600">{error.digest}</code> — search for it in Vercel → your project → Logs.
        </p>
      )}
      <Button className="mt-6" onClick={reset}>Try again</Button>
    </div>
  );
}
