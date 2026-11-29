import type { Store } from "@netlify/blobs";
import { keyFor } from "./identity.mts";
import { getSeasonState, saveSeasonState, registerParty } from "./seasons.mts";
import type { SeasonSpec } from "./seasons.mts";
import { matchEcosystem, ecosystemProfile, refusalKey } from "./ecosystems.mts";
import type { EcosystemTable } from "./ecosystems.mts";

// REGISTRATION — the decision logic behind /api/season/:id/party, lifted out of
// the endpoint so it unit-tests against mock stores (the endpoint is then a thin
// store-opener, exactly like space-feed.mts). All four consequential refusals —
// stranger, wrong beat, off-map, and the idempotent re-register — resolve HERE,
// where a test can drive them with fakes. Stores are injected; nothing in this
// file imports the blobs runtime.

export type RegInput = {
  name: string;
  word: string;
  location: string;
  ecosystem_id?: string;
  party_name?: string;
  show_city: boolean;
};

export type RegResult = { status: number; body: Record<string, unknown> };

export async function processRegistration(opts: {
  visitorStore: Store;
  statesStore: Store;
  spacesStore: Store;
  countersStore: Store;
  spec: SeasonSpec;
  ecoTable: EcosystemTable;
  input: RegInput;
  now: string;
}): Promise<RegResult> {
  const { visitorStore, statesStore, spacesStore, countersStore, spec, ecoTable, input, now } = opts;
  const name = (input.name || "").toLowerCase().replace(/\s+/g, " ").trim();
  const word = (input.word || "").toLowerCase().replace(/\s+/g, " ").trim();
  const location = (input.location || "").trim();
  const today = now.slice(0, 10);

  // Lock: a real registry record. A stranger is not refused a party — they are
  // pointed at the interview, the front door to the whole valley.
  const key = keyFor(name, word);
  const record = name ? ((await visitorStore.get(key, { type: "json" })) as { name?: string } | null) : null;
  if (!record) return { status: 403, body: { status: "no-key", door: "resident.html" } };

  const state = await getSeasonState(statesStore, spec.id, spec, today);
  const alreadyHost = state.roster.some((r) => r.host_id === key);

  // The ENLIST window (an honest refusal, not a 500). Existing hosts pass so
  // re-registration is idempotent regardless of the current beat.
  if (state.beat !== "enlist" && !alreadyHost) {
    return {
      status: 409,
      body: {
        status: "not-enlisting",
        beat: state.beat,
        message:
          state.beat === "announce"
            ? "Registration opens soon. The season is only just announced."
            : "Registration for this season has closed. The next apocalypse comes around.",
      },
    };
  }

  // Ecosystem: tell the host their water, or apologize honestly and COUNT it —
  // and crucially, create NO party space on the graceful no.
  const eco = matchEcosystem(ecoTable, location, input.ecosystem_id);
  if (!eco && !alreadyHost) {
    try {
      const rk = `refusals/${spec.id}/${refusalKey(location)}`;
      const prev = ((await countersStore.get(rk, { type: "json" })) as number | null) ?? 0;
      await countersStore.setJSON(rk, prev + 1);
    } catch {
      /* a missed tally is not worth failing a person over */
    }
    return {
      status: 200,
      body: {
        status: "not-this-time",
        message:
          "Sorry — not this time. Your ecosystem isn't on this season's map yet. We counted your corner of the world; enough of you and it gets added next season.",
      },
    };
  }

  const profile = eco ? ecosystemProfile(eco, location) : null;
  const reg = registerParty(
    spec,
    state,
    { id: key, name: String(record?.name ?? name) },
    { show_city: input.show_city, city: location || undefined, party_name: input.party_name },
    eco ? { id: eco.id, macro: eco.macro, meso: eco.meso } : null,
    now
  );

  if (!reg.already && reg.space && reg.membership) {
    await spacesStore.setJSON(`space/${reg.spaceId}`, reg.space);
    await spacesStore.setJSON(`members/${reg.spaceId}`, reg.membership);
  }
  await saveSeasonState(statesStore, reg.state);

  return {
    status: 200,
    body: {
      status: reg.already ? "already-registered" : "registered",
      space_id: reg.spaceId,
      party_count: reg.state.roster.length,
      ecosystem: profile,
    },
  };
}
