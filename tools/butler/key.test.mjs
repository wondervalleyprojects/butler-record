// THE KEY, tested — the keyed rung (October 2, 2026). Every source is faked:
// no real key is read, no real CLI runs. Proven: the order is the founder's,
// junk is never mistaken for a key, a failing source is skipped not fatal, and
// the key is returned in exactly one field — never inside what gets printed.

import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveKey, looksLikeKey, KEYCHAIN_SERVICE } from "./key.mjs";

const K1 = "sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAA";
const K2 = "sk-ant-api03-BBBBBBBBBBBBBBBBBBBBBBBB";
const noExec = () => { throw new Error("should not be called"); };

test("env first: a well-formed env key wins and nothing else is consulted", () => {
  const r = resolveKey({ env: { ANTHROPIC_API_KEY: K1 }, exec: noExec });
  assert.deepEqual([r.key, r.source], [K1, "env"]);
});

test("junk in the env is not a key — the chain moves on", () => {
  const exec = (cmd, args) => {
    assert.equal(cmd, "security");
    assert.ok(args.includes(KEYCHAIN_SERVICE));
    return `${K2}\n`;
  };
  const r = resolveKey({ env: { ANTHROPIC_API_KEY: "undefined" }, exec });
  assert.deepEqual([r.key, r.source], [K2, "keychain"]);
  assert.deepEqual(r.tried, ["env"]);
});

test("the Netlify vault: its JSON is parsed even with CLI chatter before it", () => {
  const exec = (cmd, args) => {
    if (cmd === "security") throw new Error("The specified item could not be found in the keychain.");
    assert.equal(cmd, "npx");
    assert.ok(args.includes("env:get") && args.includes("--context") && args.includes("production") && args.includes("--json"));
    return `› Warning: something about updates\n{"ANTHROPIC_API_KEY":"${K1}"}\n`;
  };
  const r = resolveKey({ env: {}, exec });
  assert.deepEqual([r.key, r.source], [K1, "netlify-vault"]);
});

test("every source failing is a clean 'no key', not a crash — and tried names only sources", () => {
  const exec = () => { throw new Error(`boom ${K1}`); };
  const r = resolveKey({ env: {}, exec });
  assert.equal(r.key, null);
  assert.deepEqual(r.tried, ["env", "keychain", "netlify-vault"]);
  assert.ok(!JSON.stringify(r.tried).includes("sk-ant"), "nothing key-shaped leaks into what may be printed");
});

test("the founder's order is the order: removing netlify-vault means it is never consulted", () => {
  let npxCalled = false;
  const exec = (cmd) => { if (cmd === "npx") npxCalled = true; throw new Error("absent"); };
  const r = resolveKey({ sources: ["env", "keychain"], env: {}, exec });
  assert.equal(r.key, null);
  assert.equal(npxCalled, false);
});

test("an empty or secret-masked vault value is not a key", () => {
  const exec = (cmd) => (cmd === "npx" ? '{"ANTHROPIC_API_KEY":""}' : (() => { throw new Error("x"); })());
  assert.equal(resolveKey({ env: {}, exec }).key, null);
  assert.equal(looksLikeKey("sk-ant-short"), false);
  assert.equal(looksLikeKey(K1), true);
});

test("an unknown source name is skipped and recorded, never executed", () => {
  const r = resolveKey({ sources: ["somewhere-else", "env"], env: { BUTLER_OPERATOR_KEY: K2 }, exec: noExec });
  assert.deepEqual([r.key, r.source], [K2, "env"]);
  assert.match(r.tried[0], /unknown source/);
});
