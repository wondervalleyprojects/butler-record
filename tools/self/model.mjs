// THE ONE SEAM — plan 13, the fifth invariant made structural (response-039).
//
// The founder's ruling, verbatim: "the Ring Zero app should not be dependent on
// Claude or Cowork and could theoretically connect to any AI API long-term. In
// fact, if someone prefers a different engine or model, great."
//
// So: THIS IS THE ONLY FILE IN tools/self/ THAT NAMES A PROVIDER, HOLDS AN
// ENDPOINT, OR CALLS THE NETWORK. ritual.mjs and notice.mjs import from here and
// never learn whose model answered — they do not even read the key's environment
// variable name. Swapping engines is editing this one file. Deleting this one
// file leaves an estate that still works on paper.
//
// ─────────────────────────────────────────────────────────────────────────────
// BRING YOUR OWN ENGINE
//
// To point the estate at a different model, edit PROVIDER below and, if the new
// engine speaks a different wire format, the two marked lines in request().
// Three worked examples:
//
//   · A local model (ollama, llama.cpp, LM Studio) — no key, no bill, no cloud:
//       endpoint: "http://localhost:11434/v1/chat/completions"
//       key_env:  ""            (leave empty; local engines want no key)
//       wire:     "openai"
//   · Any OpenAI-compatible API (OpenAI, Groq, Together, OpenRouter, vLLM):
//       endpoint: "https://api.openai.com/v1/chat/completions"
//       key_env:  "OPENAI_API_KEY"
//       wire:     "openai"
//   · No engine at all: set key_env to a variable you never define. Every ritual
//     keeps running on its keyless path, forever. That is a supported case, not
//     a degraded one.
//
// Both wire formats are implemented below, because "swap one file" has to be
// true in practice and not just in a comment.
// ─────────────────────────────────────────────────────────────────────────────

export const PROVIDER = Object.freeze({
  name: "Anthropic",
  wire: "anthropic", // "anthropic" | "openai"
  endpoint: "https://api.anthropic.com/v1/messages",
  model: "claude-sonnet-5",
  key_env: "ANTHROPIC_API_KEY",
  api_version: "2023-06-01", // anthropic wire only
});

// Hard caps. A personal ritual is a small thing; it must never become a large
// bill. These bound EVERY call made from tools/self/ — plan 08's fence at
// personal scale, on the person's own dollars.
export const MAX_TOKENS = 700;
export const TIMEOUT_MS = 45000;

/** Is an engine configured? The answer decides which path a ritual takes, and
 *  the keyless path is the DEFAULT — not an error state. */
export function keyPresent() {
  return Boolean(key());
}

/** The person's own key, from their own environment. Never printed, never
 *  written to a file, never sent anywhere but the endpoint above. */
export function key() {
  if (!PROVIDER.key_env) return "local"; // a local engine needs no key
  const v = process.env[PROVIDER.key_env];
  return v && v.trim() ? v.trim() : "";
}

/** One plain sentence about the engine, for a ritual to print honestly. */
export function engineLine() {
  if (!PROVIDER.key_env) return `${PROVIDER.name} (${PROVIDER.model}), local — no key needed.`;
  return keyPresent()
    ? `${PROVIDER.name} (${PROVIDER.model}), your key, your dollars.`
    : `no engine configured (${PROVIDER.key_env} is not set) — running on paper.`;
}

/** Build a generate() with the SAME signature the Journey Engine expects:
 *      (apiKey, system, messages) -> {ok, status, reply}
 *  so it can be injected into the engine's `deps.generate` and the engine never
 *  learns whose model it is talking to. The token cap is baked in here, where
 *  the person can see it. */
export function makeGenerate({ maxTokens = MAX_TOKENS, timeoutMs = TIMEOUT_MS } = {}) {
  return async function generate(apiKey, system, messages) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const { url, init } = request(apiKey, system, messages, maxTokens);
      const res = await fetch(url, { ...init, signal: controller.signal });
      if (!res.ok) {
        return { ok: false, status: res.status, reply: "" };
      }
      const data = await res.json();
      return { ok: true, status: 200, reply: readReply(data) };
    } catch {
      // A dead network, a timeout, a wrong endpoint: all the same to the caller,
      // which has an honest fallback line for exactly this.
      return { ok: false, status: 0, reply: "" };
    } finally {
      clearTimeout(timer);
    }
  };
}

// ── the wire, in one place ───────────────────────────────────────────────────

function request(apiKey, system, messages, maxTokens) {
  const msgs = (messages ?? []).map((m) => ({ role: m.role, content: m.content }));

  if (PROVIDER.wire === "openai") {
    return {
      url: PROVIDER.endpoint,
      init: {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(apiKey && apiKey !== "local" ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: PROVIDER.model,
          max_tokens: maxTokens,
          messages: [{ role: "system", content: system }, ...msgs],
        }),
      },
    };
  }

  return {
    url: PROVIDER.endpoint,
    init: {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": PROVIDER.api_version,
      },
      body: JSON.stringify({
        model: PROVIDER.model,
        max_tokens: maxTokens,
        system,
        messages: msgs,
      }),
    },
  };
}

function readReply(data) {
  if (PROVIDER.wire === "openai") {
    return data?.choices?.[0]?.message?.content ?? "";
  }
  return data?.content?.find((b) => b?.type === "text")?.text ?? "";
}
