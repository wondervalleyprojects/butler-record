# tools/release — the redaction scanner and the staging script (plan 12)

- [redact_scan.mjs](redact_scan.mjs) reads every tracked file and REPORTS emails off the allowlist, private terms, key- and passphrase-shaped secrets, phone numbers, absolute home paths and street addresses. It never edits. Matches print masked (first two characters + `***`) unless `--reveal`. Exit 0 = zero hits.
- `private-terms.txt` is the private list (git-ignored, never staged): one term per line, `#` comments, case-insensitive whole-word match, `cs:` prefix for a case-sensitive term. The scanner runs without it and says so. Seeds: `operations/private/release-seed-terms.md` and the skeleton's redaction table.
- [stage.mjs](stage.mjs) copies every tracked file except the paths that never go public into a scratch directory outside the repo. No `.git`, no push, no network.
- [redact_scan.test.mjs](redact_scan.test.mjs) holds the fixtures.

```
node --test tools/release/redact_scan.test.mjs
node tools/release/redact_scan.mjs --public-only            # the estate, minus the private paths
node tools/release/stage.mjs --out <dir-outside-the-repo>   # build the public form
node tools/release/redact_scan.mjs --root <dir> --reveal > operations/private/release-scan-<date>.md
```

A revealed report is private: write it only under `operations/private/`. A scanner cannot find a passage that inventories private material in plain words — plan 12's LOG (2026-10-02) lists those for a human read.
