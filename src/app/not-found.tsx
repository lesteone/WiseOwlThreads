import Link from "next/link";
import { buttonClass } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center text-center">
      <h1 className="font-display text-2xl font-semibold">Not found</h1>
      <p className="mt-2 text-sm text-zinc-500">That page or item doesn&apos;t exist.</p>
      <Link href="/" className={buttonClass("primary", "md", "mt-6")}>Back to dashboard</Link>
    </div>
  );
}
