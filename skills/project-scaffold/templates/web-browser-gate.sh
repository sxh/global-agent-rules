#!/bin/bash
# The browser boot gate: build the client, then load the build in headless Chrome.
#
# Provenance: adopted from rpg_combat_tool (2026-12-05), where the built client had
# never booted in a browser because the jsdom suite runs in Node — where a Node-style
# `global` exists and the shell never mounts for real. This gate failed the day the
# app threw on Cognito's buffer shim, and the day the user pool was built before a
# deploy supplied credentials. It is a push-tier step, not a commit-tier suite: the
# build plus a browser is heavier than the inner loop, and the push tier is canonical.
#
# Configure with env vars when adopting:
#   BROWSER_GATE_WORKSPACE  npm workspace to build (default @rpg/web)
#   BROWSER_GATE_CONFIG     Playwright config (default playwright.config.ts)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

WORKSPACE="${BROWSER_GATE_WORKSPACE:-@rpg/web}"
CONFIG="${BROWSER_GATE_CONFIG:-playwright.config.ts}"

echo "Building ${WORKSPACE}"
npm run build --workspace "$WORKSPACE"

echo "Running the browser gate against the built client"
npx --no-install playwright test --config "$CONFIG"
