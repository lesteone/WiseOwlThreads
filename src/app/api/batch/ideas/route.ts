import { z } from "zod";
import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";
import { describeAIError, getAIProvider } from "@/lib/ai";
import { checkPromptSafety } from "@/lib/ai/safety";
import { UserFacingError } from "@/lib/services/designs";

export const maxDuration = 120;

const Body = z.object({ theme: z.string().trim().min(2).max(200), count: z.number().int().min(2).max(20) });

/** Drafts a set of matching design ideas for one theme. Nothing is saved; the user edits them first. */
export const POST = handle(async (req: Request) => {
  await getRepository(); // auth check
  const { theme, count } = Body.parse(await req.json());
  const themeCheck = checkPromptSafety(theme);
  if (!themeCheck.ok) throw new UserFacingError(`That theme names protected brands (${themeCheck.matches.join(", ")}). Describe it without the brand, e.g. "German sports cars" or "90s tuner culture".`);
  let ideas;
  try {
    ideas = await getAIProvider().generateThemeIdeas(theme, count);
  } catch (e) {
    if (e instanceof z.ZodError) throw new UserFacingError("The AI response did not match the expected format. Try again.", 502);
    throw new UserFacingError(describeAIError(e), 502);
  }
  // Drop anything that slipped past the prompt's brand rules.
  const safe = ideas.filter((i) => checkPromptSafety(i.text, i.concept).ok);
  return { ideas: safe, dropped: ideas.length - safe.length };
});
