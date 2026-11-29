import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { advance } from "./engine.mts";
import { getSpec } from "./specs.mts";
import { keyFor } from "./identity.mts";

// TASK 5 (plan 07): the full doorway walk, made deterministic. The live browser
// walk (play 2BorNot2B → follow the passage → the interview greets the door →
// keep → the chapter shows it → burn) needs the model + Netlify runtime and the
// founder's key, so it's verified by hand in the browser and by these mocks here:
// they prove the WIRING end to end, so the live run can never depend on anything
// this test doesn't already guarantee. It reads the shipped specs.

const HERE = dirname(fileURLToPath(import.meta.url));
const GOLDEN = readFileSync(join(HERE, "../../../tools/probe/golden/interview-prompt.txt"), "utf8");

function mkStore() {
  const data = new Map();
  return {
    async get(k) { return data.has(k) ? data.get(k) : null; },
    async setJSON(k, v) { data.set(k, v); },
    async delete(k) { data.delete(k); },
    _data: data,
  };
}
function mkStores() {
  const stores = {};
  return { getStore: ({ name }) => (stores[name] ??= mkStore()), stores };
}

test("the full walk: 2BorNot2B → passage → the interview greets the door → keep carries it → burn", async () => {
  // ---- 1. Play 2BorNot2B to the soliloquy. The final reply ends with [[FIN]];
  // the engine passes it through untouched (only the page strips it).
  const play = getSpec("2bornot2b");
  const { getStore: getPlayStore } = mkStores();
  const soliloquy = "To stay is safe, to leave is to become—\n...\nI do not know, and asking is the whole of it. [[FIN]]";
  const playGen = async () => ({ ok: true, status: 200, reply: soliloquy });
  const played = await advance(
    play,
    [
      { role: "assistant", content: "What are the two doors?" },
      { role: "user", content: "take the offer abroad, or stay and keep the bakery" },
      { role: "assistant", content: "And what are you afraid of being if you choose wrong?" },
      { role: "user", content: "someone who never found out" },
    ],
    { apiKey: "k" },
    { generate: playGen, getStore: getPlayStore }
  );
  assert.ok(played.reply.includes("[[FIN]]"), "the finale signal survives the engine (the page strips it)");
  assert.ok(played.reply.includes("asking is the whole of it"), "the soliloquy is delivered");

  // ---- 2 & 3. Follow the passage: /resident.html?door=2bornot2b. The interview
  // is TOLD to greet them through the door (its DRAFT ack in the composed prompt),
  // and on a keep the chapter records the door on its own field.
  const interview = getSpec("interview");
  const { getStore, stores } = mkStores();
  const ack = interview.door_acknowledgments["2bornot2b"];

  let firstSystem = null;
  const keepGen = async (_key, system) => {
    firstSystem ??= system;
    // The Resident greets them, composes an entry, and keeps it (consent given).
    return {
      ok: true, status: 200,
      reply: 'You came in from the machine that wrote you a soliloquy — a good door. It is kept. '
        + '<remember name="Ada" word="">arrived from 2BorNot2B carrying a real fork: a bakery against an offer abroad</remember>',
    };
  };
  const kept = await advance(
    interview,
    [
      { role: "assistant", content: "Shall I keep this, exactly as read?" },
      { role: "user", content: "yes, keep it" },
    ],
    { apiKey: "k", door: "2bornot2b" },
    { generate: keepGen, getStore }
  );

  // The interview acknowledges the door: the DRAFT ack rode the system prompt.
  assert.equal(firstSystem, GOLDEN + "\n\n" + ack, "the composed prompt is the golden plus ONLY the door ack");
  assert.ok(!/<remember/.test(kept.reply), "no marker leaks to the visitor");

  // The chapter shows the door — and `source` is still the journey id.
  const registry = stores["visitor-memory"];
  const key = keyFor("Ada", "");
  const record = registry._data.get(key);
  assert.ok(record, "a record was kept under name+word");
  assert.equal(record.entries.length, 1);
  assert.equal(record.entries[0].source, "interview", "source stays the journey id");
  assert.equal(record.entries[0].door, "2bornot2b", "the door is recorded on its own field");

  // ---- 4. Burn: the record is gone, as easily as it should be.
  const burnGen = async () => ({
    ok: true, status: 200,
    reply: 'The whole record, gone. The valley no longer holds you. <erase name="Ada" word=""/>',
  });
  const burned = await advance(
    interview,
    [
      { role: "assistant", content: "The whole record, gone — yes?" },
      { role: "user", content: "yes, forget me" },
    ],
    { apiKey: "k", door: "2bornot2b" },
    { generate: burnGen, getStore }
  );
  assert.ok(!/<erase/.test(burned.reply), "no marker leaks");
  assert.equal(registry._data.get(key), undefined, "the record is burned — nothing remains");
});
