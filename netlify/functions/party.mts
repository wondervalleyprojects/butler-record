import type { Context, Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { processRegistration } from "./lib/registration.mts";
import type { SeasonSpec } from "./lib/seasons.mts";
import type { EcosystemTable } from "./lib/ecosystems.mts";
import dinosaurZombies from "../../platform/seasons/dinosaur-zombies.json" with { type: "json" };
import ecosystems from "../../platform/ecosystems.json" with { type: "json" };

// PARTY REGISTRATION — the ONE new self-serve aperture (plan 04, ruling c): a
// registry member, during the ENLIST beat only, may create a `kind:"party"`
// space bound to the active season (they become its keeper). Everything else
// stays gated — a stranger is sent to the Resident's interview, the consent
// ritual that is the front door to everything. All the decision logic lives in
// lib/registration.mts (unit-tested against mocks); this adapter opens stores.
const seasons: Record<string, SeasonSpec> = {
  "dinosaur-zombies": dinosaurZombies as unknown as SeasonSpec,
};
const ecoTable = ecosystems as unknown as EcosystemTable;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export default async (req: Request, context: Context) => {
  const id = context.params?.id ?? "";
  const spec = seasons[id];
  if (!spec) return json(404, { error: `unknown season: ${id}` });
  if (req.method !== "POST") return json(405, { error: "POST a registration" });

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json(400, { error: "expected JSON" });
  }

  const result = await processRegistration({
    visitorStore: getStore({ name: "visitor-memory", consistency: "strong" }),
    statesStore: getStore({ name: "journey-states", consistency: "strong" }),
    spacesStore: getStore({ name: "spaces", consistency: "strong" }),
    countersStore: getStore("counters"),
    spec,
    ecoTable,
    input: {
      name: String(body.name ?? ""),
      word: String(body.word ?? ""),
      location: String(body.location ?? ""),
      ecosystem_id: body.ecosystem_id ? String(body.ecosystem_id) : undefined,
      party_name: body.party_name ? String(body.party_name).slice(0, 80) : undefined,
      show_city: Boolean(body.show_city),
    },
    now: new Date().toISOString(),
  });
  return json(result.status, result.body);
};

export const config: Config = { path: "/api/season/:id/party" };
