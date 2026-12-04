"use client";
import { X } from "lucide-react";
import { useState } from "react";

export function TagInput({ value, onChange, max, maxLength, placeholder }: { value: string[]; onChange: (v: string[]) => void; max?: number; maxLength?: number; placeholder?: string }) {
  const [draft, setDraft] = useState("");
  const add = (raw: string) => {
    const parts = raw.split(",").map((s) => s.trim()).filter(Boolean);
    const next = [...value];
    for (const p of parts) {
      const t = maxLength ? p.slice(0, maxLength) : p;
      if (!next.includes(t) && (!max || next.length < max)) next.push(t);
    }
    onChange(next);
    setDraft("");
  };
  return (
    <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-2 py-1.5 focus-within:border-brand-400 focus-within:ring-4 focus-within:ring-brand-100">
      {value.map((t) => (
        <span key={t} className="inline-flex items-center gap-1 rounded-lg bg-zinc-100 py-0.5 pl-2 pr-1 text-xs text-zinc-700">
          {t}
          {maxLength && t.length > maxLength && <span className="text-red-500">!</span>}
          <button type="button" onClick={() => onChange(value.filter((x) => x !== t))} className="rounded p-0.5 hover:bg-zinc-200" aria-label={`Remove ${t}`}>
            <X className="size-3" />
          </button>
        </span>
      ))}
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            add(draft);
          } else if (e.key === "Backspace" && !draft && value.length) onChange(value.slice(0, -1));
        }}
        onBlur={() => draft && add(draft)}
        placeholder={max && value.length >= max ? "" : placeholder ?? "Add and press Enter"}
        disabled={!!max && value.length >= max}
        className="min-w-[8rem] flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-zinc-400"
      />
    </div>
  );
}
