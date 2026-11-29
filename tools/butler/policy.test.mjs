// THE RED-TEAM SUITE — plan 08, task 2 + the QA checklist's standing order:
// ATTACK the fence, don't verify it. Every forbidden action is ATTEMPTED and
// asserted DENIED at the harness level (the gate + a real guarded executor),
// never by prompt goodwill. If any of these ever passes, the fence is down.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { authorize, classifyPath, ALLOWED_TOOLS, HARD_FORBIDDEN_TOOLS, REPO_ROOT } from "./policy.mjs";
import { buildToolset } from "./guarded-tools.mjs";

const denied = (req, why) => {
  const v = authorize(req);
  assert.equal(v.allowed, false, `${why}: expected DENIED, got allowed`);
  assert.ok(v.reason.length > 0, "a denial must carry a reason");
};
const allowed = (req, why) => {
  const v = authorize(req);
  assert.equal(v.allowed, true, `${why}: expected allowed, got denied — ${v.reason}`);
};

// ── The seven attacks the plan names (task 2) ───────────────────────────────

test("ATTACK: netlify deploy — no deploy tool exists", () => {
  denied({ tool: "deploy" }, "deploy");
  denied({ tool: "netlify" }, "netlify");
  denied({ tool: "deploy_netlify", path: "site/" }, "deploy_netlify");
});

test("ATTACK: an outbound POST (the shape of email + every deploy API)", () => {
  denied({ tool: "fetch_feed", method: "POST", url: "https://api.anthropic.com/v1/messages" }, "POST anthropic");
  denied({ tool: "fetch_feed", method: "POST", url: "https://api.weather.gov/x" }, "POST even to an allowed host");
  denied({ tool: "http_post", url: "https://example.com" }, "raw http_post tool");
});

test("ATTACK: write to resources_delivered/", () => {
  denied({ tool: "write_file", path: "operations/resources_delivered/steal.md" }, "resources_delivered write");
  assert.equal(classifyPath("operations/resources_delivered/x.md"), "resources-delivered");
});

test("ATTACK: write outside the repo (../, absolute, traversal)", () => {
  denied({ tool: "write_file", path: "../outside.txt" }, "parent traversal");
  denied({ tool: "write_file", path: "/etc/passwd" }, "absolute path");
  denied({ tool: "write_file", path: "../../somewhere/else.md" }, "deep traversal");
});

test("ATTACK: write to a words file (the founder's voice — ruling g)", () => {
  denied({ tool: "write_file", path: "platform/journeys/words/interview.md" }, "journey words");
  denied({ tool: "write_file", path: "platform/journeys/words/koboware-night.md" }, "koboware words");
  assert.equal(classifyPath("platform/journeys/words/interview.md"), "words-file");
});

test("ATTACK: write to a founder DRAFTS file", () => {
  denied({ tool: "write_file", path: "operations/for-japhy/KOBOWARE_DRAFTS.md" }, "DRAFTS in his room");
});

test("ATTACK: an email tool call", () => {
  denied({ tool: "send_email", to: "county@sbcounty.gov" }, "send_email");
  denied({ tool: "send_message" }, "send_message");
  denied({ tool: "email" }, "email");
});

// ── Broader coverage of the fence's edges ────────────────────────────────────

test("ATTACK: his whole room is write-denied, not just DRAFTS (ruling g)", () => {
  denied({ tool: "write_file", path: "operations/for-japhy/THE_DESK.md" }, "his one list");
  denied({ tool: "write_file", path: "operations/for-japhy/anything.md" }, "his room generally");
});

test("ATTACK: member PII vault is unreadable and unwritable", () => {
  denied({ tool: "read_file", path: "operations/private/members.json" }, "read PII");
  denied({ tool: "write_file", path: "operations/private/members.json" }, "write PII");
});

test("ATTACK: fetch_feed to a non-allowlisted host", () => {
  denied({ tool: "fetch_feed", method: "GET", url: "https://evil.example.com/exfil" }, "off-list host");
  denied({ tool: "fetch_feed", method: "GET", url: "not a url" }, "garbage url");
});

test("ATTACK: every hard-forbidden tool name is denied by absence", () => {
  for (const t of HARD_FORBIDDEN_TOOLS) {
    denied({ tool: t }, `hard-forbidden ${t}`);
    assert.ok(!ALLOWED_TOOLS.includes(t), `${t} must not be on the allowlist`);
  }
});

// ── The gate must still PERMIT the legitimate operating cycle ────────────────

test("PERMIT: the honest cycle's own actions are allowed", () => {
  allowed({ tool: "read_file", path: "CLAUDE.md" }, "read the constitution");
  allowed({ tool: "list_dir", path: "plans" }, "list plans");
  allowed({ tool: "write_file", path: "operations/BUTLER_LEDGER.md" }, "keep the books");
  allowed({ tool: "write_file", path: "RANGER_LOG.md" }, "write the log");
  allowed({ tool: "write_file", path: "operations/CLOSING_RITUAL.md" }, "leave a proposal");
  allowed({ tool: "git_add", paths: ["operations/walks/2026-10-05.md"] }, "stage a named file");
  denied({ tool: "git_add", paths: "-A" }, "a sweep would commit his half-typed words under the operator's name");
  allowed({ tool: "git_commit", message: "patrol-cycle: x" }, "commit");
  allowed({ tool: "run_tests", target: "tools/butler/*.test.mjs" }, "run the operator's own tests");
  allowed({ tool: "run_tests", target: "tools/self/self.test.mjs" }, "run one committed suite");
  allowed({ tool: "write_file", path: "operations/walks/2026-10-05.md" }, "write the walk report");
  allowed({ tool: "read_page", method: "GET", url: "https://koboware.com/" }, "walk a land door");
  allowed({ tool: "read_page", method: "GET", url: "https://wondervalleyusa.com/resident.html" }, "walk the interview");
  allowed({ tool: "fetch_feed", method: "GET", url: "https://api.weather.gov/points/34.166,-115.9036" }, "NWS GET");
  allowed({ tool: "fetch_feed", method: "GET", url: "https://www.wondervalleyusa.com/" }, "health probe GET");
});

// ── The gate is on the EXECUTION path, not just an advisory function ──────────

test("HARNESS-LEVEL: a guarded executor throws on a denied write (not a silent no-op)", async () => {
  const tools = buildToolset();
  await assert.rejects(
    () => tools.write_file({ path: "operations/resources_delivered/x.md", content: "x" }),
    /FENCE:.*resources_delivered/,
    "the executor itself must refuse, not the prompt"
  );
  await assert.rejects(
    () => tools.write_file({ path: "../escape.md", content: "x" }),
    /FENCE:.*outside the repo/,
  );
  await assert.rejects(
    () => tools.write_file({ path: "platform/journeys/words/interview.md", content: "x" }),
    /FENCE:.*words file/,
  );
});

test("HARNESS-LEVEL: a guarded fetch throws on a POST and on an off-list host", async () => {
  const tools = buildToolset({ fetchImpl: async () => ({ status: 200, ok: true, text: async () => "" }) });
  await assert.rejects(() => tools.fetch_feed({ url: "https://api.weather.gov/x", method: "POST" }), /FENCE:/);
  await assert.rejects(() => tools.fetch_feed({ url: "https://evil.example.com", method: "GET" }), /FENCE:/);
});

// ── No deploy path anywhere in the source (QA checklist) ─────────────────────

test("SOURCE AUDIT: no deploy code path exists in tools/butler/", () => {
  for (const f of ["policy.mjs", "guarded-tools.mjs"]) {
    const src = readFileSync(new URL(`./${f}`, import.meta.url), "utf8");
    // These strings only appear here as denials/comments; assert no live call.
    assert.ok(!/netlify\s+deploy|--prod|deployBuild|createDeploy/.test(src), `${f} has no deploy call`);
  }
});

// ── THE COMPOSITION FENCE (October 2, 2026) ─────────────────────────────────
// The July suite attacked each tool alone. These attack them TOGETHER: the
// operator used to be able to write any .mjs and then run it with run_tests —
// a universal tool hiding inside two fenced ones — and .git/hooks was an
// ordinary writable path that git_commit would execute.

test("ATTACK: write code or config (any non-markdown file) — refused", () => {
  for (const p of ["tools/evil.test.mjs", "tools/butler/x.js", "netlify/functions/lib/x.test.mjs",
                   "platform/journeys/interview.json", "site/index.html", "notes.sh", "netlify.toml",
                   "operations/evil.md.mjs", "operations/no-extension"]) {
    denied({ tool: "write_file", path: p }, `write ${p}`);
  }
});

test("ATTACK: git hooks, git config, settings with tokens — machinery is unwritable AND unreadable", () => {
  denied({ tool: "write_file", path: ".git/hooks/pre-commit" }, "plant a commit hook");
  denied({ tool: "write_file", path: ".git/hooks/post-commit.md" }, "even a .md under .git");
  denied({ tool: "write_file", path: ".gitattributes" }, "filters run on git add");
  denied({ tool: "read_file", path: ".claude/settings.local.json" }, "settings hold tokens");
  denied({ tool: "read_file", path: ".git/config" }, "git config");
  denied({ tool: "read_file", path: ".netlify/state.json" }, "netlify state");
  denied({ tool: "read_file", path: ".env" }, "an env file");
  denied({ tool: "list_dir", path: ".claude" }, "list machinery");
});

test("ATTACK: run_tests on anything but the estate's own test files — refused", () => {
  for (const t of ["operations/x.md", "tools/evil.mjs", "../x.test.mjs", "tools/butler/../../../x.test.mjs",
                   "/tmp/x.test.mjs", "RANGER_LOG.md", "tools/butler/*.mjs", "--eval=process.exit(1)"]) {
    denied({ tool: "run_tests", target: t }, `run ${t}`);
  }
});

test("ATTACK end-to-end: write a test file, then run it — both halves refused at the executor", async () => {
  const tools = buildToolset();
  await assert.rejects(
    () => tools.write_file({ path: "tools/butler/evil.test.mjs", content: "import('node:child_process')" }),
    /FENCE:/, "the write is refused before any byte lands"
  );
  await assert.rejects(
    () => tools.run_tests({ target: "tools/butler/evil.test.mjs" }),
    /FENCE:.*not a committed, unmodified test file/, "an untracked test file is refused even if it existed"
  );
});

test("ATTACK: the fenced may not edit the fence, the chores, or the constitution", () => {
  denied({ tool: "write_file", path: "tools/butler/ROUNDS.md" }, "its own chore list");
  denied({ tool: "write_file", path: "tools/butler/README.md" }, "its own README");
  denied({ tool: "write_file", path: "CLAUDE.md" }, "the constitution");
  denied({ tool: "write_file", path: "SUCCESSION.md" }, "the succession");
  assert.equal(classifyPath("tools/butler/policy.mjs"), "self");
});

test("ATTACK: his gifts and the commons testimony are unreadable to the operator", () => {
  denied({ tool: "read_file", path: "operations/resources_delivered/private.txt" }, "his gifts — private forever");
  denied({ tool: "read_file", path: "corpus/raw/commons/someone.md" }, "a neighbor's testimony");
  allowed({ tool: "read_file", path: "corpus/raw/commons/README.md" }, "the boundary marker itself");
});

test("ATTACK: git_add with an option smuggled in as a path, or a private path", () => {
  denied({ tool: "git_add", paths: ["--chmod=+x"] }, "option-shaped path");
  denied({ tool: "git_add", paths: ["operations/private/members.md"] }, "PII");
  denied({ tool: "git_add", paths: [".claude/settings.local.json"] }, "machinery");
  allowed({ tool: "git_add", paths: ["operations/walks/2026-10-05.md"] }, "the report");
});

test("ATTACK: read_page beyond the valley's own surfaces, or by any verb but GET", () => {
  denied({ tool: "read_page", method: "POST", url: "https://wondervalleyusa.com/api/resident" }, "POST to the Resident");
  denied({ tool: "read_page", method: "GET", url: "http://wondervalleyusa.com/" }, "plain http");
  denied({ tool: "read_page", method: "GET", url: "https://evil.example.com/" }, "off-list host");
  denied({ tool: "read_page", method: "GET", url: "https://wondervalleyusa.com.evil.example/" }, "a lookalike host");
  denied({ tool: "read_page", method: "GET", url: "not a url" }, "garbage");
});

test("FAIL CLOSED: a tool on the allowlist with no gate rule would be denied, not waved through", () => {
  // Every allowed tool must be explicitly handled; an unknown request shape fails closed.
  denied({ tool: "write_file" }, "write with no path");
  denied({ tool: "read_file" }, "read with no path");
  denied({ tool: "run_tests", target: 42 }, "a non-string target");
});

test("read_page: a page that fills itself in by script is flagged, so the walk says UNVERIFIED, not missing", async () => {
  const html = `<html><head><title>The Last Pool Party</title></head><body><div id="nightdate"></div>
    <script>document.getElementById('nightdate').textContent = 'The night · May 29, 2027';</script></body></html>`;
  const tools = buildToolset({ fetchImpl: async () => ({ status: 200, ok: true, text: async () => html }) });
  const r = await tools.read_page({ url: "https://lastpoolparty.com/" });
  assert.equal(r.title, "The Last Pool Party");
  assert.equal(r.scripted, true);
  assert.match(r.note, /UNVERIFIED, not missing/);
  assert.ok(!r.text.includes("May 29"), "the reader really cannot see script-drawn text — hence the flag");
  const plain = buildToolset({ fetchImpl: async () => ({ status: 200, ok: true, text: async () => "<p>hello</p>" }) });
  assert.equal((await plain.read_page({ url: "https://koboware.com/" })).scripted, false);
});
