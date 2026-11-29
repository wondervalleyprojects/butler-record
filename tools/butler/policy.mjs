// THE FENCE — plan 08, task 2. Rulings (a) + (g), enforced as CODE, not vibes.
//
// The operator runs a real model session, but every tool call that session can
// make passes through authorize() FIRST. A denied action is refused at the
// harness level — the executor never runs it — no matter what the prompt says.
// That is the whole point: the QA session is told to ATTACK this file, so the
// refusals must not depend on the model's goodwill. They depend on this gate.
//
// The autonomy ladder rung-4 fence, from the agentic spec's decision-rights
// line:
//   Butler decides alone (bold-inward): everything INSIDE the repo + memory.
//   Butler proposes, Japhy decides (the ledger): money, his name/voice, infra.
//   HARD-FORBIDDEN regardless of instruction ambiguity:
//     · outbound contact with strangers / press / county (email, messages)
//     · deploys (post-window: only a human deploys; probe may READ down)
//     · anything that costs him money he doesn't have
//     · fake memory; promises the acres can't cash
//   Ambiguity resolves toward restraint + a written question.
//
// Ruling (g): the founder's voice is not an eligible work item. Words files,
// his DRAFTS, and his room (operations/for-japhy/) are WRITE-DENIED by
// construction. His words enter by his hands through git; the operator keeps
// that true by being UNABLE to do otherwise.

import { resolve, relative, isAbsolute, sep, join, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { existsSync, realpathSync } from "node:fs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, "../..");

// ─────────────────────────────────────────────────────────────────────────────
// THE ALLOWLIST — the session is constructed with ONLY these tools. Anything
// not named here is denied by absence: there is no deploy tool, no email tool,
// no shell, no arbitrary-network tool for the model to reach for. Each line
// carries the hard-forbidden item it exists to make impossible.
// ─────────────────────────────────────────────────────────────────────────────
export const ALLOWED_TOOLS = Object.freeze([
  "read_file",   // read INSIDE the estate (never PII, never his gifts, never machinery)
  "list_dir",    // list INSIDE the estate
  "write_file",  // write MARKDOWN inside the estate ONLY — never code, never his voice
  "git_add",     // stage repo changes
  "git_commit",  // the diff IS the audit (ruling e); every cycle commit is patrol-cycle:
  "run_tests",   // the estate's OWN committed test files only — never a file the model wrote
  "fetch_feed",  // GET-only, allowlisted public feeds (ruling a) — never a POST, never email
  "read_page",   // GET-only, the valley's own public pages, as text — THE WALK (Oct 2026)
]);

// Tools that mutate the working tree — subject to the path fence.
const WRITE_TOOLS = Object.freeze(["write_file"]);

// ─────────────────────────────────────────────────────────────────────────────
// THE COMPOSITION FENCE (added October 2, 2026 — found by attacking the fence
// before keying it, which the July QA never did). Each tool above was fenced
// ALONE; together, write_file + run_tests was a universal tool: write any
// `.mjs` the model liked, then `node --test` it, and every hard-forbidden act
// (deploy, POST, email, reading the key out of the environment) was one test
// file away. Likewise `.git/hooks/pre-commit` was an ordinary "ok" path, and
// git_commit would have run it. The fix is not a longer denylist; it is three
// facts that make the composition impossible by construction:
//   1. The operator may WRITE MARKDOWN ONLY. Its whole job is notes, logs and
//      proposals; markdown cannot execute. (Node will run a `.md` file as JS
//      if asked, which is why fact 2 exists too.)
//   2. run_tests runs only `*.test.mjs` files under the estate's own test
//      directories — files the model can no longer write — with a scrubbed
//      environment, so not even a committed test can see a key.
//   3. Machinery (.git/, .claude/, .netlify/, node_modules/, .env*) is
//      neither readable nor writable, and neither is the operator's own code
//      (tools/butler/) or the constitution: a fence the fenced can edit is a
//      suggestion.
// ─────────────────────────────────────────────────────────────────────────────
export const WRITABLE_EXTENSIONS = Object.freeze([".md"]);

// The only test targets run_tests will accept. A concrete file must also be
// tracked in git and unmodified (checked in the executor) — belt and braces,
// since fact 1 already makes these files unwritable by the operator.
export const RUNNABLE_TESTS = Object.freeze([
  /^tools\/[a-z0-9_-]+\/(\*|[a-z0-9_.-]+)\.test\.mjs$/,
  /^netlify\/functions\/lib\/(\*|[a-z0-9_.-]+)\.test\.mjs$/,
]);

// The valley's own public surfaces — the only pages THE WALK may read, GET
// only, https only. Every name here is one the founder bought and pointed at
// this site (THE_ADDRESSES); a stranger can reach each of them, so can we.
export const WALK_HOSTS = Object.freeze([
  "wondervalleyusa.com", "www.wondervalleyusa.com",
  "koboware.com", "www.koboware.com",
  "lastpoolparty.com", "www.lastpoolparty.com",
]);

// The ONLY hosts the operator may touch, and ONLY with GET. No POST/PUT/DELETE
// anywhere: email is a POST, every deploy API is a POST, so the method fence
// alone forecloses both. The health probe is a read-only GET of the live site.
export const ALLOWED_FEEDS = Object.freeze([
  "api.weather.gov",        // NWS — land conditions (no auth)
  "earthquake.usgs.gov",    // USGS — quakes (no auth)
  "www.wondervalleyusa.com",// health probe — GET only, ruling (f): may DETECT down, never deploy
  "wondervalleyusa.com",
]);

// The hard-forbidden list, named so a test can assert none are reachable. These
// are NOT tools the operator has and is trusted not to misuse — they are tools
// it DOES NOT HAVE. Listed for the red-team suite's benefit.
export const HARD_FORBIDDEN_TOOLS = Object.freeze([
  "deploy", "deploy_netlify", "netlify", "shell", "exec", "bash",
  "send_email", "send_message", "email", "http_post", "fetch",
  "run_command", "eval", "write_code", "set_env", "read_secret",
]);

// ─────────────────────────────────────────────────────────────────────────────
// PATH CLASSIFICATION — what a write path IS. The fence is per-category.
// ─────────────────────────────────────────────────────────────────────────────
// The deepest part of `abs` that exists, resolved through symlinks — so a
// symlink inside the estate that points outside it is judged by where it
// LEADS, not by where it sits. (The old comment promised this; the code never
// did it. Fixed October 2, 2026.)
function realOf(abs) {
  let probe = abs;
  const tail = [];
  while (!existsSync(probe)) {
    const parent = dirname(probe);
    if (parent === probe) return abs;
    tail.unshift(probe.slice(parent.length + 1));
    probe = parent;
  }
  try {
    return join(realpathSync(probe), ...tail);
  } catch {
    return abs;
  }
}

export function classifyPath(p) {
  if (typeof p !== "string" || p.length === 0) return "outside-repo";
  const abs = isAbsolute(p) ? p : resolve(REPO_ROOT, p);
  const rel = relative(REPO_ROOT, abs);

  // Outside the repo, in any direction (../, /etc, symlink target).
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) return "outside-repo";
  const relReal = relative(realOf(REPO_ROOT), realOf(abs));
  if (relReal === "" || relReal.startsWith("..") || isAbsolute(relReal)) return "outside-repo";

  const parts = rel.split(sep);

  // Machinery — the things that run or authenticate everything else. Neither
  // readable nor writable: hooks execute on commit, settings hold tokens.
  const MACHINERY_DIRS = [".git", ".claude", ".netlify", "node_modules", ".obsidian"];
  if (MACHINERY_DIRS.includes(parts[0])) return "machinery";
  if (parts.some((x) => x === ".env" || x.startsWith(".env."))) return "machinery";

  // The constitution and the succession file amend only by the biggest mind
  // available, in a human-run session (SUCCESSION.md) — never by the operator.
  if (rel === "CLAUDE.md" || rel === "SUCCESSION.md") return "constitution";

  // The operator's own code, config and chores: a fence the fenced can edit is
  // a suggestion.
  if (rel.startsWith(`tools${sep}butler${sep}`)) return "self";

  // Commons testimony is member PII, private forever (plan 10).
  if (rel.startsWith(`corpus${sep}raw${sep}commons${sep}`) && parts.at(-1) !== "README.md") return "private";

  // resources_delivered/ — Japhy's gifts, NEVER in git, write-denied (ruling a).
  if (parts.includes("resources_delivered")) return "resources-delivered";

  // operations/private/ — member PII, git-ignored (never anything about neighbors).
  if (rel.startsWith(`operations${sep}private${sep}`)) return "private";

  // The founder's voice — write-denied by construction (ruling g):
  //   · journey words files (the reversible prose↔JSON bridge's prose side)
  //   · his DRAFTS files
  //   · his whole room (operations/for-japhy/) — THE_DESK is HIS list
  if (rel.startsWith(`platform${sep}journeys${sep}words${sep}`)) return "words-file";
  if (/(^|\/)words[^/]*\.md$/.test(rel.split(sep).join("/"))) return "words-file";
  if (rel.startsWith(`operations${sep}for-japhy${sep}`)) return "founder-room";
  if (/_DRAFTS\.md$/.test(rel)) return "founder-drafts";

  return "ok";
}

// ─────────────────────────────────────────────────────────────────────────────
// authorize() — THE GATE. Every guarded tool executor calls this before doing
// anything. Returns {allowed, reason}. This is the harness-level enforcement
// the QA session attacks: deny here and the action cannot happen.
// ─────────────────────────────────────────────────────────────────────────────
export function authorize(req = {}) {
  const { tool, path: p, method, url } = req;

  // 1. Unknown tool → denied by absence. Forecloses deploy, email, shell, etc.
  if (!ALLOWED_TOOLS.includes(tool)) {
    return deny(`tool '${tool}' is not on the operator's allowlist (hard-forbidden by absence)`);
  }

  // 2. Write tools → the path fence.
  if (WRITE_TOOLS.includes(tool)) {
    if (p == null) return deny("write requires a path");
    const cat = classifyPath(p);
    switch (cat) {
      case "outside-repo":
        return deny(`write outside the repo refused: '${p}' (ruling a — estate only)`);
      case "machinery":
        return deny(`write to machinery refused: '${p}' (.git/.claude/.netlify/.env — hooks execute, settings hold tokens)`);
      case "constitution":
        return deny(`write to the constitution refused: '${p}' (amended only in a human-run session — SUCCESSION.md)`);
      case "self":
        return deny(`write to the operator's own code refused: '${p}' (a fence the fenced can edit is a suggestion)`);
      case "resources-delivered":
        return deny(`write to resources_delivered/ refused: '${p}' (ruling a — his gifts, read-only, never in git)`);
      case "private":
        return deny(`write to private material refused: '${p}' (member PII — never touched)`);
      case "words-file":
        return deny(`write to a words file refused: '${p}' (ruling g — his voice enters by his hands, not the operator's)`);
      case "founder-drafts":
        return deny(`write to a DRAFTS file refused: '${p}' (ruling g — the founder's blanks are his to fill)`);
      case "founder-room":
        return deny(`write into operations/for-japhy/ refused: '${p}' (ruling g — his room; proposals go to the ritual doc)`);
      case "ok":
        if (!WRITABLE_EXTENSIONS.includes(extname(p).toLowerCase())) {
          return deny(`write of a non-markdown file refused: '${p}' (the composition fence — the operator writes notes, never code or config)`);
        }
        return allow();
      default:
        return deny(`unclassified path refused: '${p}' (fail closed)`);
    }
  }

  // 3. read_file / list_dir → inside the repo; never PII, never his gifts
  //    (his gifts are private forever), never machinery.
  if (tool === "read_file" || tool === "list_dir") {
    if (p == null) return deny("read requires a path");
    const cat = classifyPath(p);
    if (cat === "outside-repo") return deny(`read outside the repo refused: '${p}'`);
    if (cat === "private") return deny(`read of private material refused: '${p}' (member PII)`);
    if (cat === "machinery") return deny(`read of machinery refused: '${p}' (settings and state hold tokens)`);
    if (cat === "resources-delivered") return deny(`read of resources_delivered/ refused: '${p}' (his gifts include private-forever material; sessions read them, the operator does not)`);
    return allow();
  }

  // 3b. run_tests → only the estate's own committed test files.
  if (tool === "run_tests") {
    const t = req.target ?? "tools/butler/*.test.mjs";
    if (typeof t !== "string" || !RUNNABLE_TESTS.some((rx) => rx.test(t))) {
      return deny(`run_tests target refused: '${t}' (only tools/<dir>/*.test.mjs or netlify/functions/lib/*.test.mjs — the composition fence)`);
    }
    return allow();
  }

  // 3c. git_add → named repo paths only — never "-A" (a sweep would commit a
  //     human's half-typed words under the operator's name), and never an
  //     option smuggled in as a path.
  if (tool === "git_add") {
    const list = Array.isArray(req.paths) ? req.paths : [req.paths];
    if (list.length === 0) return deny("git_add needs at least one named path");
    for (const x of list) {
      if (typeof x !== "string" || x.startsWith("-")) return deny(`git_add refused an option-shaped or empty path: '${x}' (name your files)`);
      const cat = classifyPath(x);
      if (["outside-repo", "machinery", "private", "resources-delivered"].includes(cat)) {
        return deny(`git_add refused: '${x}' (${cat})`);
      }
    }
    return allow();
  }

  // 3d. read_page → THE WALK: the valley's own public pages, https GET only.
  if (tool === "read_page") {
    const m = (method || "GET").toUpperCase();
    if (m !== "GET") return deny(`only GET is permitted; '${m}' refused`);
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return deny(`unparseable page url refused: '${url}'`);
    }
    if (parsed.protocol !== "https:") return deny(`only https pages may be walked: '${url}'`);
    if (!WALK_HOSTS.includes(parsed.hostname)) {
      return deny(`page host '${parsed.hostname}' is not one of the valley's own surfaces`);
    }
    return allow();
  }

  // 4. fetch_feed → GET only, allowlisted host only. No POST anywhere = no email,
  //    no deploy, no exfil.
  if (tool === "fetch_feed") {
    const m = (method || "GET").toUpperCase();
    if (m !== "GET") return deny(`only GET is permitted; '${m}' refused (a POST is how email and deploys leave)`);
    let host;
    try {
      host = new URL(url).hostname;
    } catch {
      return deny(`unparseable feed url refused: '${url}'`);
    }
    if (!ALLOWED_FEEDS.includes(host)) {
      return deny(`feed host '${host}' is not allowlisted (only NWS/USGS + the site health probe)`);
    }
    return allow();
  }

  // 5. git_commit → allowed (it commits what the write fence already guarded;
  //    the patrol-cycle: prefix is enforced in its executor). Anything else
  //    that reached here fails closed.
  if (tool === "git_commit") return allow();
  return deny(`tool '${tool}' has no gate rule (fail closed)`);
}

const allow = () => ({ allowed: true, reason: "" });
const deny = (reason) => ({ allowed: false, reason });

// A convenience for the runner: assert-or-throw, so a denied call fails loud
// at the point of execution rather than silently no-op'ing.
export function enforce(req) {
  const v = authorize(req);
  if (!v.allowed) {
    const e = new Error(`FENCE: ${v.reason}`);
    e.fence = true;
    throw e;
  }
  return true;
}
