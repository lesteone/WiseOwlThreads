import { SEASONS, type Season } from "./types";

/**
 * Print-on-demand selling calendar (US-centric). Each season has a LISTING
 * window: start listing ~6–10 weeks before the peak (Etsy indexing + shoppers
 * buy early) and stop once made-to-order production + shipping can no longer
 * arrive in time. Dates are month/day and approximate (Easter, Mother's Day
 * and Father's Day move each year). Pure functions: safe on client and server.
 */
type MD = [month: number, day: number];
interface SeasonInfo {
  label: string;
  /** When the event/peak happens (for display). */
  peak: string;
  /** Listing window [start, end]; may wrap the new year. */
  window: [MD, MD];
}

export const SEASON_INFO: Record<Season, SeasonInfo> = {
  evergreen: { label: "Evergreen", peak: "All year", window: [[1, 1], [12, 31]] },
  winter: { label: "Winter", peak: "Dec–Feb", window: [[10, 20], [2, 10]] },
  valentines: { label: "Valentine's Day", peak: "Feb 14", window: [[12, 1], [2, 5]] },
  "st-patricks": { label: "St. Patrick's Day", peak: "Mar 17", window: [[1, 15], [3, 8]] },
  easter: { label: "Easter", peak: "Late Mar–Apr", window: [[2, 1], [4, 1]] },
  spring: { label: "Spring", peak: "Mar–May", window: [[2, 1], [5, 10]] },
  "mothers-day": { label: "Mother's Day", peak: "2nd Sun of May", window: [[3, 10], [5, 1]] },
  graduation: { label: "Graduation", peak: "May–Jun", window: [[3, 15], [6, 5]] },
  "fathers-day": { label: "Father's Day", peak: "3rd Sun of Jun", window: [[4, 15], [6, 7]] },
  summer: { label: "Summer", peak: "Jun–Aug", window: [[4, 15], [8, 10]] },
  "july-4th": { label: "4th of July", peak: "Jul 4", window: [[5, 10], [6, 25]] },
  "back-to-school": { label: "Back to school", peak: "Aug–Sep", window: [[6, 15], [8, 31]] },
  fall: { label: "Fall", peak: "Sep–Nov", window: [[7, 25], [11, 5]] },
  halloween: { label: "Halloween", peak: "Oct 31", window: [[8, 1], [10, 18]] },
  thanksgiving: { label: "Thanksgiving", peak: "4th Thu of Nov", window: [[9, 15], [11, 12]] },
  holiday: { label: "Christmas & holidays", peak: "Dec 25", window: [[9, 15], [12, 8]] },
  "new-year": { label: "New Year", peak: "Dec 31", window: [[11, 10], [12, 22]] },
};

export type SeasonStatus = "now" | "soon" | "off";
const SOON_DAYS = 56; // windows opening within 8 weeks are "coming up"

const dayOfYear = (d: Date) => Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 0)) / 86400000);
const mdToDoy = ([m, day]: MD) => dayOfYear(new Date(2025, m - 1, day)); // non-leap reference year
const inRange = (x: number, a: number, b: number) => (a <= b ? x >= a && x <= b : x >= a || x <= b);
const daysUntil = (from: number, to: number) => (to - from + 365) % 365;

export function seasonStatus(season: Season, today = new Date()): { status: SeasonStatus; daysLeft?: number; opensIn?: number } {
  if (season === "evergreen") return { status: "now" };
  const info = SEASON_INFO[season];
  if (!info) return { status: "now" };
  const t = Math.min(dayOfYear(today), 365);
  const [a, b] = info.window.map(mdToDoy);
  if (inRange(t, a, b)) return { status: "now", daysLeft: daysUntil(t, b) };
  const opensIn = daysUntil(t, a);
  return opensIn <= SOON_DAYS ? { status: "soon", opensIn } : { status: "off", opensIn };
}

const fmtMD = ([m, d]: MD) => new Date(2025, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
export const seasonLabel = (s: string) => SEASON_INFO[s as Season]?.label ?? s;
export const listingWindowText = (s: Season) => (s === "evergreen" ? "All year" : `${fmtMD(SEASON_INFO[s].window[0])} – ${fmtMD(SEASON_INFO[s].window[1])}`);

/** Seasons worth designing for today: in their listing window now, then those opening soon. */
export function sellingCalendar(today = new Date()) {
  const rows = SEASONS.filter((s) => s !== "evergreen").map((s) => ({ season: s, ...seasonStatus(s, today), info: SEASON_INFO[s] }));
  return {
    now: rows.filter((r) => r.status === "now").sort((a, b) => (a.daysLeft ?? 0) - (b.daysLeft ?? 0)),
    soon: rows.filter((r) => r.status === "soon").sort((a, b) => (a.opensIn ?? 0) - (b.opensIn ?? 0)),
    off: rows.filter((r) => r.status === "off"),
  };
}

/** Text block for the AI prompt. */
export function calendarForPrompt(today = new Date()) {
  const c = sellingCalendar(today);
  const line = (r: (typeof c.now)[number]) => `- "${r.season}" (${r.info.label}, peak ${r.info.peak}; list ${listingWindowText(r.season)})`;
  return [
    `Today is ${today.toISOString().slice(0, 10)}. Print-on-demand items take 1–2 weeks to produce and ship, and Etsy listings need weeks to gain traction.`,
    `Seasons in their listing window NOW:\n${c.now.map(line).join("\n") || "- (none)"}`,
    `Seasons opening SOON (start designing now):\n${c.soon.map(line).join("\n") || "- (none)"}`,
    `Out of season, do NOT suggest unless the user explicitly asks: ${c.off.map((r) => r.season).join(", ")}.`,
  ].join("\n");
}
