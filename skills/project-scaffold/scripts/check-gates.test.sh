#!/bin/bash
# Full regression for check-gates.sh — no `set -e`: the checker is supposed to exit 1 on gaps.
S="$HOME/.config/opencode/skills/project-scaffold/scripts/check-gates.sh"
FAILED=0
run() { # label, dir, expected-exit
  out=$(bash "$S" "$2" 2>&1); code=$?
  verdict=$(printf '%s\n' "$out" | tail -1)
  if [ "$code" = "$3" ]; then mark="PASS"; else mark="FAIL"; FAILED=1; fi
  printf '[%s] %-28s exit=%s (want %s)\n        %s\n' "$mark" "$1" "$code" "$3" "$verdict"
  printf '%s\n' "$out" | sed -n '/^  GATE/,/^$/p' | sed 's/^/        /'
  echo
}

# --- A: conforming app -------------------------------------------------------
A=/tmp/gc-a; rm -rf $A; mkdir -p $A/hooks $A/.github/workflows; cd $A; git init -q
cat > hooks/pre-commit <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
npm run format:check
npm run lint
npm run type-check
npm test
npm run test:integration
npm run coverage
npm run build
npm run smoke
EOF
cat > package.json <<'EOF'
{"name":"a","scripts":{"dev":"vite","format:check":"prettier --check .","lint":"eslint .","type-check":"tsc --noEmit","test":"vitest run","test:integration":"vitest run --config vitest.integration.config.ts","coverage":"vitest run --coverage","build":"vite build","smoke":"node smoke.mjs"}}
EOF
echo 'export default { test: { coverage: { thresholds: { lines: 95 } } } }' > vitest.config.ts
printf 'name: gate\non: [push]\njobs:\n  g:\n    steps:\n      - run: npm run lint\n      - run: npm run coverage\n      - run: npm run build\n' > .github/workflows/gate.yml
printf '#!/usr/bin/env bash\necho dev\n' > start.sh; chmod +x start.sh
run "A conforming app" "$A" 0

# --- R: the browser boot gate is recognised once adopted --------------------
# A jsdom suite runs in Node, where a Node-style `global` exists and the shell never
# mounts; a project that ships the wrapper template must run it in its push tier.
R=/tmp/gc-r; rm -rf $R; cp -R "$A" "$R"; cd "$R"; mkdir -p e2e scripts
printf 'export default { testDir: "./e2e" };\n' > playwright.config.ts
printf 'import { test } from "@playwright/test";\ntest("boots", async ({ page }) => { await page.goto("/"); });\n' > e2e/boot.spec.ts
printf '#!/usr/bin/env bash\nnpx --no-install playwright test --config playwright.config.ts\n' > scripts/run-web-browser.sh
chmod +x scripts/run-web-browser.sh
printf '#!/usr/bin/env bash\n./scripts/run-web-browser.sh\n' > hooks/pre-push
run "R browser gate adopted" "$R" 0

# The wrapper without the invocation is a gap, not N/A: the project adopted the gate's shape
# but nothing runs it.
printf '#!/usr/bin/env bash\necho no gate\n' > hooks/pre-push
run "R browser wrapper without the gate" "$R" 1

# --- N/O: the promoted suite runner carries the git-environment strip ---------
# `git commit` exports GIT_DIR/GIT_INDEX_FILE, so a fixture that `git init`s a temp repo commits
# to THIS one (2026-11-24). A project that adopted the suite-runner template must be recognised
# for stripping them, and one that runs a runner without the strip is a gap — not N/A.
N=/tmp/gc-n; rm -rf $N; cp -R "$A" "$N"; cd "$N"; mkdir -p scripts
printf 'const GIT_ENV_KEYS = ["GIT_DIR", "GIT_INDEX_FILE"];\nexport const strip = (env) => env;\n' > scripts/run-suite.ts
run "N runner strips the hook env" "$N" 0

O=/tmp/gc-o; rm -rf $O; cp -R "$A" "$O"; cd "$O"; mkdir -p scripts
printf 'export const main = () => 0;\n' > scripts/run-suite.ts
run "O runner without the strip" "$O" 1

# --- P: the dead-code gate is recognised, and a stubbed one is not a gate ----
# A project that adopted the unused-member checker must read as having a gate; one whose
# `dead-code` script only echoes must not (B614).
P=/tmp/gc-p; rm -rf $P; cp -R "$A" "$P"; cd "$P"; mkdir -p scripts
printf 'const main = () => 0;\nexport default main;\n' > scripts/check-dead-code.ts
node -e 'const fs=require("fs");const p=JSON.parse(fs.readFileSync("package.json"));p.scripts["dead-code"]="tsx scripts/check-dead-code.ts";fs.writeFileSync("package.json",JSON.stringify(p,null,2))'
printf 'npm run dead-code\n' >> hooks/pre-commit
run "P dead-code adopted" "$P" 0
node -e 'const fs=require("fs");const p=JSON.parse(fs.readFileSync("package.json"));p.scripts["dead-code"]="echo NO_DEAD_CODE";fs.writeFileSync("package.json",JSON.stringify(p,null,2))'
run "P stubbed dead-code" "$P" 1

# --- Q: the promoted engine puts the gate in gate.config.json ---------------
# On `sxh-quality-checks` the hooks are three-line shims and every command lives in
# gate.config.json. Reading only the hook chain reports every gate ABSENT, which is how a
# project following the promoted shape gets told it has no gate at all (B614).
Q=/tmp/gc-q; rm -rf $Q; mkdir -p $Q/hooks $Q/.github/workflows; cd $Q; git init -q
printf '#!/bin/sh\nexec npx --no-install quality-checks tier commit\n' > hooks/pre-commit
printf '#!/bin/sh\nexec npx --no-install quality-checks tier push\n' > hooks/pre-push
cat > package.json <<'EOF'
{"name":"q","scripts":{"dev":"vite","format:check":"prettier --check .","lint":"eslint .","type-check":"tsc --noEmit","test":"vitest run","test:integration":"vitest run --config vitest.integration.config.ts","coverage":"vitest run --coverage","build":"vite build","smoke":"node smoke.mjs","dead-code":"tsx scripts/check-dead-code.ts"}}
EOF
cat > gate.config.json <<'EOF'
{
  "tiers": {
    "commit": {
      "steps": [
        { "run": ["npm", "run", "format:check"] },
        { "run": ["npm", "run", "lint"] },
        { "run": ["npm", "run", "type-check"] },
        { "run": ["npm", "run", "dead-code"] },
        { "suites": {} }
      ]
    },
    "push": [
      { "run": ["npm", "run", "test"] },
      { "run": ["npm", "run", "coverage"] },
      { "run": ["npm", "run", "test:integration"] },
      { "run": ["npm", "run", "build"] },
      { "run": ["npm", "run", "smoke"] }
    ]
  }
}
EOF
echo 'export default { test: { coverage: { thresholds: { lines: 95 } } } }' > vitest.config.ts
printf 'name: gate\non: [push]\njobs:\n  g:\n    steps:\n      - run: npm run lint\n      - run: npm run coverage\n      - run: npm run build\n' > .github/workflows/gate.yml
printf '#!/usr/bin/env bash\necho dev\n' > start.sh; chmod +x start.sh
run "Q gate.config.json shape" "$Q" 0

# --- B: stubbed + commented --------------------------------------------------
cd $A
node -e 'const fs=require("fs");const p=JSON.parse(fs.readFileSync("package.json"));p.scripts["type-check"]="echo NO_TYPE_CHECK";fs.writeFileSync("package.json",JSON.stringify(p,null,2))'
sed -i '' 's|^npm run smoke|# npm run smoke|' hooks/pre-commit
run "B stub + commented" "$A" 1

# --- C: exclusion recorded ---------------------------------------------------
printf 'smoke | no desktop shell | steve | 2026-09-09\n' > .gates-exclusions
run "C excluded smoke (stub remains)" "$A" 1

# --- D: husky + script indirection (the bug just fixed) ----------------------
D=/tmp/gc-d; rm -rf $D; mkdir -p $D/.husky $D/scripts; cd $D; git init -q
git config core.hooksPath .husky/_
printf './scripts/gate.sh\n' > .husky/pre-commit
cat > scripts/gate.sh <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
npm run verify
EOF
cat > package.json <<'EOF'
{"name":"d","scripts":{"verify":"npm run lint && npm run test && npm run coverage","lint":"eslint .","test":"vitest run","coverage":"vitest run --coverage"}}
EOF
chmod +x scripts/gate.sh
run "D husky + indirection" "$D" 1

# --- E: husky indirection to a STUBBED script --------------------------------
cd $D
node -e 'const fs=require("fs");const p=JSON.parse(fs.readFileSync("package.json"));p.scripts["verify"]="echo disabled; exit 0";fs.writeFileSync("package.json",JSON.stringify(p,null,2))'
run "E husky -> stubbed verify" "$D" 1

# --- J: workspace monorepo — coverage lives in the packages, root test is a stub ---
J=/tmp/gc-j; rm -rf $J; mkdir -p $J/.husky $J/packages/core $J/.github/workflows; cd $J; git init -q
git config core.hooksPath .husky/_
printf './runTests.sh\n' > .husky/pre-commit
printf 'npm run test:all\nnpm run test:integration\nnpm run build\n' > runTests.sh
cat > package.json <<'EOF'
{"name":"j","private":true,"workspaces":["packages/*"],"scripts":{"test":"echo \"Error: no test specified\" && exit 1","test:all":"npm run lint && npm run type-check && npm test --workspaces --if-present","test:integration":"vitest run --config vitest.integration.config.ts","lint":"prettier --check . && eslint .","type-check":"tsc --noEmit","build":"vite build"}}
EOF
printf '{"name":"@j/core","scripts":{"test":"vitest run --coverage --bail 1"}}\n' > packages/core/package.json
echo 'export default { test: { coverage: { thresholds: { lines: 95 } } } }' > vitest.config.ts
printf 'name: gate\non: [push]\njobs:\n  g:\n    steps:\n      - run: npm run test:all\n' > .github/workflows/gate.yml
printf '#!/usr/bin/env bash\necho start\n' > start.sh; chmod +x start.sh
run "J workspace: coverage in packages" "$J" 0

# --- K: integration gate absent (else identical to A) ------------------------
K=/tmp/gc-k; rm -rf $K; mkdir -p $K/hooks $K/.github/workflows; cd $K; git init -q
cat > hooks/pre-commit <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
npm run format:check
npm run lint
npm run type-check
npm test
npm run coverage
npm run build
npm run smoke
EOF
cat > package.json <<'EOF'
{"name":"k","scripts":{"dev":"vite","format:check":"prettier --check .","lint":"eslint .","type-check":"tsc --noEmit","test":"vitest run","coverage":"vitest run --coverage","build":"vite build","smoke":"node smoke.mjs"}}
EOF
echo 'export default { test: { coverage: { thresholds: { lines: 95 } } } }' > vitest.config.ts
printf 'name: gate\non: [push]\njobs:\n  g:\n    steps:\n      - run: npm run lint\n      - run: npm run coverage\n      - run: npm run build\n' > .github/workflows/gate.yml
printf '#!/usr/bin/env bash\necho dev\n' > start.sh; chmod +x start.sh
run "K integration absent" "$K" 1

# --- L: integration excluded (the K fixture, now recorded) -------------------
printf 'integration | no real collaborators yet | steve | 2026-10-14\n' > $K/.gates-exclusions
run "L integration excluded" "$K" 0

# --- M: tiered gates — the full suite lives in pre-push, not pre-commit ------
# The commit tier judges the staged diff; coverage, integration, build and smoke run at push.
# A checker that reads only pre-commit reports every one of those as ABSENT, which is how a
# project following the tier model gets told it has no gate.
M=/tmp/gc-m; rm -rf $M; mkdir -p $M/hooks $M/.github/workflows; cd $M; git init -q
cat > hooks/pre-commit <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
npm run format:check
npm run lint
npm run type-check
npm test
EOF
cat > hooks/pre-push <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
npm test
npm run coverage
npm run test:integration
npm run build
npm run smoke
EOF
cat > package.json <<'EOF'
{"name":"m","scripts":{"dev":"vite","format:check":"prettier --check .","lint":"eslint .","type-check":"tsc --noEmit","test":"vitest run","coverage":"vitest run --coverage","test:integration":"vitest run --config vitest.integration.config.ts","build":"vite build","smoke":"node smoke.mjs"}}
EOF
echo 'export default { test: { coverage: { thresholds: { lines: 95 } } } }' > vitest.config.ts
printf 'name: gate\non: [push]\njobs:\n  g:\n    steps:\n      - run: npm run lint\n      - run: npm run coverage\n      - run: npm run build\n' > .github/workflows/gate.yml
printf '#!/usr/bin/env bash\necho dev\n' > start.sh; chmod +x start.sh
run "M tiered: full gate at push" "$M" 0

# --- F: docs repo, no gate ---------------------------------------------------
F=/tmp/gc-f; rm -rf $F; mkdir -p $F; cd $F; git init -q; echo "# docs" > README.md
run "F docs repo no gate" "$F" 1

# --- G: docs repo, repo-gate excluded ---------------------------------------
printf 'repo-gate | throwaway demo | steve | 2026-09-09\n' > $F/.gates-exclusions
run "G docs repo excluded" "$F" 0

# --- H: this repo, and a real project (skipped where absent) ----------------
[ -d "$HOME/.config/opencode" ] && run "H config repo (own gate)" "$HOME/.config/opencode" 0
[ -d "$HOME/projects/scheduler4" ] && run "I scheduler4" "$HOME/projects/scheduler4" 0

exit "$FAILED"
