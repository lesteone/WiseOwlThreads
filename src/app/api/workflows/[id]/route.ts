import { z } from "zod";
import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";
import { UserFacingError } from "@/lib/services/designs";
import { requiredBeforePublish } from "@/lib/services/printify";
import { WORKFLOW_STEPS } from "@/lib/types";
import { nowISO } from "@/lib/utils";

type Ctx = { params: Promise<{ id: string }> };

const Body = z.object({
  step: z.enum(WORKFLOW_STEPS.map((s) => s.key) as [string, ...string[]]),
  action: z.enum(["approve", "reset"]),
  note: z.string().max(500).optional(),
  /** Required for the "published" step — explicit human confirmation. */
  confirm: z.boolean().optional(),
});

/** Human review gate for each launch step. Nothing here talks to Shopify/Etsy. */
export const PATCH = handle(async (req: Request, { params }: Ctx) => {
  const repo = await getRepository();
  const wf = await repo.workflows.get((await params).id);
  if (!wf) throw new UserFacingError("Workflow not found", 404);
  const { step, action, note, confirm } = Body.parse(await req.json());
  const idx = wf.steps.findIndex((s) => s.key === step);

  if (action === "approve") {
    if (step === "published") {
      const incomplete = requiredBeforePublish(wf).filter((s) => s.status !== "complete");
      if (incomplete.length) throw new UserFacingError("Complete and approve every earlier step before marking as published.");
      if (!confirm) throw new UserFacingError("Publishing requires explicit confirmation.");
    }
    if (step === "design_approved") {
      await repo.designs.update(wf.designId, { status: "approved", updatedAt: nowISO() });
    }
  }
  const steps = wf.steps.map((s, i) =>
    i === idx
      ? {
          ...s,
          status: action === "approve" ? ("complete" as const) : ("pending" as const),
          approvedAt: action === "approve" ? nowISO() : null,
          note: note ?? s.note ?? null,
          // Reopening forgets the link to the external draft; the Printify product itself is left untouched.
          ref: action === "reset" ? null : (s.ref ?? null),
        }
      : s,
  );
  return repo.workflows.update(wf.id, { steps, updatedAt: nowISO() });
});
