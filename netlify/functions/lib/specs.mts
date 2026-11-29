import type { Spec } from "./engine.mts";
import interview from "../../../platform/journeys/interview.json" with { type: "json" };
import echoLot from "../../../platform/journeys/echo-lot.json" with { type: "json" };
import kobowareNight from "../../../platform/journeys/koboware-night.json" with { type: "json" };
import popcourtSession from "../../../platform/journeys/popcourt-session.json" with { type: "json" };
import encounterNight from "../../../platform/journeys/encounter-night.json" with { type: "json" };
import twoBOrNot2B from "../../../platform/journeys/2bornot2b.json" with { type: "json" };
import commons from "../../../platform/journeys/commons.json" with { type: "json" };
import catalog002 from "../../../platform/journeys/catalog-002.json" with { type: "json" };

// THE SPEC REGISTRY — the only place that knows which journeys exist. A new
// world is one import line here plus its JSON + content; the engine never
// changes. JSON imports are bundled by esbuild; if the Netlify bundler rejects
// the out-of-directory import, the fallback is [functions] included_files in
// netlify.toml + a runtime read (note the choice in the deploy-window commit).

export const specs: Record<string, Spec> = {
  interview: interview as unknown as Spec,
  "echo-lot": echoLot as unknown as Spec,
  // DRAFT content, real machinery: registry-gated, not linked from any public
  // page until the founder's co-design pass (plan 02, task 3).
  "koboware-night": kobowareNight as unknown as Spec,
  // The family tribunal (plan 03): mode "group", registry-gated, DRAFT prose,
  // not linked from any public page. Runs on the generic group engine.
  "popcourt-session": popcourtSession as unknown as Spec,
  // The encounter night (plan 05): threaded, registry entry_rule (the host opens
  // the night), DRAFT night-prose, not linked from any public page. Guest threads
  // run ungated/anonymous on the generic engine; keeping is carried off-model by
  // the fire page + /api/keep. Runs with zero encounter-specific engine code.
  "encounter-night": encounterNight as unknown as Spec,
  // The proof doorway (plan 07): concept the founder's, machinery ours. Open
  // entry, registry-disabled, hard-capped (session + daily), DRAFT prose, not
  // linked from any public page. Runs on the generic engine with zero edits;
  // the finale passage into the interview (?door=2bornot2b) is the fire page's,
  // not the engine's.
  "2bornot2b": twoBOrNot2B as unknown as Spec,
  // The commons (plan 10): Ring 3, registry-gated, solo. A neighbor tells the
  // valley what they know; it lands as a consent-flagged, burnable chapter
  // (source "commons") the corpus can cite as a named neighbor's testimony.
  // DRAFT prose, not linked from any public page until the founder's voice pass.
  // Runs on the generic engine with zero commons-specific engine code; the
  // consent flags (cite_as / dawn / how_known) are generic Chapter fields.
  commons: commons as unknown as Spec,
  // The Catalog's Order Form (plan 23): Volume 002's questionnaire.
  // Registry-gated, solo, DRAFT prose, and the first spec with an availability
  // window — the engine refuses it outside Dec 21, 2026 – Jan 20, 2027 (Pacific)
  // with zero catalog-specific engine code. Never linked from a public page.
  "catalog-002": catalog002 as unknown as Spec,
};

export function getSpec(id: string): Spec | undefined {
  return specs[id];
}
