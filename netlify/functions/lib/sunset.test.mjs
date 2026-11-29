import { test } from "node:test";
import assert from "node:assert/strict";
import { sunsetUTC } from "./sunset.mts";

// Wonder Valley, USA — the anchor leg of the toast wave.
const WV_LAT = 34.1660162;
const WV_LON = -115.9035593;

function utcHour(d) {
  return d.getUTCHours() + d.getUTCMinutes() / 60;
}

test("Wonder Valley late-May sunset lands in the right evening bracket", () => {
  // Late May in the Mojave: sunset ≈ 19:45 PDT = 02:45 UTC (next day). PDT is
  // UTC−7, so the UTC clock reads early-morning hours. Bracket generously to
  // stay robust to the ~1 min approximation, tight enough to catch a real bug.
  const s = sunsetUTC(WV_LAT, WV_LON, "2027-05-29");
  assert.ok(s instanceof Date);
  const h = utcHour(s);
  assert.ok(h >= 2.25 && h <= 3.25, `expected ~02:45 UTC, got ${s.toISOString()}`);
});

test("Wonder Valley mid-January sunset is earlier in the UTC day than late May", () => {
  // Mid-Jan: sunset ≈ 16:55 PST = 00:55 UTC. PST is UTC−8.
  const w = sunsetUTC(WV_LAT, WV_LON, "2027-01-15");
  assert.ok(w instanceof Date);
  const h = utcHour(w);
  assert.ok(h >= 0.4 && h <= 1.5, `expected ~00:55 UTC, got ${w.toISOString()}`);
});

test("summer days are longer: May sunset (local) is later than January's", () => {
  // Convert both to local PDT/PST wall time to compare day length honestly.
  const may = sunsetUTC(WV_LAT, WV_LON, "2027-05-29"); // UTC−7 local
  const jan = sunsetUTC(WV_LAT, WV_LON, "2027-01-15"); // UTC−8 local
  const mayLocal = utcHour(may) - 7; // ≈ 19.7
  const janLocal = (utcHour(jan) + 24) % 24 - 8; // handle wrap; ≈ 16.9
  assert.ok(mayLocal > janLocal, `May local ${mayLocal} should be later than Jan local ${janLocal}`);
});

test("longitude shifts sunset: a point 15° west sets ~1 hour later (UTC)", () => {
  const here = sunsetUTC(34.166, -115.9036, "2027-03-20");
  const west = sunsetUTC(34.16, -130.9, "2027-03-20"); // 15° further west
  const diff = utcHour(west) - utcHour(here);
  assert.ok(diff > 0.75 && diff < 1.25, `~1h later, got ${diff.toFixed(2)}h`);
});

test("accepts a Date object identically to the string form", () => {
  const a = sunsetUTC(WV_LAT, WV_LON, "2027-05-29");
  const b = sunsetUTC(WV_LAT, WV_LON, new Date("2027-05-29T12:00:00Z"));
  assert.equal(a.toISOString(), b.toISOString());
});
