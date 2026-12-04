import { getRepositoryOrRedirect } from "@/lib/db";
import { isOpenAIEnabled } from "@/lib/config";
import type { DesignBrief } from "@/lib/types";
import { DesignStudio } from "./design-studio";

export const metadata = { title: "Design Studio" };

type SP = Promise<{ trend?: string; project?: string; design?: string }>;

export default async function StudioPage({ searchParams }: { searchParams: SP }) {
  const { trend: trendId, project: projectId, design: designId } = await searchParams;
  const repo = await getRepositoryOrRedirect();
  const settings = await repo.settings.get();

  let brief: DesignBrief = {
    concept: "", text: "", niche: "", audience: "", style: settings.defaultStyles[0] ?? "vintage-distressed",
    palette: ["#F2E8CF", "#E07A5F", "#3D405B", "#81B29A"], complexity: "moderate",
    productType: settings.defaultProducts[0] ?? "tshirt", placement: "front-center", instructions: "",
  };
  let project = projectId ? await repo.projects.get(projectId) : null;
  let trendLabel: string | null = null;

  if (designId) {
    const d = await repo.designs.get(designId);
    if (d) {
      brief = d.brief;
      project = await repo.projects.get(d.projectId);
    }
  }
  if (project) brief = project.brief;
  if (!project && trendId) {
    const t = await repo.trends.get(trendId);
    if (t) {
      trendLabel = t.title;
      brief = { ...brief, concept: `${t.concept} Artwork: ${t.suggestedArtwork}.`, text: t.phrases[0] ?? "", niche: t.niche, audience: t.audience, style: t.style, palette: t.palette };
    }
  }
  const designs = project ? (await repo.designs.list()).filter((d) => d.projectId === project!.id) : [];

  return (
    <DesignStudio
      key={project?.id ?? trendId ?? "new"}
      initialBrief={brief}
      initialProject={project ? { id: project.id, name: project.name } : null}
      initialDesigns={designs}
      initialSelected={designId ?? designs[0]?.id ?? null}
      trendId={trendId ?? null}
      trendLabel={trendLabel}
      defaultCount={settings.image.variations}
      aiLive={isOpenAIEnabled()}
    />
  );
}
