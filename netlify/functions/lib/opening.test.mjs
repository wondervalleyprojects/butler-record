import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");

// THE OPENING LINE MUST NOT HAVE AN EXPIRY DATE.
// September 25, 2026: the founder took the interview and found the Resident
// still saying "we weren't expecting anyone until the fall" — in the fall. The
// first sentence every visitor reads had quietly become false with the turn of
// a season, and nothing in the project could notice. This is what notices.
test("the Resident's opening carries no season, month or year", () => {
  const page = readFileSync(join(ROOT, "site/resident.html"), "utf8");
  const m = page.match(/const opening = "([^"]+)"/);
  assert.ok(m, "the opening line must be findable");
  const opening = m[1].toLowerCase();
  const calendar = /\b(spring|summer|fall|autumn|winter|january|february|march|april|may|june|july|august|september|october|november|december|20\d\d)\b/;
  const hit = opening.match(calendar);
  assert.equal(
    hit,
    null,
    `the opening must not depend on the calendar (found "${hit?.[0]}") — it is read by every visitor forever and cannot be re-timed by hand`
  );
});
