// THE AVAILABILITY WINDOW (plan 23, task 2) — the one generic engine change
// the Catalog needed. Any spec MAY carry `availability: {opens, closes}` as
// calendar days (YYYY-MM-DD) on the valley's clock, Pacific time: open from the
// first moment of `opens`, closed from the first moment of `closes`. Either end
// may be absent. A spec without `availability` is always open, so nothing that
// existed before October 2, 2026 changes.
//
// Pure date logic, like seasons.mts's evaluate(): no fetch, no model, no store.
// A volume that disappears on its own is the CONSENT rule applied to the offer: the offer goes away on
// its own; what a member chose to keep never does.

export type Availability = { opens?: string; closes?: string };
export type WindowState = "before" | "open" | "closed";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

// The calendar day in the valley, whatever the server's clock says.
export function pacificDay(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function windowState(av: Availability | undefined | null, now: Date = new Date()): WindowState {
  if (!av) return "open";
  const day = pacificDay(now);
  if (av.opens && DAY.test(av.opens) && day < av.opens) return "before";
  if (av.closes && DAY.test(av.closes) && day >= av.closes) return "closed";
  return "open";
}

// For pages: whole days left until the close, counted on the valley's clock
// (the close day itself is 0). null when there is no close or it has passed.
export function daysLeft(av: Availability | undefined | null, now: Date = new Date()): number | null {
  if (!av?.closes || !DAY.test(av.closes)) return null;
  const today = Date.parse(pacificDay(now) + "T00:00:00Z");
  const close = Date.parse(av.closes + "T00:00:00Z");
  const n = Math.round((close - today) / 86_400_000);
  return n >= 0 ? n : null;
}

// For the validator and tests: a well-formed window.
export function availabilityProblems(av: unknown): string[] {
  if (av === undefined) return [];
  if (!av || typeof av !== "object" || Array.isArray(av)) return ["availability: must be an object {opens?, closes?}"];
  const { opens, closes } = av as Record<string, unknown>;
  const out: string[] = [];
  if (opens !== undefined && !(typeof opens === "string" && DAY.test(opens))) out.push("availability.opens: must be YYYY-MM-DD");
  if (closes !== undefined && !(typeof closes === "string" && DAY.test(closes))) out.push("availability.closes: must be YYYY-MM-DD");
  if (typeof opens === "string" && typeof closes === "string" && DAY.test(opens) && DAY.test(closes) && opens >= closes) {
    out.push("availability: opens must come before closes");
  }
  return out;
}
