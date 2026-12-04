export default function Loading() {
  return (
    <div className="space-y-6">
      <div className="h-8 w-64 animate-pulse rounded-lg bg-zinc-200/70" />
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-28 animate-pulse rounded-2xl bg-zinc-200/60" />)}</div>
      <div className="h-96 animate-pulse rounded-2xl bg-zinc-200/50" />
    </div>
  );
}
