import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// THE OFFLINE PROBE, made deterministic (plan 05, task 5). The live "network
// killed mid-beat" run against a real browser is verified by hand in the browser
// pane and deferred to the founder's land window; this test guarantees the thing
// that run depends on — that the fire page carries, baked in, every honest
// fallback it needs at 0 bars, and reaches ONLY our own API. It reads the shipped
// source, so it can never drift from what actually deploys.

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../..");
const PAGE = readFileSync(join(ROOT, "site/encounter.html"), "utf8");
const SPEC = JSON.parse(readFileSync(join(ROOT, "platform/journeys/encounter-night.json"), "utf8"));
const RUNBOOK = readFileSync(join(ROOT, "encounter/FIRST_NIGHT_RUNBOOK.md"), "utf8");

const HONEST = "This is the intelligence that keeps this land. It is not a person, and it will not pretend to be one.";

test("fire page: reaches ONLY our own API — zero external resources", () => {
  // No third-party scripts, styles, fonts, analytics, or protocol-relative URLs.
  assert.ok(!/googletagmanager|gtag\(/.test(PAGE), "no analytics on the fire page");
  assert.ok(!/<script[^>]+src=/.test(PAGE), "no external script tags");
  assert.ok(!/<link[^>]+href=/.test(PAGE), "no external stylesheets/fonts");
  assert.ok(!/https?:\/\//.test(PAGE), "no absolute http(s) URLs anywhere");
  // Every fetch target is a same-origin /api path.
  const fetches = [...PAGE.matchAll(/fetch\(([^,]+)/g)].map((m) => m[1]);
  assert.ok(fetches.length >= 2, "the page makes API calls");
  for (const f of fetches) {
    assert.ok(/API_CONV|API_KEEP/.test(f), `every fetch goes through an /api constant: ${f}`);
  }
  assert.ok(/API_CONV\s*=\s*"\/api\/journey\/encounter-night\/advance"/.test(PAGE));
  assert.ok(/API_KEEP\s*=\s*"\/api\/keep\/encounter-night"/.test(PAGE));
});

test("fire page: noindex + unlinked posture", () => {
  assert.ok(/name="robots"\s+content="noindex"/.test(PAGE), "noindex present");
});

test("fire page: every offline beat carries baked-in fallback text", () => {
  // The honest signal-loss line, the three runbook questions, the walk text —
  // all present in the file, so a 0-bars night renders every beat without a fetch.
  assert.ok(/signal_lost:\s*"[^"]{40,}"/.test(PAGE), "the honest signal-loss line is baked in");
  const qs = PAGE.match(/fallback_questions:\s*\[([\s\S]*?)\]/);
  assert.ok(qs, "fallback questions are baked in");
  const count = (qs[1].match(/"/g) || []).length / 2;
  assert.equal(count, 3, "the three calibration questions the host asks by voice");
  assert.ok(/walk:\s*"[^"]{30,}"/.test(PAGE), "the walk beat's text is baked in (no model call)");
});

test("fire page: the honest sentence is present verbatim (canon, exact)", () => {
  assert.ok(PAGE.includes(HONEST), "the fire page speaks the honest sentence exactly");
});

test("fire page: guest turns are anonymous threads; keeps carry a nonce + consent", () => {
  // The SEAM RULING at the wire: a guest conversation posts thread.anonymous.
  assert.ok(/thread:\s*\{\s*anonymous:\s*true/.test(PAGE), "guest turns post an anonymous thread");
  // A keep queues with a client nonce and explicit consent; a decline queues nothing.
  assert.ok(/nonce:\s*uid\(\)/.test(PAGE), "a queued keep carries a fresh client nonce");
  assert.ok(/consent:\s*true/.test(PAGE), "a queued keep carries explicit consent");
  assert.ok(/a NO is queued nowhere/.test(PAGE), "a decline is documented and coded to queue nothing");
  // The queue drains idempotently to the keep endpoint on reconnect.
  assert.ok(/addEventListener\("online",\s*drainQueue\)/.test(PAGE), "the queue drains when signal returns");
});

test("spec + runbook: the honest sentence and the offline line agree", () => {
  assert.ok(RUNBOOK.includes(HONEST), "the runbook holds the honest sentence verbatim");
  assert.ok(JSON.stringify(SPEC).includes(HONEST), "the spec holds the honest sentence verbatim");
  assert.equal(typeof SPEC.fallback_lines.signal_lost, "string", "the spec declares the offline line the page mirrors");
});
