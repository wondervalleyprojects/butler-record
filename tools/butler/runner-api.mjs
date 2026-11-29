// THE REAL RUNNER — plan 08, the keyed rung (October 2, 2026).
//
// The July runner (runner-sdk.mjs) was written against an imagined Agent SDK
// interface and never once ran — the acceptance cycle stopped at "no key", so
// the model-in-the-loop half was a claim, not a fact. This is its replacement:
// a plain tool-use loop over POST /v1/messages, with no dependencies — the same
// way the Resident has talked to the model since June (netlify/functions/lib/
// generate.mts), so the estate still has exactly one way of calling Claude.
//
// Why a hand-written loop rather than a harness: the fence is the point. A
// harness arrives with its own tools (a shell among them); this loop has only
// the guarded executors it is handed, and every call goes through them. It also
// owns the money: the cost of every turn is computed from the API's own usage
// numbers, and the loop stops BEFORE a call that could carry it past the cap.
//
// The key is an argument. It is put in one header and nowhere else — never in
// a message, a log line, or the environment of anything this loop runs.

const API_URL = "https://api.anthropic.com/v1/messages";
const RETRYABLE = new Set([408, 429, 500, 502, 503, 504, 529]);

// Dollars for one turn's usage at the config's per-million prices. Cache writes
// and reads are priced explicitly; where config omits them, the published
// multipliers apply (writes 1.25x input, reads 0.1x input).
export function turnCost(u, price) {
  const writeP = price.cache_write_5m ?? price.input * 1.25;
  const readP = price.cache_read ?? price.input * 0.1;
  return (u.input * price.input + u.cacheWrite * writeP + u.cacheRead * readP + u.output * price.output) / 1e6;
}

const empty = (extra = {}) => ({
  ok: false, text: "", usage: { inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0 },
  cost: 0, turns: 0, toolCalls: [], milestones: [], ...extra,
});

export async function apiRunner({
  systemPrompt, userGoal, model, tools, toolDefs, limits, apiKey,
  price, budgetUsd, modelOptions = {},
  fetchImpl = fetch, clock = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
}) {
  if (!apiKey) return empty({ noKey: true });
  if (!model) return empty({ noModel: true });
  if (!price) return empty({ noPrice: true, error: `no price for ${model} in config` });

  // Stable prefix first (tools → system), so every turn after the first reads
  // the wake prompt from cache at a tenth of the price. The top-level marker
  // caches the growing conversation as well.
  const system = [{ type: "text", text: systemPrompt, cache_control: { type: "ephemeral" } }];
  const messages = [{ role: "user", content: userGoal }];
  const usage = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 };
  const toolCalls = [];
  let cost = 0;
  let lastTurnCost = 0;
  let turns = 0;
  let text = "";
  let stopReason = null;
  const started = clock();

  const post = async (body) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      let res;
      try {
        res = await fetchImpl(API_URL, {
          method: "POST",
          headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
          body: JSON.stringify(body),
        });
      } catch (e) {
        if (attempt === 2) return { ok: false, status: 0, error: `network: ${String(e.message).slice(0, 120)}` };
        await sleep(2000 * (attempt + 1));
        continue;
      }
      if (res.ok) return { ok: true, data: await res.json() };
      const detail = (await res.text().catch(() => "")).slice(0, 300);
      if (!RETRYABLE.has(res.status) || attempt === 2) return { ok: false, status: res.status, error: detail };
      const wait = Number(res.headers?.get?.("retry-after")) * 1000 || 3000 * (attempt + 1);
      await sleep(Math.min(wait, 30000));
    }
    return { ok: false, status: 0, error: "retries exhausted" };
  };

  while (true) {
    if (turns >= limits.max_turns) { stopReason = "turn-limit"; break; }
    if (clock() - started > limits.wall_clock_ms) { stopReason = "wall-clock"; break; }
    // The breaker, inside the loop: never START a turn that could cross the cap.
    if (cost + lastTurnCost > budgetUsd) { stopReason = "budget"; break; }

    const res = await post({
      model,
      max_tokens: limits.max_tokens_per_turn ?? 8000,
      system,
      tools: toolDefs,
      messages,
      cache_control: { type: "ephemeral" },
      ...modelOptions,
    });
    if (!res.ok) {
      return {
        ...empty(), apiError: true, status: res.status, error: res.error,
        text, cost: round(cost), turns, toolCalls, stopReason: "api-error",
        usage: shape(usage),
      };
    }

    const data = res.data;
    turns += 1;
    const u = data.usage ?? {};
    const t = {
      input: u.input_tokens ?? 0,
      output: u.output_tokens ?? 0,
      cacheWrite: u.cache_creation_input_tokens ?? 0,
      cacheRead: u.cache_read_input_tokens ?? 0,
    };
    for (const k of Object.keys(usage)) usage[k] += t[k];
    lastTurnCost = turnCost(t, price);
    cost += lastTurnCost;

    // Append the WHOLE assistant turn — tool calls and any thinking blocks
    // exactly as returned. History is append-only; nothing is ever edited.
    const content = Array.isArray(data.content) ? data.content : [];
    messages.push({ role: "assistant", content });
    for (const b of content) if (b.type === "text" && b.text) text += `${b.text}\n`;
    stopReason = data.stop_reason ?? "unknown";

    if (stopReason === "tool_use") {
      const results = [];
      for (const b of content.filter((x) => x.type === "tool_use")) {
        let out;
        let isError = false;
        try {
          const fn = tools[b.name];
          if (!fn) throw Object.assign(new Error(`FENCE: tool '${b.name}' does not exist`), { fence: true });
          const r = await fn(b.input ?? {});
          out = typeof r === "string" ? r : JSON.stringify(r);
        } catch (e) {
          isError = true;
          out = String(e.message);
        }
        toolCalls.push({ name: b.name, ok: !isError, fence: isError && out.startsWith("FENCE") });
        results.push({ type: "tool_result", tool_use_id: b.id, content: out.slice(0, 20000), ...(isError ? { is_error: true } : {}) });
      }
      // Every result for this turn goes back in ONE user message.
      messages.push({ role: "user", content: results });
      continue;
    }
    if (stopReason === "pause_turn") continue; // resume the same turn
    break; // end_turn · stop_sequence · max_tokens · refusal
  }

  return {
    ok: stopReason === "end_turn" || stopReason === "stop_sequence",
    text: text.trim(),
    usage: shape(usage),
    cost: round(cost),
    turns,
    toolCalls,
    stopReason,
    milestones: [],
  };
}

const round = (x) => Math.round(x * 1e6) / 1e6;
const shape = (u) => ({
  inputTokens: u.input + u.cacheWrite + u.cacheRead,
  outputTokens: u.output,
  cacheWriteTokens: u.cacheWrite,
  cacheReadTokens: u.cacheRead,
  uncachedInputTokens: u.input,
});
