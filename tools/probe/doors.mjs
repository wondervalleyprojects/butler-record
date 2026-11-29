#!/usr/bin/env node
// doors.mjs — DO THE DOMAIN DOORS ACTUALLY OPEN?
//
// Written 2026-09-25, after the founder looked at koboware.com, saw a blank
// page, and asked whether any of this was real. Two separate faults were behind
// it, and NEITHER was catchable by anything the project had:
//
//   1. the rules lacked `force = true`, so Netlify served index.html instead of
//      the land's page — the doors had never once worked in production;
//   2. the apex domains still point at the registrar's parking IPs, so they
//      never reach Netlify at all.
//
// The August rehearsal checked that the DOMAIN DOORS block was PRESENT in
// netlify.toml and reported it verified. Presence is not firing. This probe
// asks the only question that matters: send the real hostname to the real site
// and see whether the land comes back.
//
// USAGE:  node tools/probe/doors.mjs            # test against production
//         node tools/probe/doors.mjs 1.2.3.4    # force a specific site IP
//
// It resolves each hostname to the SITE's IP itself (--resolve style), so the
// door can be proven BEFORE the founder moves any DNS: a pass here means "the
// moment DNS points at Netlify, this name opens its land." DNS is reported
// separately, because whose job it is differs — the door is Butler's, the DNS
// is the founder's.

import { lookup } from "node:dns/promises";
import { execFileSync } from "node:child_process";

const SITE_HOST = "wondervalleyusa.com"; // the name already pointed at the site
const DOORS = [
  { host: "koboware.com", expect: /KOBOWARE/i, land: "KOBOWARE" },
  { host: "www.koboware.com", expect: /KOBOWARE/i, land: "KOBOWARE" },
  { host: "lastpoolparty.com", expect: /Last Pool Party/i, land: "The Last Pool Party" },
  { host: "www.lastpoolparty.com", expect: /Last Pool Party/i, land: "The Last Pool Party" },
];

const siteIp = process.argv[2] || (await lookup(SITE_HOST)).address;
console.log(`Doors → the site at ${siteIp} (${SITE_HOST})\n`);

let pass = 0;
const findings = [];

// curl, not fetch: only --resolve can pin a hostname to a chosen IP, which is
// what lets the door be tested BEFORE its DNS moves. Node's fetch resolves the
// name itself and lands on the registrar's parking page instead.
function askDoor(host, ip) {
  try {
    const body = execFileSync(
      "curl",
      ["-sk", "-m", "20", "--resolve", `${host}:443:${ip}`, `https://${host}/`],
      { encoding: "utf8", maxBuffer: 8 << 20 }
    );
    return { body, title: (body.match(/<title>([^<]*)<\/title>/i) ?? [, ""])[1] };
  } catch (e) {
    return { body: "", title: "", error: e.message.slice(0, 50) };
  }
}

for (const door of DOORS) {
  // 1. THE DOOR: does the site serve this name its land? (independent of DNS)
  const { body, title, error } = askDoor(door.host, siteIp);
  const doorState = error
    ? `unreachable (${error})`
    : door.expect.test(title) || door.expect.test(body.slice(0, 4000))
      ? "opens"
      : `serves "${title || "nothing"}"`;

  // 2. THE DNS: does this name reach the site at all? (the founder's half)
  // Comparing against ONE A record of the site was wrong — it called correct
  // Netlify addresses "NOT the site" on the day the founder's flip actually
  // worked (Sept 25). Netlify answers an apex from its load balancer
  // (75.2.60.5) and a www from a *.netlify.app CNAME with its own IPv6, none of
  // which equal wondervalleyusa.com's A record. So ask the honest question
  // instead: does this hostname, through REAL DNS, serve the land?
  let dns = "?";
  try {
    const real = execFileSync("curl", ["-s", "-m", "20", "-L", "-o", "/dev/null", "-w", "%{http_code}", `https://${door.host}/`], { encoding: "utf8" });
    if (real === "200") {
      const live = execFileSync("curl", ["-s", "-m", "20", "-L", `https://${door.host}/`], { encoding: "utf8", maxBuffer: 8 << 20 });
      dns = door.expect.test(live.slice(0, 4000)) ? "→ LIVE, serving its land" : `→ reachable, but serves something else`;
    } else {
      dns = `→ ${real} (not the site yet)`;
    }
  } catch {
    dns = "does not resolve";
  }

  const ok = doorState === "opens";
  if (ok) pass++;
  else findings.push(`${door.host}: ${doorState}`);
  console.log(`${ok ? "✔" : "✘"} ${door.host.padEnd(26)} door: ${doorState.padEnd(30)} dns: ${dns}`);
}

console.log(`\n${pass}/${DOORS.length} doors open.`);
if (findings.length) {
  console.log("\nFINDINGS (a door that does not open is Butler's bug; DNS pointing elsewhere is the founder's flip):");
  for (const f of findings) console.log("  ·", f);
}
process.exit(findings.length ? 1 : 0);
