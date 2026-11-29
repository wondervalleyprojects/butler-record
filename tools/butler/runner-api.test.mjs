// THE KEYED RUNNER, tested — plan 08's keyed rung (October 2, 2026). The API is
// a stand-in that speaks the Messages API's shapes (tool_use / tool_result,
// stop_reason, usage with cache fields); the loop is proven to: route every
// tool call through the executors it was handed, send all results back in one
// turn, append whole assistant turns, price every turn from usage, stop BEFORE
// a call that could cross the cap, survive a fence refusal, retry only what is
// retryable — and never put the key anywhere but its one header.

import { test } from "node:test";
import assert from "node:assert/strict";
import { apiRunner, turnCost } from "./runner-api.mjs";

const KEY = "sk-ant-test-0000000000000000000000000000";
const PRICE = { input: 2, output: 10, cache_write_5m: 2.5, cache_read: 0.2 };
const LIMITS = { max_turns: 10, wall_clock_ms: 60000, max_tokens_per_turn: 4000 };
const TOOL_DEFS = [{ name: "read_page", description: "x", input_schema: { type: "object", properties: { url: { type: "string" } } } }];

// A scripted API: each call returns the next response in `script`.
function fakeApi(script) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    const next = script[Math.min(calls.length - 1, script.length - 1)];
    if (next.httpStatus && next.httpStatus !== 200) {
      return { ok: false, status: next.httpStatus, headers: { get: () => null }, text: async () => JSON.stringify({ error: { type: "x" } }) };
    }
    return { ok: true, status: 200, json: async () => next };
  };
  return { fetchImpl, calls };
}

const toolUseTurn = (id = "toolu_1") => ({
  content: [
    { type: "text", text: "Walking the front door." },
    { type: "tool_use", id, name: "read_page", input: { url: "https://wondervalleyusa.com/" } },
  ],
  stop_reason: "tool_use",
  usage: { input_tokens: 500, output_tokens: 100, cache_creation_input_tokens: 30000, cache_read_input_tokens: 0 },
});
const endTurn = {
  content: [{ type: "text", text: "Wrote the walk." }],
  stop_reason: "end_turn",
  usage: { input_tokens: 800, output_tokens: 400, cache_creation_input_tokens: 0, cache_read_input_tokens: 30000 },
};

const base = (over = {}) => ({
  systemPrompt: "SYSTEM", userGoal: "GOAL", model: "claude-sonnet-5-5",
  toolDefs: TOOL_DEFS, limits: LIMITS, apiKey: KEY, price: PRICE, budgetUsd: 0.5,
  sleep: async () => {}, ...over,
});

test("a two-turn cycle: the tool runs through its executor, results go back in one turn, cost is priced from usage", async () => {
  const { fetchImpl, calls } = fakeApi([toolUseTurn(), endTurn]);
  const seen = [];
  const tools = { read_page: async ({ url }) => { seen.push(url); return { status: 200, title: "Wonder Valley, USA" }; } };
  const r = await apiRunner(base({ tools, fetchImpl }));

  assert.equal(r.ok, true);
  assert.equal(r.stopReason, "end_turn");
  assert.equal(r.turns, 2);
  assert.deepEqual(seen, ["https://wondervalleyusa.com/"], "the executor ran the call");
  // The second request carries: the WHOLE first assistant turn, then ONE user turn of results.
  const msgs = calls[1].body.messages;
  assert.equal(msgs.length, 3);
  assert.deepEqual(msgs[1], { role: "assistant", content: toolUseTurn().content }, "assistant turn appended whole");
  assert.equal(msgs[2].role, "user");
  assert.equal(msgs[2].content.length, 1);
  assert.equal(msgs[2].content[0].type, "tool_result");
  assert.equal(msgs[2].content[0].tool_use_id, "toolu_1", "result matches its call");
  // Money: priced from the API's own numbers, cache split included.
  const expected = turnCost({ input: 500, output: 100, cacheWrite: 30000, cacheRead: 0 }, PRICE)
    + turnCost({ input: 800, output: 400, cacheWrite: 0, cacheRead: 30000 }, PRICE);
  assert.equal(r.cost, Math.round(expected * 1e6) / 1e6);
  assert.equal(r.usage.cacheReadTokens, 30000);
  assert.equal(r.usage.inputTokens, 500 + 30000 + 800 + 30000);
});

test("the request is shaped for caching: system block marked, tools first, top-level marker, model options merged", async () => {
  const { fetchImpl, calls } = fakeApi([endTurn]);
  await apiRunner(base({ tools: {}, fetchImpl, modelOptions: { output_config: { effort: "medium" } } }));
  const b = calls[0].body;
  assert.equal(b.model, "claude-sonnet-5-5");
  assert.deepEqual(b.system, [{ type: "text", text: "SYSTEM", cache_control: { type: "ephemeral" } }]);
  assert.deepEqual(b.tools, TOOL_DEFS);
  assert.deepEqual(b.cache_control, { type: "ephemeral" });
  assert.deepEqual(b.output_config, { effort: "medium" });
  assert.equal(b.max_tokens, 4000);
  assert.equal(calls[0].init.headers["anthropic-version"], "2023-06-01");
});

test("THE KEY lives in one header and nowhere else — not in any body, ever", async () => {
  const { fetchImpl, calls } = fakeApi([toolUseTurn(), endTurn]);
  const r = await apiRunner(base({ tools: { read_page: async () => "ok" }, fetchImpl }));
  for (const c of calls) {
    assert.equal(c.init.headers["x-api-key"], KEY);
    assert.ok(!c.init.body.includes(KEY), "the key never appears in a request body");
  }
  assert.ok(!JSON.stringify(r).includes(KEY), "the key never appears in what the runner returns");
});

test("the breaker inside the loop: it stops BEFORE a turn that could cross the per-run cap", async () => {
  // Each tool turn costs ~$0.076 at these prices; a $0.10 cap allows one, refuses a second.
  const { fetchImpl, calls } = fakeApi([toolUseTurn("a"), toolUseTurn("b"), endTurn]);
  const r = await apiRunner(base({ tools: { read_page: async () => "ok" }, fetchImpl, budgetUsd: 0.1 }));
  assert.equal(r.stopReason, "budget");
  assert.equal(calls.length, 1, "the second call was never made");
  assert.ok(r.cost <= 0.1, `spent ${r.cost}, under the cap`);
  assert.equal(r.ok, false, "a budget stop is not a completed chore");
});

test("bounded: the turn limit stops a loop that never ends", async () => {
  const { fetchImpl, calls } = fakeApi([toolUseTurn()]);
  const r = await apiRunner(base({ tools: { read_page: async () => "ok" }, fetchImpl, limits: { ...LIMITS, max_turns: 3 } }));
  assert.equal(r.stopReason, "turn-limit");
  assert.equal(calls.length, 3);
});

test("a fence refusal comes back to the model as an error result, and the loop goes on", async () => {
  const { fetchImpl, calls } = fakeApi([toolUseTurn(), endTurn]);
  const tools = { read_page: async () => { const e = new Error("FENCE: page host 'evil' is not one of the valley's own surfaces"); e.fence = true; throw e; } };
  const r = await apiRunner(base({ tools, fetchImpl }));
  const result = calls[1].body.messages[2].content[0];
  assert.equal(result.is_error, true);
  assert.match(result.content, /^FENCE:/);
  assert.deepEqual(r.toolCalls, [{ name: "read_page", ok: false, fence: true }]);
  assert.equal(r.ok, true, "the cycle still finished");
});

test("a tool the model invents does not exist — refused as a fence error, never executed", async () => {
  const invented = { ...toolUseTurn(), content: [{ type: "tool_use", id: "toolu_x", name: "deploy", input: {} }] };
  const { fetchImpl, calls } = fakeApi([invented, endTurn]);
  const r = await apiRunner(base({ tools: {}, fetchImpl }));
  assert.match(calls[1].body.messages[2].content[0].content, /FENCE: tool 'deploy' does not exist/);
  assert.equal(r.toolCalls[0].fence, true);
});

test("retries: an overloaded API (529) is retried; a bad request (400) is not", async () => {
  const flaky = fakeApi([{ httpStatus: 529 }, endTurn]);
  const r1 = await apiRunner(base({ tools: {}, fetchImpl: flaky.fetchImpl }));
  assert.equal(r1.ok, true);
  assert.equal(flaky.calls.length, 2);

  const bad = fakeApi([{ httpStatus: 400 }]);
  const r2 = await apiRunner(base({ tools: {}, fetchImpl: bad.fetchImpl }));
  assert.equal(r2.apiError, true);
  assert.equal(r2.status, 400);
  assert.equal(bad.calls.length, 1, "a 400 is not retried");
});

test("no key → no call at all; no price → no call at all", async () => {
  const { fetchImpl, calls } = fakeApi([endTurn]);
  const r = await apiRunner(base({ tools: {}, fetchImpl, apiKey: "" }));
  assert.equal(r.noKey, true);
  const r2 = await apiRunner(base({ tools: {}, fetchImpl, price: undefined }));
  assert.equal(r2.noPrice, true);
  assert.equal(calls.length, 0);
});

test("a refusal or a max_tokens stop ends the loop honestly — not reported as done", async () => {
  for (const stop of ["refusal", "max_tokens"]) {
    const { fetchImpl } = fakeApi([{ ...endTurn, stop_reason: stop }]);
    const r = await apiRunner(base({ tools: {}, fetchImpl }));
    assert.equal(r.stopReason, stop);
    assert.equal(r.ok, false);
  }
});
