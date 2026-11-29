// Tests for tools/release/redact_scan.mjs (and stage.mjs's refusals)
// run: node --test tools/release/redact_scan.test.mjs
//
// Every planted value below is assembled from pieces at run time, so this file
// itself scans clean when the estate goes public.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { scan, scanText, parseTerms, mask, format, toJSON, emailAllowed, excludedBy, ROOT } from "./redact_scan.mjs";
import { stage } from "./stage.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, "redact_scan.mjs");
const STAGE_CLI = join(HERE, "stage.mjs");

const AT = "@";
const PLANT = {
  email: "stranger.person" + AT + "mailbox-somewhere.org",
  name: "Zebulon" + " " + "Quixley",
  key: "sk-" + "ant-" + "api03-" + "A1b2C3d4E5f6G7h8I9j0",
  netlify: "nfp" + "_" + "Abc123Def456Ghi789Jkl012Mno345",
  home: "/Us" + "ers/" + "zebulonquixley" + "/Desktop/thing.md",
  linuxHome: "/ho" + "me/" + "zquixley" + "/notes",
  phone: "(760) " + "555" + "-0142",
  street: "4821 " + "Mesquite Springs " + "Road",
  hex: "9f8e7d6c5b4a39281706f5e4d3c2b1a0",
  spoken: "tumbleweed-" + "lantern",
};
const PUBLIC = ["butler", "japhy"].flatMap((u) => ["wondervalleyprojects.com", "wondervalleyusa.com"].map((d) => u + AT + d));

function fixture({ withTerms = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), "redact-"));
  mkdirSync(join(root, "docs/deep"), { recursive: true });
  mkdirSync(join(root, "src"), { recursive: true });
  mkdirSync(join(root, "corpus/raw"), { recursive: true });
  writeFileSync(join(root, "docs/a.md"), [
    "# a doc",
    `write to ${PUBLIC[0]} or ${PUBLIC[1]} — the public doors`,
    `a stranger wrote from ${PLANT.email} on a Tuesday`,
    `${PLANT.name} came to the field test, and so did ${PLANT.name.toUpperCase()}.`,
    `the parcel is APN 1234-567-08 at 12.3456789, -98.7654321, between Elm Ave and Oak Ave`,
    `call ${PLANT.phone} or visit ${PLANT.street}`,
  ].join("\n"));
  writeFileSync(join(root, "docs/deep/b.md"), `saved at ${PLANT.home} and ${PLANT.linuxHome}\nplaceholder /Users/<name>/x is fine\n`);
  writeFileSync(join(root, "src/fn.mjs"), [
    `const k = "${PLANT.key}";`,
    `const t = "${PLANT.netlify}";`,
    `const api_token = "${PLANT.hex}";`,
    `if (word !== "${PLANT.spoken}") return deny();`,
    "const fine = process.env.ANTHROPIC_API_KEY;",
    "const url = `/api/x?word=${encodeURIComponent(w)}`;",
  ].join("\n"));
  writeFileSync(join(root, "corpus/raw/scan.txt"), `behind the wall: ${PLANT.email}\n`);
  writeFileSync(join(root, "pixel.bin"), Buffer.from([0x89, 0x50, 0, 0, 1, 2, 3]));
  const terms = join(root, "terms.txt");
  if (withTerms) writeFileSync(terms, `# the private list\n${PLANT.name}\n\ncs:ZQ\n`);
  return { root, terms };
}

const cats = (hits) => hits.map((h) => h.category);
const of = (res, cat) => res.hits.filter((h) => h.category === cat);

test("planted email, name, key and home path are found, with file and line", () => {
  const { root, terms } = fixture();
  try {
    const res = scan({ root, termsFile: terms });
    assert.equal(res.source, "walk");
    assert.deepEqual(of(res, "email").map((h) => [h.file, h.line, h.match]), [
      ["corpus/raw/scan.txt", 1, PLANT.email],
      ["docs/a.md", 3, PLANT.email],
    ]);
    const names = of(res, "private-term");
    assert.equal(names.length, 2, "case-insensitive: both spellings");
    assert.ok(names.every((h) => h.file === "docs/a.md" && h.line === 4));
    const secrets = of(res, "secret");
    assert.deepEqual(secrets.map((h) => h.rule), ["anthropic-key", "netlify-token", "assigned-token", "literal-passphrase"]);
    assert.deepEqual(secrets.map((h) => h.match), [PLANT.key, PLANT.netlify, PLANT.hex, PLANT.spoken]);
    assert.deepEqual(of(res, "home-path").map((h) => h.match), [PLANT.home, PLANT.linuxHome]);
    assert.deepEqual(of(res, "phone").map((h) => h.match), [PLANT.phone]);
    assert.deepEqual(of(res, "address").map((h) => h.match), [PLANT.street]);
    assert.equal(res.skipped.binary, 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("the allowlist suppresses the public terms: both doors, the parcel, placeholders", () => {
  for (const e of PUBLIC) assert.ok(emailAllowed(e), e);
  assert.ok(emailAllowed("someone" + AT + "example.com"));
  assert.ok(!emailAllowed(PLANT.email));
  const text = [
    `write to ${PUBLIC.join(", ")}`,
    "Japhy owns APN 1234-567-08/09-0000 at 12.3456789, -98.7654321, between Elm Ave and Oak Ave near Pine Dr.",
    "paths like /Users/<name>/Desktop and /home/$USER are placeholders; so is ?word=<word>",
    "the patrol ran 2026-10-02 and deploy 6aa00000 holds; logo" + AT + "2x.png is a file",
  ].join("\n");
  assert.deepEqual(scanText(text, "x.md", { terms: parseTerms(PLANT.name) }), []);
});

test("--public-only skips the paths that never enter the public form", () => {
  const { root, terms } = fixture();
  try {
    const res = scan({ root, termsFile: terms, publicOnly: true });
    assert.equal(res.skipped.excluded, 2, "the raw file and the terms file itself");
    assert.ok(res.hits.every((h) => !h.file.startsWith("corpus/raw/")));
    assert.equal(excludedBy("operations/offerings-digest/INDEX.md"), null);
    assert.equal(excludedBy("corpus/rawhide.md"), null);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("the scanner runs with no private-terms file, and says so", () => {
  const { root } = fixture({ withTerms: false });
  try {
    const res = scan({ root, termsFile: join(root, "no-such-terms.txt") });
    assert.equal(res.termsLoaded, false);
    assert.equal(of(res, "private-term").length, 0);
    assert.ok(of(res, "email").length > 0, "the other categories still run");
    assert.match(format(res), /NO FILE/);
    const cli = spawnSync(process.execPath, [CLI, "--root", root, "--terms", join(root, "nope.txt")], { encoding: "utf8" });
    assert.equal(cli.status, 1);
    assert.match(cli.stdout, /NO FILE/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("output is deterministic, and masked unless --reveal", () => {
  const { root, terms } = fixture();
  try {
    const run = (...extra) => spawnSync(process.execPath, [CLI, "--root", root, "--terms", terms, ...extra], { encoding: "utf8" });
    const a = run(), b = run();
    assert.equal(a.status, 1);
    assert.equal(a.stdout, b.stdout);
    assert.equal(run("--json").stdout, run("--json").stdout);
    for (const v of Object.values(PLANT)) {
      assert.ok(!a.stdout.includes(v), "the masked report must not carry a planted value");
      assert.ok(!a.stdout.toLowerCase().includes(v.toLowerCase().slice(0, 6)), "nor its first six characters");
    }
    assert.ok(a.stdout.includes(mask(PLANT.email)));
    assert.ok(!a.stdout.includes(root), "nor the scanned root's absolute path");
    const j = JSON.parse(run("--json").stdout);
    assert.ok(j.hits.every((h) => h.match.endsWith("***") && h.match.length === 5));
    assert.equal(j.total, j.hits.length);
    assert.equal(j.totals.email, 2);
    const r = run("--reveal");
    assert.ok(r.stdout.includes(PLANT.email) && r.stdout.includes(PLANT.key));
    assert.ok(JSON.parse(run("--json", "--reveal").stdout).hits.some((h) => h.match === PLANT.home));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a private term in a file's own name is a hit at line 0, binary or not", () => {
  const root = mkdtempSync(join(tmpdir(), "redact-path-"));
  try {
    const terms = join(root, "..", `terms-${process.pid}.txt`);
    writeFileSync(terms, PLANT.name.split(" ")[1] + "\n");
    try {
      writeFileSync(join(root, `${PLANT.name.split(" ")[1].toUpperCase()}_FOLLOWUP.md`), "# nothing private inside\n");
      const res = scan({ root, termsFile: terms });
      assert.deepEqual(res.hits.map((h) => [h.line, h.category, h.rule]), [[0, "private-term", "term-in-path"]]);
    } finally { rmSync(terms, { force: true }); }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a clean tree exits 0", () => {
  const root = mkdtempSync(join(tmpdir(), "redact-clean-"));
  try {
    writeFileSync(join(root, "README.md"), `# hello\nwrite to ${PUBLIC[0]}\n`);
    const cli = spawnSync(process.execPath, [CLI, "--root", root, "--terms", join(root, "none.txt")], { encoding: "utf8" });
    assert.equal(cli.status, 0);
    assert.match(cli.stdout, /zero unallowlisted hits/);
    assert.equal(spawnSync(process.execPath, [CLI, "--bogus"], { encoding: "utf8" }).status, 2);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("terms: comments, blanks, duplicates, whole-word-ish, cs: prefix", () => {
  const terms = parseTerms("# c\n\nZed\nzed\ncs:QX\nAsk  Zog\n");
  assert.deepEqual(terms, [{ term: "Zed", cs: false }, { term: "QX", cs: true }, { term: "Ask  Zog", cs: false }]);
  const hits = scanText("Zed and ZED came; dazed and Zedekiah did not. QX yes, qx no. ask\tzog, please.", "x.md", { terms });
  assert.deepEqual(hits.map((h) => h.match), ["Zed", "ZED", "QX", "ask\tzog"]);
  assert.deepEqual(cats(hits), ["private-term", "private-term", "private-term", "private-term"]);
});

test("this tool's own tracked files scan clean, and private-terms.txt is git-ignored", () => {
  for (const f of ["redact_scan.mjs", "redact_scan.test.mjs", "stage.mjs", "README.md"]) {
    const abs = join(HERE, f);
    if (!existsSync(abs)) continue;
    assert.deepEqual(scanText(readFileSync(abs, "utf8"), `tools/release/${f}`), [], f);
  }
  const r = spawnSync("git", ["-C", ROOT, "check-ignore", "-q", "tools/release/private-terms.txt"]);
  // 128 = not a git repository (a freshly staged public copy, before its first commit)
  if (r.status !== 128) assert.equal(r.status, 0, "tools/release/private-terms.txt must be git-ignored");
  assert.equal(excludedBy("tools/release/private-terms.txt"), "tools/release/private-terms.txt");
});

test("stage.mjs refuses an --out inside the repo, a missing --out, and a non-empty dir", () => {
  assert.throws(() => stage({ out: join(ROOT, "operations/private/staged") }), /inside the repo/);
  assert.throws(() => stage({}), /--out/);
  const dir = mkdtempSync(join(tmpdir(), "stage-full-"));
  try {
    writeFileSync(join(dir, "keep.txt"), "x");
    assert.throws(() => stage({ out: dir }), /not empty/);
    const cli = spawnSync(process.execPath, [STAGE_CLI, "--out", dir], { encoding: "utf8" });
    assert.equal(cli.status, 2);
    assert.ok(existsSync(join(dir, "keep.txt")));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
