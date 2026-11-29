import { getStore } from "@netlify/blobs";
import { selectDawnTestimony, setFlag } from "./commons-bridge.mts";

// TRANSMISSIONS FROM WONDER VALLEY — the core. Each day the land composes one
// transmission from VERIFIABLY REAL inputs (NWS, USGS, the registry's daily
// interview count). Fiction wrapped around checkable fact; the lobby card
// never lies. Idempotent per day. ~1 cent per transmission.

// The readings are taken at the Wonder Valley Community Center, the valley's public
// landmark — NOT at the parcels. His ruling, November 25, 2026: the land's own
// location is never published (response-071).
const LAT = 34.1660162, LON = -115.9035593;
const UA = { "User-Agent": "wondervalleyusa.com transmissions (butler@wondervalleyprojects.com)" };

const VOICE = `You are the transmission composer for Wonder Valley, USA — five acres of the Mojave in Wonder Valley, California. Your readings are taken at the Wonder Valley Community Center (34.1660,-115.9036); never state or guess the land's own coordinates. Each day the land broadcasts ONE transmission: 90–140 words, field-report register (dry, patient, occasionally funny the way a coroner is funny, no exclamation points, no emoji, no hashtags). You will be given TODAY'S REAL DATA (weather, alerts, earthquakes, interviews started yesterday). The transmission must weave the real numbers in VERBATIM where natural — they are the proof of life. Within the fiction: the parties who prefer not to be described monitor this channel; the Resident conducts interviews; the registry remembers by consent; Never invent data. Never name neighbors. End with a single-line sign-off chosen from: "The watch continues." / "The file stays open." / "Conditions permitting." / "The registry is open." Output ONLY the transmission text.`;

export async function composeAndStore(): Promise<{ status: string; date: string; body?: string; testimony?: string }> {
  const date = new Date().toISOString().slice(0, 10);
  const store = getStore("transmissions");
  const existing = await store.get(date, { type: "json" });
  if (existing) return { status: "already-transmitted", date };

  // real inputs
  let weather = "unavailable", alerts = "none reported", quakes = "quiet ground";
  try {
    const pt = await (await fetch(`https://api.weather.gov/points/${LAT},${LON}`, { headers: UA })).json();
    const fc = await (await fetch(pt.properties.forecast, { headers: UA })).json();
    const p = fc.properties.periods[0];
    weather = `${p.name}: ${p.detailedForecast}`;
  } catch { /* the desert forgives a dropped feed */ }
  try {
    const al = await (await fetch(`https://api.weather.gov/alerts/active?point=${LAT},${LON}`, { headers: UA })).json();
    if (al.features?.length) alerts = al.features.map((a: any) => a.properties.event).slice(0, 3).join(", ");
  } catch { /* ditto */ }
  try {
    const eq = await (await fetch(`https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&latitude=${LAT}&longitude=${LON}&maxradiuskm=50&minmagnitude=1.5&orderby=time&limit=3`)).json();
    if (eq.features?.length) quakes = eq.features.map((f: any) => `M${f.properties.mag} ${f.properties.place}`).join("; ");
  } catch { /* ditto */ }

  let interviews = 0;
  try {
    const counters = getStore("counters");
    const yday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    interviews = ((await counters.get(`interviews/${yday}`, { type: "json" })) as number | null) ?? 0;
  } catch { /* zero is honest */ }

  const data = { weather, alerts, quakes, interviews };
  const apiKey = Netlify.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) return { status: "no-key", date };

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model: "claude-sonnet-5",
      max_tokens: 400,
      system: VOICE,
      messages: [{ role: "user", content: `TODAY: ${date}\nWEATHER (NWS, real): ${weather}\nALERTS (real): ${alerts}\nSEISMIC 50km (USGS, real): ${quakes}\nINTERVIEWS STARTED YESTERDAY (real): ${interviews}\n\nCompose today's transmission.` }],
    }),
  });
  if (!res.ok) return { status: `api-${res.status}`, date };
  const out = await res.json();
  const body = out?.content?.find((b: { type: string }) => b.type === "text")?.text?.trim() ?? "";
  if (!body) return { status: "empty", date };

  // ONE NEIGHBOR'S VOICE, AT MOST, AND ONLY IF NEW (plan 10, ruling b). The
  // factual `body` above is now FINAL — the model has spoken and nothing below
  // touches it, so the weather stays checkably real and the quakes stay
  // checkably real. A consented, cleared testimony rides in its OWN field,
  // framed as testimony, composed without the model. No new testimony → no
  // field → the record is byte-identical to a pre-commons transmission. This is
  // also the drip-pace doctrine (THE_ORDINARY_DAYS §3): local memory arrives at
  // the land's cadence, at most one a day, never a feed.
  let testimony: string | undefined;
  try {
    const members = getStore({ name: "visitor-memory", consistency: "strong" });
    const commons = getStore({ name: "commons", consistency: "strong" });
    const picked = await selectDawnTestimony(members, commons);
    if (picked) {
      testimony = picked.line;
      await setFlag(commons, "spoken", picked.id); // never spoken twice
    }
  } catch (e) {
    // The land's report never fails for want of a neighbor's line.
    console.error("dawn testimony skipped (non-fatal)", e);
  }

  await store.setJSON(date, { date, body, data, ...(testimony ? { testimony } : {}), at: new Date().toISOString() });
  return { status: "transmitted", date, body, ...(testimony ? { testimony } : {}) };
}
