import "server-only";
import type { Repository } from "../db";
import { WORKFLOW_STEPS, type LaunchWorkflow, type WorkflowStepKey } from "../types";
import { nowISO, uid } from "../utils";

export async function getWorkflowForDesign(repo: Repository, designId: string) {
  return (await repo.workflows.list()).find((w) => w.designId === designId) ?? null;
}

export async function ensureWorkflow(repo: Repository, designId: string): Promise<LaunchWorkflow> {
  const existing = await getWorkflowForDesign(repo, designId);
  if (existing) return existing;
  const now = nowISO();
  return repo.workflows.insert({
    id: uid("wf"),
    designId,
    listingId: null,
    createdAt: now,
    updatedAt: now,
    steps: WORKFLOW_STEPS.map((s) => ({ key: s.key, status: s.key === "design_created" ? "complete" : "pending", approvedAt: s.key === "design_created" ? now : null })),
  });
}

/** Mark a step complete as a side effect of an action the user took (e.g. generating copy). */
export async function completeStep(repo: Repository, designId: string, key: WorkflowStepKey, extra: Partial<LaunchWorkflow> = {}) {
  const wf = await ensureWorkflow(repo, designId);
  const steps = wf.steps.map((s) => (s.key === key && s.status !== "complete" ? { ...s, status: "complete" as const, approvedAt: nowISO() } : s));
  return repo.workflows.update(wf.id, { ...extra, steps, updatedAt: nowISO() });
}

export async function resetStep(repo: Repository, designId: string, key: WorkflowStepKey) {
  const wf = await getWorkflowForDesign(repo, designId);
  if (!wf) return null;
  const steps = wf.steps.map((s) => (s.key === key ? { ...s, status: "pending" as const, approvedAt: null } : s));
  return repo.workflows.update(wf.id, { steps, updatedAt: nowISO() });
}
