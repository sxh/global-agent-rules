#!/bin/bash
# Promoted from rpg_combat_tool on 2026-11-29. Generic: it names no project path
# and every step is a `quality-checks` subcommand or a formatter, so a project on
# that engine adopts it as-is. The message file is the only argument.
#
# The cheap checks first, in the order the commit hook judges them.
#
# The commit tier runs the same checks but only after it has spent minutes on
# formatting, the structural scan, the analyzer and the suites — and it refuses
# on things a two-second look would have caught: a new source with no test, a
# message with no PCP trailer, a token in the message, a file formatted after it
# was staged, a lint warning over the baseline, a changed line with no test
# covering it. Running them here means the expensive hook runs once, on a change
# that can pass.
#
# Usage: scripts/commit-ready.sh <commit-message-file>
#
# The message file is required and is never the stale .git/COMMIT_EDITMSG: git
# has not written that for `git commit -F` yet, and reading the previous commit's
# message is exactly the bug the commit-msg gate exists to avoid.
#
# Every step is a command the hook itself runs, so this script cannot invent a
# check the gate does not enforce nor vouch for one it skips.
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"

MESSAGE="${1:-}"
if [ -z "$MESSAGE" ] || [ ! -f "$MESSAGE" ]; then
    cat >&2 <<'EOF'
✖ commit-ready: name the commit message file.

    scripts/commit-ready.sh <message-file>

The message checks (the PCP trailer and the credential scan) run against the
file `git commit -F` will be given, so write it first and pass it here.
EOF
    exit 2
fi

QC=(npx --no-install quality-checks)

status_of() {
    # The first failure stops the run: a fixed later step is wasted work and a
    # red one sends the reader to the wrong cause.
    local name="$1"
    shift

    printf '▶ %s\n' "$name"
    if ! "$@"; then
        printf '\n✖ commit-ready: %s failed — the commit hook runs the same check, so the commit would be refused.\n' "$name" >&2
        exit 1
    fi
}

# The staged set, minus deletions: a deleted file has no content to check.
staged_files() {
    git diff --cached --name-only --diff-filter=ACMR
}

check_format() {
    local -a prettier=() dart=()
    local file

    while IFS= read -r file; do
        case "$file" in
            *.ts | *.tsx | *.js | *.mjs | *.cjs | *.json) prettier+=("$file") ;;
            packages/*/lib/*.dart) dart+=("$file") ;;
        esac
    done < <(staged_files)

    if [ "${#prettier[@]}" -gt 0 ]; then
        npx --no-install prettier --check "${prettier[@]}" || return 1
    fi
    if [ "${#dart[@]}" -gt 0 ]; then
        dart format --output=none --set-exit-if-changed "${dart[@]}" || return 1
    fi
}

status_of "new source has its test" "${QC[@]}" new-source
status_of "commit message" "${QC[@]}" tier message "$MESSAGE"
status_of "staged files are formatted" check_format
status_of "lint ratchet" npm run lint
status_of "changed lines are covered" "${QC[@]}" coverage changed-lines

printf '\n✔ commit-ready: every check the hook would fail on has passed.\n'
