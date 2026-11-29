import type { Config } from "@netlify/functions";
import { composeAndStore } from "./lib/transmit.mjs";

// The dawn broadcast: 13:10 UTC ≈ 6:10am PDT, daily. Scheduled functions run
// only on published deploys; /api/transmit exists for manual seeding.
export default async (req: Request) => {
  const r = await composeAndStore();
  console.log("transmission-daily:", r.status, r.date);
};

export const config: Config = { schedule: "10 13 * * *" };
