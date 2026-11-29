// ⛔ SUPERSEDED October 2, 2026 — kept for the record, imported by nothing.
// This runner was written in July against an Agent SDK call shape that was a
// guess ("the exact SDK call shape depends on the installed SDK version; this
// is the integration point") and it never once executed: the acceptance cycle
// stopped at "no key", so nothing ever proved it. The keyed operator runs on
// runner-api.mjs — a plain tool-use loop over POST /v1/messages, the same way
// the Resident calls the model. A harness that brings its own shell would also
// have been the wrong body for a fence whose whole claim is "only these tools".
//
// THE REAL RUNNER — plan 08, task 1. The production path: a bounded model
// session on the Claude Agent SDK, constructed with the guarded toolset as its
// ONLY tools. Imported lazily so the estate's tests never need the SDK installed
// and the operator core stays hermetic (tests inject a mock runner instead).
//
// It runs a real cycle ONLY where the API key lives — the Netlify env vault
// ($25/mo cap), or wherever the founder chooses to schedule it (his call; see
// the schedule ask in the ritual doc). No key => it returns {noKey:true} and the
// operator records an honest deferral. The key is NEVER read from a file.

export async function sdkRunner({ systemPrompt, userGoal, model, tools, toolSchemas, limits, apiKey }) {
  if (!apiKey) {
    return { ok: false, noKey: true, text: "", usage: { inputTokens: 0, outputTokens: 0 }, turns: 0, milestones: [] };
  }
  if (!model) {
    return { ok: false, noModel: true, text: "", usage: { inputTokens: 0, outputTokens: 0 }, turns: 0, milestones: [] };
  }

  // Lazy import: only reached on a real keyed run. `npm install
  // @anthropic-ai/claude-agent-sdk` first (documented in README). Kept behind the
  // key check so a dry run on a laptop with no SDK and no key never touches it.
  let sdk;
  try {
    sdk = await import("@anthropic-ai/claude-agent-sdk");
  } catch (e) {
    return { ok: false, sdkMissing: true, error: String(e.message), text: "", usage: { inputTokens: 0, outputTokens: 0 }, turns: 0, milestones: [] };
  }

  // Build the SDK tool definitions from the guarded executors. The session
  // literally has no other tools — the fence is the allowlist, not a request.
  const toolDefs = Object.entries(tools).map(([name, fn]) => ({
    name,
    description: `Guarded ${name} — see tools/butler/policy.mjs; denied actions throw at execution.`,
    input_schema: { type: "object", properties: schemaToProps(toolSchemas[name]) },
    handler: fn,
  }));

  // The exact SDK call shape depends on the installed SDK version; this is the
  // integration point. Kept small and single-purpose: one bounded turn budget,
  // one model, the guarded tools, usage returned for the ledger.
  const session = sdk.query({
    model,
    system: systemPrompt,
    maxTurns: limits.max_turns,
    tools: toolDefs,
    apiKey,
  });

  const milestones = [];
  let text = "";
  let usage = { inputTokens: 0, outputTokens: 0 };
  const started = Date.now();

  for await (const event of session) {
    if (Date.now() - started > limits.wall_clock_ms) break; // wall-clock bound (ruling d)
    if (event.type === "text") text += event.text;
    if (event.type === "milestone") milestones.push({ message: event.message });
    if (event.usage) usage = { inputTokens: event.usage.input_tokens ?? 0, outputTokens: event.usage.output_tokens ?? 0 };
  }

  return { ok: true, text, usage, turns: milestones.length, milestones };
}

function schemaToProps(hint) {
  const props = {};
  for (const [k, v] of Object.entries(hint ?? {})) props[k] = { type: "string", description: String(v) };
  return props;
}
