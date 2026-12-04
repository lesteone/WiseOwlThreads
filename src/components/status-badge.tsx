import { Badge, type BadgeTone } from "./ui/badge";
import type { DesignStatus, ListingStatus } from "@/lib/types";

const MAP: Record<DesignStatus | ListingStatus, { tone: BadgeTone; label: string }> = {
  draft: { tone: "neutral", label: "Draft" },
  saved: { tone: "amber", label: "Needs approval" },
  approved: { tone: "green", label: "Approved" },
  rejected: { tone: "red", label: "Rejected" },
  archived: { tone: "neutral", label: "Archived" },
  reviewed: { tone: "blue", label: "Reviewed" },
  ready: { tone: "green", label: "Ready" },
};

export function StatusBadge({ status }: { status: DesignStatus | ListingStatus }) {
  const m = MAP[status];
  return <Badge tone={m.tone}>{m.label}</Badge>;
}
