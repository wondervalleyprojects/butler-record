// THE KEY — plan 08, the keyed rung (October 2, 2026: "Does the operator get
// keyed? I think yeah... Go for it, bro." — response-067).
//
// The constitution: the API key LIVES only in the Netlify env vault, never in a
// file, never echoed. This module keeps that true. It resolves a key at run
// time, into memory, from the sources the founder's config names, in order:
//
//   env            ANTHROPIC_API_KEY / BUTLER_OPERATOR_KEY, if a scheduler set one
//   keychain       a macOS Keychain item (service "butler-operator-anthropic"),
//                  if he ever gives the operator a key of its own
//   netlify-vault  the Resident's own key, read at run time — the key never leaves the vault for a file
//
// Nothing here writes the key anywhere, logs it, or returns it inside a message.
// Callers get {key, source}; only `source` may ever be printed. The operator
// hands the key to the runner as an argument — never to process.env — so no
// child process (a test run, git) can inherit it.

import { execFileSync } from "node:child_process";

export const KEYCHAIN_SERVICE = "butler-operator-anthropic";
const SITE_ID = "[site id]";
const KEY_SHAPE = /^sk-ant-[A-Za-z0-9_-]{20,}$/;

export const looksLikeKey = (s) => typeof s === "string" && KEY_SHAPE.test(s.trim());

const defaultExec = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 180000, ...opts });

const SOURCES = {
  env: ({ env }) => {
    for (const name of ["ANTHROPIC_API_KEY", "BUTLER_OPERATOR_KEY"]) {
      if (looksLikeKey(env[name])) return env[name].trim();
    }
    return null;
  },
  keychain: ({ exec }) => {
    try {
      const out = exec("security", ["find-generic-password", "-s", KEYCHAIN_SERVICE, "-w"]);
      return looksLikeKey(out) ? out.trim() : null;
    } catch {
      return null; // no item, a locked keychain, or not a Mac — all mean "not here"
    }
  },
  "netlify-vault": ({ exec, root }) => {
    try {
      const out = exec("npx", ["--yes", "netlify-cli", "env:get", "ANTHROPIC_API_KEY", "--context", "production", "--site", SITE_ID, "--json"], { cwd: root });
      const start = out.indexOf("{");
      if (start < 0) return null;
      const value = JSON.parse(out.slice(start)).ANTHROPIC_API_KEY;
      return looksLikeKey(value) ? value.trim() : null;
    } catch {
      return null; // CLI absent, logged out, offline, or the value is unavailable
    }
  },
};

export function resolveKey({ sources = ["env", "keychain", "netlify-vault"], env = process.env, exec = defaultExec, root = process.cwd() } = {}) {
  const tried = [];
  for (const name of sources) {
    const fn = SOURCES[name];
    if (!fn) {
      tried.push(`${name} (unknown source, skipped)`);
      continue;
    }
    const key = fn({ env, exec, root });
    if (key) return { key, source: name, tried };
    tried.push(name);
  }
  return { key: null, source: null, tried };
}
