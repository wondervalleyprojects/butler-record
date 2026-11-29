// GENERATION — the one place that talks to the model (plan 01, task 2, lifted
// verbatim from resident.mts). Sonnet, hard cap, plus the single continuation
// pass that finishes a reply the token ceiling cut off mid-sentence (the
// founder hit that live). Kept identical: model, max_tokens, the continuation
// prompt wording.

export type Msg = { role: string; content: string };

export async function callClaude(
  apiKey: string,
  system: string,
  messages: Msg[]
): Promise<{ ok: boolean; status: number; reply: string }> {
  const request = async (msgs: Msg[]) => {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-sonnet-5",
        max_tokens: 1000,
        system,
        messages: msgs,
      }),
    });
    if (!res.ok) {
      const detail = await res.text();
      console.error("anthropic error", res.status, detail.slice(0, 400));
      return { ok: false as const, status: res.status, text: "", stop: "" };
    }
    const data = await res.json();
    const text = data?.content?.find((b: { type: string }) => b.type === "text")?.text ?? "…";
    return { ok: true as const, status: 200, text, stop: data?.stop_reason ?? "" };
  };

  const first = await request(messages);
  if (!first.ok) return { ok: false, status: first.status, reply: "" };
  let reply = first.text;

  // A reply cut off by the token ceiling is a broken promise mid-sentence —
  // the founder hit this live. One continuation pass finishes the thought.
  if (first.stop === "max_tokens") {
    const cont = await request([
      ...messages,
      { role: "assistant", content: reply },
      { role: "user", content: "(Your reply was cut off mid-sentence. Continue exactly where it stopped and finish briefly — do not repeat what you already said.)" },
    ]);
    if (cont.ok) reply = reply + cont.text;
  }

  return { ok: true, status: 200, reply };
}
