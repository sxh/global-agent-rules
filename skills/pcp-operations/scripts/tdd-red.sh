#!/usr/bin/env bash
# Source: rpg_prep_tool scripts/tdd-red.sh (2026-12-24). Assumes a PCP project
# (.opencode/pcp/stack.json) with vitest test files.
# Record a TDD RED receipt: run the task's new or changed test files and, when
# they fail, write the failing output and exit code under .opencode/pcp/red/
# for the active task, keyed to the current base commit.
#
#   scripts/tdd-red.sh <test files...>
#
# A test and the code it tests written in one turn has no observed RED
# (docs/incidents.md, 2026-12-19; recurred 2026-12-23). The commit-time gate
# (scripts/check-red-receipt.sh) requires this receipt before an implementation
# change and its new tests can land together.
#
# Exit 0: a failing run was recorded. Exit 1: refused (the tests passed, bad
# arguments, or no active PCP task) and no receipt written.
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"

if [ "$#" -eq 0 ]; then
    echo "✖ tdd-red: name the test files to run, e.g. scripts/tdd-red.sh packages/web/src/api.test.ts" >&2
    exit 1
fi

# Normalise a leading ./ so the staged path and the receipt entry compare equal.
tests=()
for file in "$@"; do
    tests+=("${file#./}")
done

STACK=".opencode/pcp/stack.json"
task="$(
    STACK="$STACK" node -e '
        const fs = require("fs");
        try {
            const stack = JSON.parse(fs.readFileSync(process.env.STACK, "utf8"));
            if (typeof stack.active_task_id === "string") process.stdout.write(stack.active_task_id);
        } catch {}
    '
)"
if [ -z "$task" ]; then
    echo "✖ tdd-red: no active PCP task — open one before recording a RED." >&2
    exit 1
fi

base="$(git rev-parse HEAD 2>/dev/null || true)"
out="$(mktemp)"
trap 'rm -f "$out"' EXIT

set +e
npx --no-install vitest run "${tests[@]}" >"$out" 2>&1
status=$?
set -e
cat "$out"

if [ "$status" -eq 0 ]; then
    echo "✖ tdd-red: the tests passed — that is not a RED, so no receipt was written." >&2
    exit 1
fi

receipt=".opencode/pcp/red/${task}.json"
mkdir -p .opencode/pcp/red
node -e '
    const fs = require("fs");
    const [receipt, task, base, status, outPath, ...tests] = process.argv.slice(1);
    const output = fs.readFileSync(outPath, "utf8");
    const tail = output.length > 4000 ? output.slice(-4000) : output;
    fs.writeFileSync(
        receipt,
        `${JSON.stringify(
            { task, base, tests, exitCode: Number(status), recordedAt: new Date().toISOString(), output: tail },
            null,
            2,
        )}\n`,
    );
' "$receipt" "$task" "$base" "$status" "$out" "${tests[@]}"

echo "✔ tdd-red: recorded RED (exit $status) for $task in $receipt"
