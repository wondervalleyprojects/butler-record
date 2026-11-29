import { test } from "node:test";
import assert from "node:assert/strict";
import { pacificDay, windowState, daysLeft, availabilityProblems } from "./availability.mts";

const AV = { opens: "2026-12-21", closes: "2027-01-20" };

test("the valley's clock: Pacific calendar day, across both DST regimes", () => {
  // PST (UTC-8): 07:59Z on Dec 21 is still Dec 20 in the valley; 08:00Z is Dec 21.
  assert.equal(pacificDay(new Date("2026-12-21T07:59:59Z")), "2026-12-20");
  assert.equal(pacificDay(new Date("2026-12-21T08:00:00Z")), "2026-12-21");
  // PDT (UTC-7) in summer.
  assert.equal(pacificDay(new Date("2027-05-29T06:59:59Z")), "2027-05-28");
  assert.equal(pacificDay(new Date("2027-05-29T07:00:00Z")), "2027-05-29");
});

test("before the open → before; the first valley minute of `opens` → open", () => {
  assert.equal(windowState(AV, new Date("2026-12-21T07:59:59Z")), "before");
  assert.equal(windowState(AV, new Date("2026-12-21T08:00:00Z")), "open");
});

test("inside → open; the first valley minute of `closes` → closed (closes is exclusive)", () => {
  assert.equal(windowState(AV, new Date("2027-01-01T12:00:00Z")), "open");
  assert.equal(windowState(AV, new Date("2027-01-20T07:59:59Z")), "open");
  assert.equal(windowState(AV, new Date("2027-01-20T08:00:00Z")), "closed");
  assert.equal(windowState(AV, new Date("2027-06-01T00:00:00Z")), "closed");
});

test("absent availability is always open — every pre-existing spec is untouched", () => {
  assert.equal(windowState(undefined, new Date("1999-01-01T00:00:00Z")), "open");
  assert.equal(windowState(null, new Date("2099-01-01T00:00:00Z")), "open");
  assert.equal(windowState({}, new Date()), "open");
});

test("one-sided windows work", () => {
  assert.equal(windowState({ opens: "2026-12-21" }, new Date("2099-01-01T00:00:00Z")), "open");
  assert.equal(windowState({ closes: "2027-01-20" }, new Date("2000-01-01T00:00:00Z")), "open");
});

test("days left counts on the valley's clock and stops at the close", () => {
  assert.equal(daysLeft(AV, new Date("2026-12-21T20:00:00Z")), 30);
  assert.equal(daysLeft(AV, new Date("2027-01-19T20:00:00Z")), 1);
  assert.equal(daysLeft(AV, new Date("2027-01-25T20:00:00Z")), null);
  assert.equal(daysLeft({ opens: "2026-12-21" }, new Date()), null);
});

test("the validator's checks: shape, format, order", () => {
  assert.deepEqual(availabilityProblems(undefined), []);
  assert.deepEqual(availabilityProblems(AV), []);
  assert.equal(availabilityProblems("soon").length, 1);
  assert.equal(availabilityProblems({ opens: "12/21/2026" }).length, 1);
  assert.equal(availabilityProblems({ opens: "2027-01-20", closes: "2026-12-21" }).length, 1);
});
