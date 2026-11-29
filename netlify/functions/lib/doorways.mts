import registry from "../../../platform/doorways.json" with { type: "json" };

// THE DOORWAY REGISTRY, server-side (plan 07). The one place that knows which
// doors exist, so provenance validation lives out of the engine (which stays
// generic and knows nothing of doorways). A `?door=<id>` is honored only if it
// names a real, walkable door here (status live or seed) — ideas are seeds in
// the ledger, not passable doors. An unknown id is ignored silently: no error
// surface to probe (DOORWAYS.md clause 2).

export type Meter = "google-free" | "anthropic-capped" | "none";
export type DoorStatus = "live" | "seed" | "idea";

export type Doorway = {
  id: string;
  name: string;
  covenant: string;
  url?: string;
  status: DoorStatus;
  meter: Meter;
  passage?: string;
};

export const doorways: Doorway[] = (registry as { doorways: Doorway[] }).doorways;

// The set of ids that may appear as ?door= provenance: real doors only, never
// ideas. Built once at module load.
const WALKABLE = new Set(
  doorways.filter((d) => d.status !== "idea").map((d) => d.id)
);

// Is this a real door whose id may be honored as arrival provenance? An unknown
// or idea-only id returns false, and the caller drops it silently.
export function isKnownDoor(id: string | null | undefined): boolean {
  return typeof id === "string" && WALKABLE.has(id);
}
