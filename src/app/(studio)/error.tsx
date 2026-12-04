"use client";
import { Button } from "@/components/ui/button";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-md py-24 text-center">
      <h2 className="font-display text-lg font-semibold">Something went wrong</h2>
      <p className="mt-2 text-sm text-zinc-500">{error.message || "An unexpected error occurred."}</p>
      <Button className="mt-6" onClick={reset}>Try again</Button>
    </div>
  );
}
