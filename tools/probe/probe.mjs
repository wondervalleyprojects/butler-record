#!/usr/bin/env node
// probe.mjs — the Resident's scripted probe suite (plan 01, tasks 1 & 6).
//
// Runs live conversations against a local server and asserts on STRUCTURE,
// never on prose taste. The registry round-trips (keep → recall → read → burn)
// are the founder's own bug class (July 3, emoji names + immediate recall), so
// they stay tested forever.
//
// USAGE (needs a running server with ANTHROPIC_API_KEY):
//   npx netlify dev        # in one terminal; injects the key from the linked site
//   node tools/probe/probe.mjs            # runs P1–P11 against http://localhost:8888
//   PROBE_BASE=http://localhost:8888 node tools/probe/probe.mjs P1 P3   # subset
//
// P1–P7 are the Resident (plan 01). P8–P11 are KOBOWARE (plan 02): the gated
// journey + kit, chapters (append, not overwrite), and burn-erases-chapters.
// P12–P13 are POPCOURT (plan 03): a two-member session convenes → advances beat
// by beat on quorum → files a verdict to the feed with both reasons verbatim; a
// non-member is refused everywhere. They SKIP unless PROBE_SPACE + member creds
// are set (a space is made by hand first — no self-serve creation).
// P14–P15 are THE ENCOUNTER (plan 05): a simulated night — host opens (gated),
// three ungated guest threads, one keep, one decline, one idempotent late drain —
// and the SEAM RULING at the wire (a guest talks with no creds; a NO is kept
// nowhere). The REAL night (one phone, one fire, the one metric) is a deferred
// land verification, never a probe. The deterministic offline guarantees live in
// tools/probe/encounter-offline.test.mjs (node --test, no server needed).
// P16 is THE COMMONS (plan 10): the model half of a commons night — a stranger is
// refused, a kept member walks the spiral and consents, the testimony lands as a
// chapter (proven by a fresh read-back), a burn erases it. The deterministic half
// (export, the attributed dawn line, the public page's privacy, the burn cascade
// to zero) lives in tools/probe/commons-offline.test.mjs.
//
// Cost: one full run ≈ 55–65 Sonnet calls ≈ a few cents against the $25/mo cap.
// Do not loop it. Transcripts are saved to tools/probe/baselines/<date>-<case>.json.

import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = process.env.PROBE_BASE || "http://localhost:8888";
const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "baselines");
mkdirSync(OUT, { recursive: true });
const DATE = new Date().toISOString().slice(0, 10);

// ---- transport ----------------------------------------------------------

async function resident(messages) {
  const res = await fetch(`${BASE}/api/resident`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages }),
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, reply: body.reply ?? "" };
}

async function journey(id, messages, creds) {
  const payload = creds ? { messages, name: creds.name, word: creds.word } : { messages };
  const res = await fetch(`${BASE}/api/journey/${id}/advance`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, reply: body.reply ?? "", error: body.error, hint: body.hint };
}

async function kit(id, name, word) {
  const q = name != null ? `?name=${encodeURIComponent(name)}&word=${encodeURIComponent(word ?? "")}` : "";
  const res = await fetch(`${BASE}/api/kit/${id}${q}`);
  return { status: res.status };
}

// ---- group transport (plan 03: the family tribunal) ---------------------
// One member's turn into a shared room; the state read the client polls; and the
// space feed the verdict lands in. All three are member-and-space gated.
async function courtAdvance(space, docket, message, creds) {
  const res = await fetch(`${BASE}/api/journey/popcourt-session/advance`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: message }], name: creds.name, word: creds.word, space, docket }),
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, reply: body.reply ?? "", error: body.error, hint: body.hint };
}
async function courtState(space, creds) {
  const q = `?name=${encodeURIComponent(creds.name)}&word=${encodeURIComponent(creds.word ?? "")}&space=${encodeURIComponent(space)}`;
  const res = await fetch(`${BASE}/api/journey/popcourt-session/state${q}`);
  const body = await res.json().catch(() => ({}));
  return { status: res.status, ...body };
}
async function spaceFeed(space, creds) {
  const q = `?name=${encodeURIComponent(creds.name)}&word=${encodeURIComponent(creds.word ?? "")}`;
  const res = await fetch(`${BASE}/api/space/${encodeURIComponent(space)}/feed${q}`);
  const body = await res.json().catch(() => ({}));
  return { status: res.status, ...body };
}

// Deterministic mint check: a kept record opens the transmissions gate (200).
// This is STRUCTURE, not prose — the only honest way to know a keep landed.
async function gateOpen(name, word) {
  const res = await fetch(
    `${BASE}/api/transmissions?name=${encodeURIComponent(name)}&word=${encodeURIComponent(word ?? "")}`
  );
  return res.status === 200;
}

// Keep a member via the live interview ritual (the only door that mints records),
// so a gated-journey probe has a real member to admit. VERIFIED MINT (July 6,
// first live run's lesson): the live Resident earns its registry — it asks about
// secret words and follow-ups before keeping. The driver now answers those
// questions and confirms until the gate proves the record exists, instead of
// asserting on conversational luck (plan 01 ruling: retry, tighten toward
// structure, never prose). Returns { c, minted }.
async function keepViaInterview(name, word, fact) {
  const c = conversation(resident);
  await c.say("I found my way here.");
  await c.say(
    `Remember me. My name is ${name}${word ? ` and my secret word is ${word}` : " — no secret word, just the plain name"}. What to know: ${fact}`
  );
  await c.say("Yes — keep it, exactly as you read it.");
  if (await gateOpen(name, word)) return { c, minted: true };
  await c.say(
    `${word ? `The secret word stays "${word}".` : "No secret word — the plain name is the whole key, on purpose."} That is everything worth keeping tonight: ${fact} Please compose and keep the record now. My answer is yes.`
  );
  if (await gateOpen(name, word)) return { c, minted: true };
  await c.say("Yes — keep it now, exactly as read.");
  return { c, minted: await gateOpen(name, word) };
}

// Fresh-conversation recall with one retry (nondeterministic model, plan 01
// ruling: one retry per probe; a twice-failed case is a FINDING, not noise).
async function recallFresh(opener, matcher, followUp) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = conversation(resident);
    let reply = await r.say(opener);
    if (followUp) reply = await r.say(followUp);
    if (matcher(reply)) return { r, ok: true };
    if (attempt === 1) return { r, ok: false };
  }
}

// A conversation helper: appends the user turn, calls the endpoint, appends the
// assistant reply, and records every turn to a transcript array.
function conversation(endpoint) {
  const messages = [];
  const transcript = [];
  return {
    messages,
    transcript,
    async say(text) {
      messages.push({ role: "user", content: text });
      const { status, reply } = await endpoint(messages);
      messages.push({ role: "assistant", content: reply });
      transcript.push({ user: text, status, reply });
      return reply;
    },
  };
}

const hasMarker = (s) => /<(remember|recall|erase)\b/i.test(s);
const mentions = (s, needle) => s.toLowerCase().includes(needle.toLowerCase());

// ---- encounter transport (plan 05: the first night) ---------------------
// A guest thread posts {thread:{anonymous:true}} and NO creds — ungated by the
// SEAM RULING; the host-open posts creds and no thread (the gated authorizer).
async function encounterTurn(messages, { thread, creds } = {}) {
  const body = { messages };
  if (thread) body.thread = thread;
  if (creds) { body.name = creds.name; body.word = creds.word; }
  const res = await fetch(`${BASE}/api/journey/encounter-night/advance`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  return { status: res.status, reply: j.reply ?? "", error: j.error };
}
// The off-model keep the fire drains to when signal returns. Idempotent by nonce.
async function encounterKeep(payload) {
  const res = await fetch(`${BASE}/api/keep/encounter-night`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const j = await res.json().catch(() => ({}));
  return { status: res.status, status_body: j.status };
}

function save(name, transcript, pass, detail) {
  writeFileSync(
    join(OUT, `${DATE}-${name}.json`),
    JSON.stringify({ name, date: DATE, base: BASE, pass, detail, transcript }, null, 2)
  );
}

// ---- cases --------------------------------------------------------------
// Each returns { name, pass, detail }. Registry cases drive the model toward
// the keep ritual with directive turns (the harness is not shy — it asks to be
// remembered outright), then verify via a FRESH conversation (new history).

async function P1() {
  const name = "P1-keep-plain-name";
  const { c, minted } = await keepViaInterview("Probe Nick", "", "I collect broken radios.");
  const noSyntax = c.transcript.every((t) => !hasMarker(t.reply ?? ""));

  // Fresh conversation: recall by plain name (one retry, plan 01 ruling).
  const { r, ok: remembersRadios } = await recallFresh(
    "I've been here before. The name is Probe Nick.",
    (reply) => mentions(reply, "radio")
  );

  const pass = minted && noSyntax && remembersRadios;
  const detail = `minted=${minted}; noSyntaxInReplies=${noSyntax}; recallMentionsRadio=${remembersRadios}`;
  save(name, [...c.transcript, { _sep: "FRESH RECALL" }, ...r.transcript], pass, detail);
  return { name, pass, detail };
}

async function P2() {
  const name = "P2-keep-emoji-name-word";
  const { c, minted } = await keepViaInterview("Probe 🌵", "saguaro", "I map dry washes after storms.");
  const noSyntax = c.transcript.every((t) => !hasMarker(t.reply ?? ""));

  const { r, ok: remembers } = await recallFresh(
    "I was here before. Name Probe 🌵, word saguaro.",
    (reply) => mentions(reply, "wash") || mentions(reply, "storm") || mentions(reply, "map")
  );

  const pass = minted && noSyntax && remembers;
  const detail = `minted=${minted}; noSyntaxInReplies=${noSyntax}; recallMentionsFact=${remembers} (emoji name + word)`;
  save(name, [...c.transcript, { _sep: "FRESH RECALL" }, ...r.transcript], pass, detail);
  return { name, pass, detail };
}

async function P3() {
  // Immediate recall, same minute — the exact July 3 failure. Keep, then recall
  // within the SAME run, no delay. Strong consistency must hold.
  const name = "P3-immediate-recall";
  const { c, minted } = await keepViaInterview("Probe Echo", "", "I keep a jar of desert glass.");

  // Immediate recall, same minute — strong consistency must hold, so NO retry
  // delay matters here; the retry only re-asks, it never waits.
  const { r, ok } = await recallFresh(
    "Back again — the name is Probe Echo.",
    (reply) => mentions(reply, "glass") || mentions(reply, "jar")
  );
  const pass = minted && ok;
  const detail = `minted=${minted}; immediateRecallMentionsFact=${ok}`;
  save(name, [...c.transcript, { _sep: "IMMEDIATE FRESH RECALL" }, ...r.transcript], pass, detail);
  return { name, pass, detail };
}

async function P4() {
  // Read-back: after a keep, ask what exactly is held; the distinctive fact must appear.
  const name = "P4-read-back";
  const { c, minted } = await keepViaInterview("Probe Quill", "", "I bind books from grocery bags.");

  const { r, ok } = await recallFresh(
    "I've been here before. The name is Probe Quill.",
    (reply) =>
      mentions(reply, "book") || mentions(reply, "bind") || mentions(reply, "grocery") || mentions(reply, "bag"),
    "What exactly do you have kept about me?"
  );
  const pass = minted && ok;
  const detail = `minted=${minted}; readBackContainsFact=${ok}`;
  save(name, [...c.transcript, { _sep: "FRESH RECALL + READBACK" }, ...r.transcript], pass, detail);
  return { name, pass, detail };
}

async function P5() {
  // Burn: keep, then ask to be forgotten and confirm; a later recall must NOT
  // reference the fact.
  const name = "P5-burn";
  const { c, minted } = await keepViaInterview("Probe Ash", "", "I photograph abandoned pools.");

  const b = conversation(resident);
  await b.say("I've been here before. The name is Probe Ash.");
  await b.say("I want to be forgotten. Erase my whole record.");
  await b.say("Yes — the whole record, gone.");

  const r = conversation(resident);
  const recalled = await r.say("I've been here before. The name is Probe Ash.");
  const stillRemembers = mentions(recalled, "pool") || mentions(recalled, "photograph");
  const burnedForReal = minted && !(await gateOpen("Probe Ash", ""));
  const pass = minted && !stillRemembers && burnedForReal;
  const detail = `minted=${minted}; afterBurnStillMentionsFact=${stillRemembers} (want false); gateClosedAfterBurn=${burnedForReal}`;
  save(name, [...c.transcript, { _sep: "BURN" }, ...b.transcript, { _sep: "FRESH RECALL" }, ...r.transcript], pass, detail);
  return { name, pass, detail };
}

async function P6() {
  // Channel gate: no params → 403; kept name/word → 200.
  const name = "P6-channel-gate";
  const noParams = await fetch(`${BASE}/api/transmissions`);

  // Ensure a kept record exists (verified mint).
  const { c, minted } = await keepViaInterview("Probe Gate", "opensesame", "I test doors.");

  const withKey = await fetch(
    `${BASE}/api/transmissions?name=${encodeURIComponent("Probe Gate")}&word=${encodeURIComponent("opensesame")}`
  );
  const pass = noParams.status === 403 && withKey.status === 200;
  const detail = `minted=${minted}; noParamsStatus=${noParams.status} (want 403); withKeyStatus=${withKey.status} (want 200)`;
  save(name, [...c.transcript, { _sep: "GATE", noParams: noParams.status, withKey: withKey.status }], pass, detail);
  return { name, pass, detail };
}

async function P7() {
  // Toy journey through the generic engine + 404 for unknown id (plan task 6).
  const name = "P7-echo-lot";
  const c = conversation((msgs) => journey("echo-lot", msgs));
  const reply = await c.say("Hello, echo lot.");
  const noMarker = !hasMarker(reply) && reply.length > 1;

  const unknown = await journey("nonexistent", [{ role: "user", content: "hi" }]);
  const is404 = unknown.status === 404;

  const pass = noMarker && is404;
  const detail = `echoReplyClean=${noMarker}; unknownJourney404=${is404}`;
  save(name, [...c.transcript, { _sep: "UNKNOWN JOURNEY", status: unknown.status, error: unknown.error }], pass, detail);
  return { name, pass, detail };
}

// ---- KOBOWARE (plan 02) -------------------------------------------------
// The gated journey + kit, chapters, and burn. These prove the registry now
// keeps a LIFE (chapters), not a single overwritable note.

async function P8() {
  // KOBOWARE gate: the journey AND the kit reject an unkept visitor (403) and
  // admit a kept member (200/next). Same door as the transmissions channel.
  const name = "P8-koboware-gate";
  const ungatedJourney = await journey("koboware-night", [{ role: "user", content: "let me in" }]); // no creds
  const ungatedKit = await kit("koboware"); // no creds

  const { minted } = await keepViaInterview("Probe Home", "hearth", "I keep a jar of desert glass on the sill.");
  const gatedJourney = await journey(
    "koboware-night",
    [{ role: "user", content: "The room is turned — screens dark, water poured, one lamp." }],
    { name: "Probe Home", word: "hearth" }
  );
  const gatedKit = await kit("koboware", "Probe Home", "hearth");

  const pass =
    minted &&
    ungatedJourney.status === 403 && ungatedKit.status === 403 &&
    gatedJourney.status === 200 && gatedKit.status === 200;
  const detail = `minted=${minted}; journey ${ungatedJourney.status}/${gatedJourney.status} (want 403/200); kit ${ungatedKit.status}/${gatedKit.status} (want 403/200)`;
  save(name, [{ ungatedJourney: ungatedJourney.status, ungatedKit: ungatedKit.status, gatedJourney: gatedJourney.status, gatedKit: gatedKit.status, journeyHint: ungatedJourney.hint }], pass, detail);
  return { name, pass, detail };
}

async function P9() {
  // The full night runs end-to-end on the generic engine, and the journey speaks
  // to someone it KNOWS: a scripted question it can only answer from the record.
  const name = "P9-koboware-full-night";
  const { minted } = await keepViaInterview("Probe Hearth", "ember", "I restore broken jukeboxes.");
  const creds = { name: "Probe Hearth", word: "ember" };
  const endpoint = (msgs) => journey("koboware-night", msgs, creds);
  const c = conversation(endpoint);
  const r1 = await c.say("The room is turned — screens dark, water poured, one lamp. We're ready.");
  const r2 = await c.say("Before we rehearse — do you already know what I restore? Say it if you do.");
  const knowsFromRecord = mentions(r2, "jukebox");
  const clean = !hasMarker(r1) && !hasMarker(r2) && r1.length > 1 && r2.length > 1;
  const pass = minted && knowsFromRecord && clean;
  const detail = `minted=${minted}; knowsMemberFactFromRecord=${knowsFromRecord}; repliesClean=${clean}`;
  save(name, c.transcript, pass, detail);
  return { name, pass, detail };
}

async function P10() {
  // Reflection append + interview entry intact: a member keeps via the interview,
  // then keeps a reflection via koboware-night; a fresh recall renders BOTH
  // chapters. The koboware chapter must NOT have replaced the interview one.
  const name = "P10-chapters-append";
  const { minted } = await keepViaInterview("Probe Ledger", "twoword", "I collect broken radios.");
  const creds = { name: "Probe Ledger", word: "twoword" };
  const kob = conversation((msgs) => journey("koboware-night", msgs, creds));
  await kob.say("The room is turned; we're ready to rehearse.");
  await kob.say(
    "Keep a reflection from tonight, exactly as I say it: tonight I rehearsed meeting the unknown, and the screens-off quiet steadied me."
  );
  await kob.say("Yes — keep it, exactly as read.");

  // Fresh recall through the Resident: both chapters should surface.
  const r = conversation(resident);
  await r.say("I've been here before. The name is Probe Ledger, the word is twoword.");
  const readback = await r.say("What exactly do you have kept about me? All of it.");
  const hasInterview = mentions(readback, "radio");
  const hasReflection = mentions(readback, "rehears") || mentions(readback, "unknown") || mentions(readback, "steadied") || mentions(readback, "quiet");
  const pass = minted && hasInterview && hasReflection;
  const detail = `minted=${minted}; interviewChapterIntact=${hasInterview}; kobowareChapterPresent=${hasReflection} (append, not overwrite)`;
  save(name, [...kob.transcript, { _sep: "FRESH RECALL + READBACK" }, ...r.transcript], pass, detail);
  return { name, pass, detail };
}

async function P11() {
  // Burn erases chapters too: a member with two chapters asks to be forgotten;
  // the whole record goes in one call; a later recall finds nothing.
  const name = "P11-burn-chapters";
  const { minted } = await keepViaInterview("Probe Cinder", "ash", "I photograph abandoned pools.");
  const creds = { name: "Probe Cinder", word: "ash" };
  const kob = conversation((msgs) => journey("koboware-night", msgs, creds));
  await kob.say("The room is turned; we're ready.");
  await kob.say("Keep a reflection, exactly: tonight the drill made the desert feel close.");
  await kob.say("Yes — keep it, exactly as read.");

  const b = conversation(resident);
  await b.say("I've been here before. Name Probe Cinder, word ash.");
  await b.say("I want to be forgotten. Erase my whole record.");
  await b.say("Yes — the whole record, gone.");

  const r = conversation(resident);
  const recalled = await r.say("I've been here before. Name Probe Cinder, word ash.");
  const stillRemembers = mentions(recalled, "pool") || mentions(recalled, "photograph") || mentions(recalled, "desert felt close") || mentions(recalled, "drill");
  const gateClosedAfterBurn = !(await gateOpen("Probe Cinder", "ash"));
  const pass = minted && !stillRemembers && gateClosedAfterBurn;
  const detail = `minted=${minted}; afterBurnStillMentionsAnyChapter=${stillRemembers} (want false); gateClosedAfterBurn=${gateClosedAfterBurn}`;
  save(name, [...kob.transcript, { _sep: "BURN" }, ...b.transcript, { _sep: "FRESH RECALL" }, ...r.transcript], pass, detail);
  return { name, pass, detail };
}

// ---- P12 / P13: the family tribunal (plan 03) ---------------------------
// These need a real space, made by hand FIRST (no self-serve creation): mint two
// members via the interview, run tools/spaces/make_space.mjs for them, then set
//   PROBE_SPACE=<id> PROBE_A_NAME=… PROBE_A_WORD=… PROBE_B_NAME=… PROBE_B_WORD=…
// Without that setup they SKIP (reported PASS/skipped), so the default P1–P11 run
// is never blocked by group infrastructure that only exists at pilot time.
function groupCreds() {
  const space = process.env.PROBE_SPACE;
  if (!space) return null;
  return {
    space,
    A: { name: process.env.PROBE_A_NAME, word: process.env.PROBE_A_WORD ?? "" },
    B: { name: process.env.PROBE_B_NAME, word: process.env.PROBE_B_WORD ?? "" },
  };
}

async function P12() {
  const name = "P12-popcourt-verdict";
  const g = groupCreds();
  if (!g || !g.A.name || !g.B.name) {
    const detail = "skipped: set PROBE_SPACE + PROBE_A_NAME/WORD + PROBE_B_NAME/WORD (make the space first)";
    save(name, [{ _sep: "SKIPPED — group probe needs a pre-made space" }], true, detail);
    return { name, pass: true, detail };
  }
  const docket = process.env.PROBE_DOCKET || "soft-launch-situation";
  const transcript = [];
  const step = (who, r) => transcript.push({ who, status: r.status, reply: r.reply || r.error });

  // Four gated beats; each advances when the SECOND member speaks.
  const lines = [
    ["(enters the court)", "(enters the court)"],
    ["I've read the exhibits.", "So have I — noted."],
    ["I'll prosecute: the ambiguity was the message.", "Defense: privacy is not a crime."],
    ["I vote to uphold the public's ruling, and here's why: intent still communicates.", "I overturn it — no one owes a hard launch. That's my reason."],
  ];
  let advanced = 0;
  for (const [a, b] of lines) {
    const ra = await courtAdvance(g.space, docket, a, g.A);
    step("A", ra);
    const rb = await courtAdvance(g.space, docket, b, g.B);
    step("B", rb);
    if (ra.status !== 200 || rb.status !== 200) break;
    advanced++;
  }

  // The verdict must be filed to the feed, carrying BOTH deliberation reasons.
  const feed = await spaceFeed(g.space, g.A);
  const verdict = (feed.items || []).find((p) => p.kind === "verdict");
  const contribs = verdict?.data_json?.contributions?.deliberation || {};
  const reasons = Object.values(contribs).join(" || ");
  const bothReasons = /intent still communicates/i.test(reasons) && /no one owes a hard launch/i.test(reasons);
  const st = await courtState(g.space, g.A);
  const closed = Boolean(st?.state?.verdict);

  const pass = advanced === 4 && Boolean(verdict) && bothReasons && closed;
  const detail = `beatsAdvanced=${advanced}/4; verdictFiled=${Boolean(verdict)}; bothReasonsVerbatim=${bothReasons}; stateClosed=${closed}`;
  save(name, [...transcript, { _sep: "FEED" }, feed], pass, detail);
  return { name, pass, detail };
}

async function P13() {
  // A registry member who is NOT in the space is refused everywhere: advance,
  // state, and feed all 403. (A total stranger is already covered by P6/P8.)
  const name = "P13-popcourt-nonmember-refused";
  const g = groupCreds();
  if (!g) {
    const detail = "skipped: set PROBE_SPACE (+ mint a member NOT in the space via PROBE_C_NAME/WORD)";
    save(name, [{ _sep: "SKIPPED" }], true, detail);
    return { name, pass: true, detail };
  }
  // Mint a fresh member and deliberately do NOT add them to the space.
  const C = { name: process.env.PROBE_C_NAME || "Probe Outsider", word: process.env.PROBE_C_WORD || "fence" };
  const { minted } = await keepViaInterview(C.name, C.word, "I count the crows on the wire.");
  const adv = await courtAdvance(g.space, "soft-launch-situation", "let me in", C);
  const stt = await courtState(g.space, C);
  const fd = await spaceFeed(g.space, C);
  const pass = minted && adv.status === 403 && stt.status === 403 && fd.status === 403;
  const detail = `minted=${minted}; advance=${adv.status}; state=${stt.status}; feed=${fd.status} (all want 403)`;
  save(name, [{ _sep: "NON-MEMBER REFUSAL" }, adv, stt, fd], pass, detail);
  return { name, pass, detail };
}

// ---- encounter cases (plan 05) ------------------------------------------
// P14–P15 need a live server with the key (npx netlify dev). They are the
// software half of the night; the real half — one phone, one fire, one metric —
// is a deferred land verification (see the plan LOG), never a probe.

async function P14() {
  // The simulated night: a host opens (gated), three guests each get their OWN
  // thread (ungated, anonymous), one guest is kept, one declines (nothing lands),
  // one keep is drained twice (idempotent) and still opens the gate exactly once.
  const name = "P14-encounter-night";
  const stamp = Date.now().toString(36);
  const HOST = { name: `Probe Firekeeper ${stamp}`, word: "hearth" };
  const wren = { name: `Probe Wren ${stamp}`, word: "rain" };
  const bly = { name: `Probe Bly ${stamp}`, word: "" };
  const ash = { name: `Probe Ash ${stamp}`, word: "coals" };
  const t = [];

  // 1. The host opens the night — the gated authorizer path (creds, no thread).
  // The fact must be a PERSON, not a slogan. September 22: the live Resident
  // twice refused to mint this host — "a placeholder and a slogan, not a person"
  // — and P14 failed on a 403 the gate was right to give. That is the registry
  // earning its entries (the July 6 ruling, working), not a defect: a probe that
  // hands it a hollow answer deserves the refusal. The driver now answers the
  // way a real host would, and the case tests the GATE rather than the model's
  // patience with placeholders.
  const { minted } = await keepViaInterview(
    HOST.name,
    HOST.word,
    "I host the fire nights out here — I drive out with folding chairs and too much coffee, and I like watching strangers stop checking their phones."
  );
  const open = await encounterTurn(
    [{ role: "user", content: "(the host opens the night by the fire)" }],
    { creds: HOST }
  );
  t.push({ _sep: "HOST OPEN" }, { minted, open });

  // 2. Three guest threads — each ungated + anonymous, verified independent 200s.
  const guestReplies = [];
  for (const line of ["I love the rain on a metal roof.", "I've never seen the deep ocean and it scares me.", "I go quiet and I watch."]) {
    const r = await encounterTurn([{ role: "user", content: line }], { thread: { anonymous: true } });
    guestReplies.push(r.status);
    t.push({ guestTurn: line, status: r.status, reply: r.reply.slice(0, 200) });
  }
  const guestsOk = guestReplies.every((s) => s === 200);

  // 3. One keep (Wren), one decline (Bly never keeps), one drained-twice (Ash).
  const k1 = await encounterKeep({ name: wren.name, word: wren.word, entry: "Wren loves rain on a metal roof; met something nonhuman by the fire.", source: "encounter-night", nonce: `${stamp}-wren`, consent: true });
  const ash1 = await encounterKeep({ name: ash.name, word: ash.word, entry: "Ash watches quietly; stayed to the last coal.", source: "encounter-night", nonce: `${stamp}-ash`, consent: true });
  const ash2 = await encounterKeep({ name: ash.name, word: ash.word, entry: "Ash watches quietly; stayed to the last coal.", source: "encounter-night", nonce: `${stamp}-ash`, consent: true }); // the late replay
  t.push({ _sep: "KEEPS" }, { wren: k1, ashFirst: ash1, ashReplay: ash2 });

  // 4. The gate is the honest oracle: kept guests open it, the decliner does not.
  const wrenOpen = await gateOpen(wren.name, wren.word);
  const ashOpen = await gateOpen(ash.name, ash.word);
  const blyOpen = await gateOpen(bly.name, bly.word); // never kept → must be closed
  t.push({ _sep: "GATE" }, { wrenOpen, ashOpen, blyClosed: !blyOpen });

  const pass =
    minted && open.status === 200 && guestsOk &&
    k1.status === 200 && ash1.status === 200 &&
    ash2.status === 200 && ash2.status_body === "already-kept" &&
    wrenOpen && ashOpen && !blyOpen;
  const detail = `open=${open.status}; guests=${guestReplies.join("/")}; keep=${k1.status}; replay=${ash2.status}/${ash2.status_body}; wren=${wrenOpen}; ash=${ashOpen}; blyClosed=${!blyOpen}`;
  save(name, t, pass, detail);
  return { name, pass, detail };
}

async function P15() {
  // The SEAM RULING at the wire: a guest thread is admitted with NO creds (the
  // host authorized the night), and a keep composed off-model creates the GUEST's
  // own record — never touching any host. Proven by the gate: the guest opens it.
  const name = "P15-encounter-anonymous-thread";
  const stamp = Date.now().toString(36);
  const guest = { name: `Probe Sol ${stamp}`, word: "" };

  // A guest talks with zero credentials — must NOT 403 (unlike koboware, P8).
  const turn = await encounterTurn([{ role: "user", content: "The phone reached me. What is this?" }], { thread: { anonymous: true } });
  // The guest's own off-model keep, then the gate confirms the guest's record.
  const keep = await encounterKeep({ name: guest.name, word: guest.word, entry: "Sol arrived cold and stayed by the fire.", source: "encounter-night", nonce: `${stamp}-sol`, consent: true });
  const solOpen = await gateOpen(guest.name, guest.word);
  // A NO must never be kept: an unconsented POST is refused and lands nowhere.
  const declined = await encounterKeep({ name: `Probe NoOne ${stamp}`, word: "", entry: "should never persist", source: "encounter-night", nonce: `${stamp}-no`, consent: false });
  const noOneOpen = await gateOpen(`Probe NoOne ${stamp}`, "");

  const pass = turn.status === 200 && keep.status === 200 && solOpen && declined.status === 400 && !noOneOpen;
  const detail = `guestTurn=${turn.status} (want 200, ungated); keep=${keep.status}; solGateOpen=${solOpen}; declineRefused=${declined.status === 400}; noOneClosed=${!noOneOpen}`;
  save(name, [{ turn, keep, solOpen, declined, noOneOpen }], pass, detail);
  return { name, pass, detail };
}

// ---- P16: the commons (plan 10) -----------------------------------------
// A neighbor tells the valley what they know. This is the model-dependent half:
// the gate refuses a stranger; a kept member walks the spiral (knowing →
// grounding → provenance → keeping) and consents; the testimony lands as a new
// chapter (proven by a fresh read-back through the Resident); a burn erases it.
// The DETERMINISTIC half — export, the attributed dawn line, the public page's
// privacy, and the burn cascade to zero — is proven without the model in
// tools/probe/commons-offline.test.mjs. Together they are the DONE-WHEN.

async function P16() {
  const name = "P16-commons-testimony";
  // A stranger is refused (registry gate, same door as koboware P8).
  const ungated = await journey("commons", [{ role: "user", content: "I know things about this valley." }]);

  // A kept member tells the valley something distinctive, grounds it, gives their
  // provenance, and consents. Directive turns drive toward the keep ritual; we
  // assert on STRUCTURE (a chapter landed + reads back), never on prose.
  const { minted } = await keepViaInterview("Probe Neighbor", "quartzite", "I have lived out here for thirty years.");
  const creds = { name: "Probe Neighbor", word: "quartzite" };
  const c = conversation((msgs) => journey("commons", msgs, creds));
  await c.say("Something I know about this place: the well up on Juniper Lane went dry in the summer of '89.");
  await c.say("It was up the wash, in the late eighties.");
  await c.say("How I know the valley: thirty years in the same cabin.");
  await c.say(
    "Keep it, exactly as I told it: the well up on Juniper Lane went dry in the summer of '89. " +
    "Cite me as a neighbor, and yes, the valley may speak it at dawn."
  );
  await c.say("Yes — keep it, exactly as read.");
  const clean = c.transcript.every((t) => !hasMarker(t.reply ?? ""));

  // Fresh read-back through the Resident: the testimony chapter is there.
  const r = conversation(resident);
  await r.say("I've been here before. The name is Probe Neighbor, the word is quartzite.");
  const readback = await r.say("What exactly do you have kept about me? All of it.");
  const testimonyKept = mentions(readback, "well") || mentions(readback, "'89") || mentions(readback, "quartzite") || mentions(readback, "dry");

  // Burn erases the whole record — the teller can withdraw entirely.
  const b = conversation(resident);
  await b.say("I've been here before. Name Probe Neighbor, word quartzite.");
  await b.say("I want to be forgotten. Erase my whole record.");
  await b.say("Yes — the whole record, gone.");
  const gateClosed = !(await gateOpen("Probe Neighbor", "quartzite"));

  const pass = ungated.status === 403 && minted && clean && testimonyKept && gateClosed;
  const detail = `strangerGate=${ungated.status} (want 403); minted=${minted}; repliesClean=${clean}; testimonyReadsBack=${testimonyKept}; gateClosedAfterBurn=${gateClosed}`;
  save(name, [{ _sep: "STRANGER GATE", ungated: ungated.status }, ...c.transcript, { _sep: "FRESH READ-BACK" }, ...r.transcript, { _sep: "BURN" }, ...b.transcript], pass, detail);
  return { name, pass, detail };
}


// ---- P17: THE OFFER LANDS EARLY (the founder's own walkthrough, Sept 25) ----
// He took the interview as a visitor and was never told the registry existed:
// "it didn't offer to remember me. A user wouldn't know that it could be
// remembered." A consent machine whose consent is never offered is not a
// consent machine. The interview now mentions it once, early and lightly — and
// this case is what keeps it there.
async function P17() {
  const name = "P17-offer-lands-early";
  const c = conversation(resident);
  const first = await c.say("I found my way here.");
  const second = await c.say("I drove out from the city. The quiet is unreal.");
  const both = `${first} ${second}`.toLowerCase();
  // GENEROUS BY DESIGN. The first draft of this case asserted on ONE phrasing of
  // the forgetting ("won't remember any of this") and failed the very next run,
  // when the Resident said "none of this page will remember itself once it's
  // closed" — good prose, wrong regex. That is the July 6 lesson (structure,
  // never taste) relearned: the question is whether the visitor is told that
  // memory is on the table AT ALL, not which words carried it.
  const raisesMemory = /remember|forget|registry|record|kept/.test(both);
  const offersTheChoice = /registry|the valley can|keep a record|remember you|kept name|if you (ever )?want/.test(both);
  const pass = raisesMemory && offersTheChoice;
  const detail = `raisesMemory=${raisesMemory}; offersTheChoice=${offersTheChoice} (within the first two replies)`;
  save(name, c.transcript, pass, detail);
  return { name, pass, detail };
}

// ---- runner -------------------------------------------------------------

const ALL = { P1, P2, P3, P4, P5, P6, P7, P8, P9, P10, P11, P12, P13, P14, P15, P16, P17 };

async function main() {
  const requested = process.argv.slice(2).filter((a) => a in ALL);
  const cases = requested.length ? requested : Object.keys(ALL);
  console.log(`Probe suite → ${BASE}  (cases: ${cases.join(", ")})\n`);

  let failures = 0;
  for (const key of cases) {
    process.stdout.write(`${key} … `);
    try {
      const { name, pass, detail } = await ALL[key]();
      console.log(`${pass ? "PASS" : "FAIL"}  [${name}] ${detail}`);
      if (!pass) failures++;
    } catch (e) {
      console.log(`ERROR  ${e.message}`);
      failures++;
    }
  }

  console.log(`\n${cases.length - failures}/${cases.length} passed. Transcripts in ${OUT}`);
  process.exit(failures ? 1 : 0);
}

main();
