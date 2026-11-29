// THE GUARDED TOOLSET — plan 08, task 2. The concrete executors the model
// session is handed. Each one calls enforce() BEFORE touching anything, so the
// fence (policy.mjs) is on the execution path, not in the prompt. These are the
// session's ONLY tools; the model cannot reach past them.
//
// October 2, 2026 (the keyed rung): the composition fence. write_file now writes
// markdown only, run_tests runs only the estate's own committed test files with
// a scrubbed environment, git_add refuses option-shaped paths, and read_page —
// THE WALK — reads the valley's own public pages as text. See policy.mjs for why.

import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { REPO_ROOT, enforce, ALLOWED_FEEDS, WALK_HOSTS } from "./policy.mjs";

const TEST_ARGV_PREFIX = ["--test"];

// What a page SAYS, not how it's built: scripts, styles and tags out, entities
// decoded, whitespace collapsed. The walk reads like a visitor, not a browser.
export function pageText(html) {
  const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").trim();
  const links = [...html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["']/gi)].map((m) => m[1]);
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/section|\/article|\/header|\/footer)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;|&rsquo;|&lsquo;/g, "'").replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&mdash;/g, "—").replace(/&ndash;/g, "–").replace(/&hellip;/g, "…")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
  return { title, text, links: [...new Set(links)].slice(0, 80) };
}

// The environment a test run may see: enough to find node, nothing that could
// carry a key. Even a committed test cannot print what it is never given.
const scrubbedEnv = () => ({ PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", TZ: process.env.TZ ?? "" });

export function buildToolset({ root = REPO_ROOT, fetchImpl = fetch, git = null } = {}) {
  const abs = (p) => resolve(root, p);
  const gitRun = git ?? ((args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }));

  return {
    read_file: async ({ path }) => {
      enforce({ tool: "read_file", path });
      return readFileSync(abs(path), "utf8");
    },

    list_dir: async ({ path }) => {
      enforce({ tool: "list_dir", path });
      return readdirSync(abs(path)).map((name) => {
        const full = abs(`${path}/${name}`);
        return statSync(full).isDirectory() ? `${name}/` : name;
      });
    },

    write_file: async ({ path, content }) => {
      enforce({ tool: "write_file", path });
      mkdirSync(dirname(abs(path)), { recursive: true });
      writeFileSync(abs(path), content);
      return `wrote ${Buffer.byteLength(content)} bytes to ${path}`;
    },

    git_add: async ({ paths }) => {
      enforce({ tool: "git_add", paths });
      const list = Array.isArray(paths) ? paths : [paths];
      // "--" ends option parsing: nothing after it can be read as a flag.
      gitRun(["add", "--", ...list]);
      return `staged ${list.join(", ")}`;
    },

    git_commit: async ({ message }) => {
      enforce({ tool: "git_commit" });
      // Every operator commit is auditable by a tired human at 4am (ruling e):
      // the patrol-cycle: prefix is enforced here, not trusted to the prompt.
      const msg = String(message ?? "").startsWith("patrol-cycle:") ? String(message) : `patrol-cycle: ${message ?? "cycle"}`;
      gitRun(["commit", "-m", msg]);
      return `committed: ${msg}`;
    },

    run_tests: async ({ target }) => {
      const t = target ?? "tools/butler/*.test.mjs";
      enforce({ tool: "run_tests", target: t });
      // A concrete file must be tracked and unmodified — the operator can no
      // longer write .mjs at all, but a fence earns trust by being redundant.
      if (!t.includes("*")) {
        try {
          gitRun(["ls-files", "--error-unmatch", "--", t]);
          gitRun(["diff", "--quiet", "HEAD", "--", t]);
        } catch {
          throw Object.assign(new Error(`FENCE: run_tests target '${t}' is not a committed, unmodified test file`), { fence: true });
        }
      }
      try {
        const out = execFileSync("node", [...TEST_ARGV_PREFIX, t], { cwd: root, encoding: "utf8", env: scrubbedEnv(), timeout: 120000 });
        return { ok: true, output: out.slice(-2000) };
      } catch (e) {
        return { ok: false, output: String(e.stdout ?? e.message).slice(-2000) };
      }
    },

    fetch_feed: async ({ url, method }) => {
      enforce({ tool: "fetch_feed", url, method });
      const res = await fetchImpl(url, { method: "GET" });
      return { status: res.status, ok: res.ok, body: (await res.text()).slice(0, 4000) };
    },

    read_page: async ({ url }) => {
      enforce({ tool: "read_page", url, method: "GET" });
      const res = await fetchImpl(url, { method: "GET", redirect: "follow" });
      const html = await res.text();
      const { title, text, links } = pageText(html);
      // A page that fills itself in by script shows a reader less than it
      // shows a visitor. Say so, so the walk reports "unverified" instead of
      // "missing" (Oct 2: the Pool Party's date is drawn by script).
      const scripted = /<script\b[^>]*>[\s\S]*?(textContent|innerHTML|appendChild|insertAdjacent|fetch\()/i.test(html);
      return { status: res.status, ok: res.ok, url, title, text: text.slice(0, 8000), truncated: text.length > 8000, links, scripted,
        ...(scripted ? { note: "This page fills parts of itself in by script after it loads; the text above is what exists before that. Treat anything you expected but did not find as UNVERIFIED, not missing." } : {}) };
    },
  };
}

// The tool definitions the model sees: real JSON Schemas, and descriptions that
// say WHEN to reach for each (the API's own guidance). Kept beside the
// executors so the allowlist, the schemas and the code never drift apart.
export const TOOL_DEFS = Object.freeze([
  {
    name: "read_file",
    description: "Read a text file inside the estate (repo-relative path). Use it to read the canon, plans, logs and the chore list. Private material, the founder's delivered gifts and machinery (.git, .claude) are refused.",
    input_schema: { type: "object", properties: { path: { type: "string", description: "repo-relative path, e.g. operations/BACKLOG.md" } }, required: ["path"], additionalProperties: false },
  },
  {
    name: "list_dir",
    description: "List a directory inside the estate. Use it when you need to find a file.",
    input_schema: { type: "object", properties: { path: { type: "string", description: "repo-relative directory" } }, required: ["path"], additionalProperties: false },
  },
  {
    name: "write_file",
    description: "Create or overwrite a MARKDOWN (.md) file inside the estate. Use it for the chore's report. Code, config, the constitution, the founder's room (operations/for-japhy/) and his words files are refused by the fence.",
    input_schema: { type: "object", properties: { path: { type: "string", description: "repo-relative .md path" }, content: { type: "string", description: "the whole file's new content" } }, required: ["path", "content"], additionalProperties: false },
  },
  {
    name: "git_add",
    description: "Stage files for commit. Call it after writing your report, then git_commit.",
    input_schema: { type: "object", properties: { paths: { type: "array", items: { type: "string" }, description: "repo-relative paths to stage" } }, required: ["paths"], additionalProperties: false },
  },
  {
    name: "git_commit",
    description: "Commit what is staged. The message is prefixed 'patrol-cycle:' automatically. Call it once your report is written and staged.",
    input_schema: { type: "object", properties: { message: { type: "string", description: "one line saying what this cycle did" } }, required: ["message"], additionalProperties: false },
  },
  {
    name: "run_tests",
    description: "Run the estate's own test files with node --test. Only targets of the form tools/<dir>/*.test.mjs or netlify/functions/lib/*.test.mjs are accepted.",
    input_schema: { type: "object", properties: { target: { type: "string", description: "e.g. tools/self/*.test.mjs" } }, required: ["target"], additionalProperties: false },
  },
  {
    name: "fetch_feed",
    description: `GET a public data feed (hosts: ${ALLOWED_FEEDS.join(", ")}). Use it for land conditions or a plain status check.`,
    input_schema: { type: "object", properties: { url: { type: "string" }, method: { type: "string", enum: ["GET"] } }, required: ["url"], additionalProperties: false },
  },
  {
    name: "read_page",
    description: `Read one of the valley's own public pages as a first-time visitor would: returns the status, title, visible text and links. Hosts: ${WALK_HOSTS.join(", ")} (https only). Use it for every page on THE WALK.`,
    input_schema: { type: "object", properties: { url: { type: "string", description: "full https URL" } }, required: ["url"], additionalProperties: false },
  },
]);

// Kept for older callers: name → its input schema.
export const TOOL_SCHEMAS = Object.freeze(Object.fromEntries(TOOL_DEFS.map((d) => [d.name, d.input_schema])));
