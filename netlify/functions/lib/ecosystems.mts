import { norm } from "./identity.mts";

// ECOSYSTEMS — the network's geography as a lookup (plan 04, task 2; the canon is
// platform/ECOSYSTEMS.md). The rule: a small hand-checkable SoCal table now, a
// PLANETARY SHAPE forever. This module is pure and placeless — it knows the shape
// of an entry, never which places are in the table (that's the JSON's job). A
// location matching no row gets the graceful no; the caller counts the refusal,
// and refusals are how the table earns its next rows.

export type Ecosystem = {
  id: string;
  anchor_name: string;
  blurb?: string;
  macro: string;
  meso: string;
  fact: string;
  cities: string[];
};

export type EcosystemTable = { plain_question?: string; table: Ecosystem[] };

// Match a self-reported location (or an explicit pick from the list) to one
// ecosystem. A picked id wins outright (the member chose from the pick-list). A
// free-typed location matches a city keyword only on WHOLE-WORD boundaries, so
// "Joshua Tree, CA" matches "joshua tree" but "Iceland" never matches a stray
// "la". No geolocation, no coordinates — just the words the person offered.
// Returns null for no match (the graceful no).
function wordMatch(haystack: string, needle: string): boolean {
  if (!needle) return false;
  const esc = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${esc}([^a-z0-9]|$)`, "i").test(haystack);
}

export function matchEcosystem(
  data: EcosystemTable,
  location: string,
  pickedId?: string
): Ecosystem | null {
  const rows = data.table ?? [];
  if (pickedId) return rows.find((e) => e.id === pickedId) ?? null;
  const loc = norm(location);
  if (!loc) return null;
  for (const e of rows) {
    for (const c of e.cities) {
      if (wordMatch(loc, norm(c))) return e;
    }
  }
  return null;
}

// The host-facing profile unit (v1.1 three scales): macro > meso > micro, where
// micro is the host's OWN community answer (their city), promoted from a display
// flag to the third rung. The one checkable fact rides along — geography told
// honestly, the honest-alien rule applied to place.
export function ecosystemProfile(e: Ecosystem, community: string): {
  ecosystem_id: string;
  anchor_name: string;
  macro: string;
  meso: string;
  micro: string;
  fact: string;
  unit: string;
} {
  const micro = norm(community) || "your community";
  return {
    ecosystem_id: e.id,
    anchor_name: e.anchor_name,
    macro: e.macro,
    meso: e.meso,
    micro,
    fact: e.fact,
    unit: `${e.macro} > ${e.meso} > ${micro}`,
  };
}

// The refusal tally key: a coarse, aggregate region token from what the person
// typed — NOT a list of people, just a count of "somewhere we don't cover yet."
// Keyed on a normalized location slug so demand from one place accumulates.
export function refusalKey(location: string): string {
  const slug = norm(location).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return slug || "unknown";
}
