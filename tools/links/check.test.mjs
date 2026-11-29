// Tests for tools/links/check.mjs — run: node --test tools/links/check.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { blankCode, findOpenTags, findLinks, checkText, checkFiles } from "./check.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, "check.mjs");

// The exact sentence that hid every link below line 900 of the ritual doc from
// July 6 to October 2, 2026 — and the escaped form that fixed it.
const LINE_900 = "the system cannot rely on proprietary XML tags or vendor-specific citation formats (such as Anthropic's <system-reminder> or OpenAI's <oai-mem-citation>). The interface must rely on standard, universally parseable Markdown schemas.";
const LINE_900_FIXED = "the system cannot rely on proprietary XML tags or vendor-specific citation formats (such as Anthropic's \\<system-reminder> or OpenAI's \\<oai-mem-citation>). The interface must rely on standard, universally parseable Markdown schemas.";

function vault() {
  const root = mkdtempSync(join(tmpdir(), "links-"));
  mkdirSync(join(root, "operations/for-japhy"), { recursive: true });
  writeFileSync(join(root, "operations/for-japhy/THE_PARK_MAP.md"), "# the map\n");
  writeFileSync(join(root, "operations/for-japhy/THE SPACED NAME.md"), "# spaced\n");
  return root;
}

test("the July 6 line is caught: two raw tags, never closed, both errors", () => {
  const tags = findOpenTags(LINE_900);
  assert.deepEqual(tags.map((t) => t.name), ["system-reminder", "oai-mem-citation"]);
  const issues = checkText(`intro\n\n${LINE_900}\n\nmore [a link](x.md)\n`, "/v/doc.md", { root: "/v" });
  const tagErrors = issues.filter((i) => i.kind === "TAG" && i.level === "error");
  assert.equal(tagErrors.length, 2);
  assert.equal(tagErrors[0].line, 3);
});

test("the escaped fix passes: \\<tag> reads as text", () => {
  assert.deepEqual(findOpenTags(LINE_900_FIXED), []);
});

test("tags inside backticks, void elements, self-closing and same-line pairs pass", () => {
  assert.deepEqual(findOpenTags("the path `operations/walks/<date>.md` is fine"), []);
  assert.deepEqual(findOpenTags("a line<br>break and <hr> and <img src=x>"), []);
  assert.deepEqual(findOpenTags("an `<erase .../>` marker and <erase name=x/>"), []);
  assert.deepEqual(findOpenTags("some <span>closed</span> html"), []);
});

test("autolinks, emails, comparisons with no letter after < are not tags", () => {
  assert.deepEqual(findOpenTags("see <https://wondervalleyusa.com> or <japhy@example.com>"), []);
  assert.deepEqual(findOpenTags("a <= b, x < 3, <-> arrows"), []);
});

test("a prose comparison like a<b at a line end IS a tag to the editor", () => {
  assert.equal(findOpenTags("if a<b then").length, 1);
});

test("a tag closed later in the file is a warning that names the range", () => {
  const issues = checkText("<details>\nhidden\n</details>\n", "/v/d.md", { root: "/v" });
  const t = issues.find((i) => i.kind === "TAG");
  assert.equal(t.level, "warn");
  assert.match(t.msg, /until line 3/);
});

test("blankCode keeps positions and blanks only real code spans", () => {
  const s = "a `x` b ``y ` z`` c";
  const b = blankCode(s);
  assert.equal(b.length, s.length);
  assert.ok(!b.includes("x") && !b.includes("y") && !b.includes("z"));
  assert.ok(b.includes("a") && b.includes("b") && b.includes("c"));
  // an unmatched backtick leaves the rest of the line alone
  assert.equal(blankCode("a ` b"), "a ` b");
});

test("links: parenthesized, bolded and section-signed links all parse", () => {
  const ls = findLinks("the sign ([THE_PARK_MAP](for-japhy/THE_PARK_MAP.md)) and **[THE_ARRIVALS §2](for-japhy/THE_ARRIVALS.md)**");
  assert.deepEqual(ls.map((l) => l.dest), ["for-japhy/THE_PARK_MAP.md", "for-japhy/THE_ARRIVALS.md"]);
});

test("links inside code are ignored", () => {
  assert.deepEqual(findLinks("`[not](a-link.md)`"), []);
});

test("resolution is from the linking file's own folder", () => {
  const root = vault();
  try {
    const file = join(root, "operations/CLOSING_RITUAL.md");
    const ok = checkText("[map](for-japhy/THE_PARK_MAP.md)\n", file, { root });
    assert.deepEqual(ok.filter((i) => i.level === "error"), []);
    const bad = checkText("[map](operations/for-japhy/THE_PARK_MAP.md)\n", file, { root });
    assert.equal(bad[0].kind, "BROKEN");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("spaces: raw space is not a link; %20 and <angle brackets> resolve", () => {
  const root = vault();
  try {
    const file = join(root, "operations/for-japhy/README.md");
    const raw = checkText("[x](THE SPACED NAME.md)\n", file, { root });
    assert.equal(raw[0].kind, "SPACE");
    const enc = checkText("[x](THE%20SPACED%20NAME.md) and [y](<THE SPACED NAME.md>)\n", file, { root });
    assert.deepEqual(enc.filter((i) => i.level === "error"), []);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a link title after the path is not mistaken for a space", () => {
  const root = vault();
  try {
    const file = join(root, "operations/for-japhy/README.md");
    const issues = checkText('[x](THE_PARK_MAP.md "the map")\n', file, { root });
    assert.deepEqual(issues.filter((i) => i.level === "error"), []);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("anchors, external URLs and same-doc anchors are not checked as files", () => {
  const issues = checkText("[a](#top) [b](https://x.com/y) [c](mailto:j@x.com) [d](obsidian://open?vault=Butler)\n", "/v/d.md", { root: "/v" });
  assert.deepEqual(issues, []);
});

test("unclosed fences, %% comments and <!-- comments are errors; closed ones pass", () => {
  const kinds = (t) => checkText(t, "/v/d.md", { root: "/v" }).filter((i) => i.level === "error").map((i) => i.kind);
  assert.deepEqual(kinds("```\ncode\n"), ["FENCE"]);
  assert.deepEqual(kinds("```\ncode\n```\n"), []);
  assert.deepEqual(kinds("a %%hidden\nstill\n"), ["COMMENT"]);
  assert.deepEqual(kinds("a %%hidden%% b\n"), []);
  assert.deepEqual(kinds("<!-- open\nstill\n"), ["COMMENT"]);
  assert.deepEqual(kinds("<!-- closed -->\n"), []);
});

test("nothing inside a fenced block is checked", () => {
  const issues = checkText("```\n<system-reminder> [x](nope.md)\n```\n", "/v/d.md", { root: "/v" });
  assert.deepEqual(issues, []);
});

test("an odd backtick count in a paragraph is a warning, not an error", () => {
  const issues = checkText("one ` stray\ntick here\n", "/v/d.md", { root: "/v" });
  assert.equal(issues.length, 1);
  assert.equal(issues[0].kind, "TICKS");
  assert.equal(issues[0].level, "warn");
});

test("a backslash inside a code span is literal, so `<>\"\\` is a whole span", () => {
  const issues = checkText('strips `<>"\\` and keeps `x`\n', "/v/d.md", { root: "/v" });
  assert.deepEqual(issues, []);
});

test("a code span may wrap across two lines of one paragraph", () => {
  const issues = checkText("an inline `code\nspan` that wraps\n", "/v/d.md", { root: "/v" });
  assert.deepEqual(issues, []);
});

test("checkFiles reports a missing file instead of skipping it", () => {
  const issues = checkFiles(["/definitely/not/here.md"]);
  assert.equal(issues[0].kind, "MISSING");
});

test("CLI, as a real process: exit 1 on the July 6 doc, exit 0 once escaped", () => {
  const root = vault();
  try {
    const doc = join(root, "operations/CLOSING_RITUAL.md");
    writeFileSync(doc, `# ritual\n\n${LINE_900}\n\n[map](for-japhy/THE_PARK_MAP.md)\n`);
    const bad = spawnSync(process.execPath, [CLI, doc], { encoding: "utf8" });
    assert.equal(bad.status, 1, bad.stdout + bad.stderr);
    assert.match(bad.stdout, /TAG/);
    writeFileSync(doc, `# ritual\n\n${LINE_900_FIXED}\n\n[map](for-japhy/THE_PARK_MAP.md)\n`);
    const good = spawnSync(process.execPath, [CLI, doc], { encoding: "utf8" });
    assert.equal(good.status, 0, good.stdout + good.stderr);
    assert.match(good.stdout, /0 errors/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
