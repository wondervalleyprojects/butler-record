import type { Context, Config } from "@netlify/functions";
import { composeAndStore } from "./lib/transmit.mjs";

// Manual seeding/repair. Idempotent per day (the core refuses duplicates
// before any model call), ~1 cent when it does compose.
//
// The word lives in the TRANSMIT_WORD env var, never in code. Until October 2,
// 2026 it was a string literal here, and this repo goes public with the
// December release (plan 12): a literal word is everyone's button, and a burst
// of parallel calls before the day's first transmission could each reach the
// model. Unset means the endpoint is off; the daily scheduled transmission
// (transmission-daily.mts) never needed it.
export default async (req: Request, context: Context) => {
  if (req.method !== "POST") return new Response("POST only", { status: 405 });
  const expected = Netlify.env.get("TRANSMIT_WORD") ?? "";
  let word = "";
  try { word = (await req.json()).word ?? ""; } catch { /* fallthrough */ }
  if (!expected || word !== expected) return new Response("{}", { status: 403 });
  const r = await composeAndStore();
  return new Response(JSON.stringify(r), { status: 200, headers: { "Content-Type": "application/json" } });
};

export const config: Config = { path: "/api/transmit" };
