#!/bin/sh
# Post-deploy smoke: the deployed app must answer a real authenticated request
# before a deploy counts, and again on a schedule afterwards.
#
# Provenance: rpg_prep_tool, 2026-12-05. It caught a production 401 (an auth
# binding that is empty for one kind of Access app) and preceded the discovery
# that a whole-vault export exceeded the platform's CPU budget.
#
# Adapt the two placeholders: the credential source and the API route your app
# must serve. Keep the shape: deployed URL, real auth through the real boundary,
# payload checks rather than a status code alone.
set -eu

BASE_URL="${BASE_URL:?set BASE_URL to the deployed app}"

# Project-specific credential, for example an Access service token exported by
# CI secrets. Leave SMOKE_AUTH_FILE unset when the headers are already in the
# environment.
. "${SMOKE_AUTH_FILE:-/dev/null}"

fail() {
    echo "smoke FAILED: $1" >&2
    exit 1
}

get() {
    # shellcheck disable=SC2086  # SMOKE_AUTH_HEADERS is intentionally split
    curl -sS ${SMOKE_AUTH_HEADERS:-} "$1"
}

app="$(get "$BASE_URL/")" || fail "GET / did not complete"
case "$app" in
    *'<div id="root"></div>'*) ;;
    *) fail "GET / did not return the app shell" ;;
esac

# Replace with an API route that requires authentication.
api="$(get "$BASE_URL/api/health")" || fail "GET /api/health did not complete"
case "$api" in
    *'"ok"'*) ;;
    *) fail "GET /api/health is not authenticated (expected the health payload)" ;;
esac

echo "smoke OK: $BASE_URL serves the app and an authenticated API route"
