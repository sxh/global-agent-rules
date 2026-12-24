#!/usr/bin/env bash
# Source: rpg_prep_tool scripts/check-red-receipt.sh (2026-12-24). Assumes
# packages/|scripts/|hooks/ code paths and .opencode/pcp/red/ receipts.
# Commit-time TDD RED receipt gate.
#
# When a commit changes tests and implementation together, the staged test
# files must have a recorded failing run for the current base commit: a test
# and the code it tests written in one turn has no observed RED
# (docs/incidents.md, 2026-12-19; recurred 2026-12-23).
#
# A receipt is written by scripts/tdd-red.sh when the tests fail. It is valid
# for a commit when its base is HEAD (the commit being made's parent), its exit
# code is non-zero, and it names every staged test file.
#
# Run from the commit-msg hook (gate.config.json message tier), which appends
# the message path as an argument; this check ignores it.
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"

staged="$(git diff --cached --name-only --diff-filter=ACMR || true)"
if [ -z "$staged" ]; then
    exit 0
fi

is_test() { printf '%s' "$1" | grep -Eq '\.(test|spec)\.(ts|tsx|js|mjs|cjs)$'; }
is_code() {
    case "$1" in
        hooks/*) return 0 ;;
    esac
    printf '%s' "$1" | grep -Eq '^(packages/|scripts/).*\.(ts|tsx|js|mjs|cjs|sh)$'
}

tests=()
impl=0
while IFS= read -r file; do
    [ -z "$file" ] && continue
    if is_test "$file"; then
        tests+=("$file")
    elif is_code "$file"; then
        impl=1
    fi
done <<< "$staged"

# Only a commit that changes tests and implementation together needs a RED.
if [ "${#tests[@]}" -eq 0 ] || [ "$impl" -eq 0 ]; then
    exit 0
fi

base="$(git rev-parse HEAD 2>/dev/null || true)"
if BASE="$base" TESTS="$(printf '%s\n' "${tests[@]}")" ROOT="$ROOT" node -e '
    const fs = require("fs");
    const path = require("path");
    const root = process.env.ROOT;
    const base = process.env.BASE;
    const tests = process.env.TESTS.split("\n").filter(Boolean);
    const dir = path.join(root, ".opencode", "pcp", "red");
    let files = [];
    try {
        files = fs.readdirSync(dir).filter((file) => file.endsWith(".json"));
    } catch {}
    for (const file of files) {
        let receipt;
        try {
            receipt = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
        } catch {
            continue;
        }
        if (receipt === null || typeof receipt !== "object") continue;
        if (receipt.base !== base) continue;
        if (typeof receipt.exitCode !== "number" || receipt.exitCode === 0) continue;
        if (!Array.isArray(receipt.tests)) continue;
        if (tests.every((test) => receipt.tests.includes(test))) process.exit(0);
    }
    process.exit(1);
'; then
    exit 0
fi

cat <<EOF >&2
✖ commit-msg: implementation and tests change together with no observed RED.

Record the failing run before the implementation made it pass:

    scripts/tdd-red.sh ${tests[*]}

The receipt must be for the current base commit (${base:-no HEAD}) and name
every staged test file.
EOF
exit 1
