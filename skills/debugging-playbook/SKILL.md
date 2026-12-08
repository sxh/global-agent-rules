---
name: debugging-playbook
description: "Debugging discipline relocated from AGENTS.md — proven browser/platform limitations (cross-origin iframes, stale build caches), confirming problem understanding before coding, probe-before-building, serial guessing is not a process. Load when debugging a failure."
---

# Debugging Playbook

Relocated from `AGENTS.md` (branch `refactor/agent-layers`, 2026-09-09). Load when
debugging a failure or investigating unexpected behaviour.

---

### Browser Security & Proven Limitations

**Accept proven limitations** — When browser security or platform restrictions are proven (not assumed), accept the limitation and design around it. Don't spend hours trying to bypass security that cannot be bypassed. If something is impossible, document why and move on.
**Cross-Origin Iframe Rule** — Content in cross-origin iframes cannot be accessed via JavaScript, regardless of cookies or session state. This is a browser security fundamental with no workaround. If the target content is in a cross-origin iframe, either use a visible window (not hidden) or find an alternative (API, proxy, etc.).
**Verify proxy behavior with curl before modifying scraper code** — When debugging proxy-related scraper failures, test the proxy connection directly with `curl -x "http://user:pass@host:port" -k -s -o /dev/null -w "HTTP %{http_code}" "https://target.url"` before writing code changes. A two-second curl test can disprove an hour-long hypothesis.
**Serial guessing is not a process** — Making changes until something works is not engineering. Each attempt should be hypothesis-driven with verification. If an approach fails, analyze why before trying the next variation. **When a configuration parameter does not respond to its documented override mechanism, stop and research the actual implementation (e.g., check plugin source, Mojo `@Parameter` annotations, effective-POM output, or API documentation) before attempting another variation.** **Guiding a third-party console you cannot see is discovery, not recall** — read the product's current docs or probe its API before producing click-paths; prefer API automation when a scoped credential can be obtained; if neither is possible, ask the user to paste the screen rather than reciting remembered menu paths.

### Confirm Problem Understanding Before Coding

**Define the role of any referenced codebase explicitly** — When describing a toolchain that involves an existing project, state its relationship upfront: "test fixture", "source of truth", "example", or "target for migration". Do not conflate "used for validation" with "is the input format" — they lead to fundamentally different architectures.

**Re-examine the full frame when a core assumption is contradicted** — When the user says "that's not how it works" about a fundamental design premise, do not patch the specific assumption. Re-run the full analysis from the corrected premise. A changed frame changes every conclusion below it. **Never attribute the mismatch to the user** — when they report the tool does not look like your description, your model of the product is the claim to verify, not their reading of the screen.

**State your understanding of the problem in one sentence before making any code change.** Ask the user "Is this correct?" if uncertain. **Before implementing any fix, gather diagnostic data from the running system** — ask what they see, request coordinates, dimensions, parent hierarchy. The user has the actual output visible; do not guess at its behaviour when they can describe it. If the user says "stop guessing and investigate," stop and ask diagnostic questions before writing or changing any code.
**Read runtime output (logs, errors) carefully before proposing fixes.**
**A toolchain feature is a hypothesis until the real toolchain accepts it** — When the method a plan rests on is a language, framework or bundler feature, spend sixty seconds proving one instance of it in a throwaway file with the project's own toolchain before the plan depends on it: a memory of the docs is not a build, and the price is lowest at that point. `composes: x from './shared/x.module.css'` is standard CSS-modules syntax that this project's Vite rejects with "The returned path from the fileResolve option must be absolute", and the consolidation had already been written against it (~45 minutes reverted); same-file `composes: x;` works, which is what made the memory convincing.
**Diagnose persisted state from the full record, not a projection** — Read the complete stored row (the repo's inspector, e.g. `scripts/inspect-pc.ts`) before theorising, because a hand-selected projection can omit the field that explains the symptom and a filtered view is not the record; do not conclude a stale deployment before reading it. On 2026-10-18 a DynamoDB `--projection-expression` omitted `ac`, hiding a stored AC override and producing two false stale-deploy theories.
 The answer is often visible in the output — don't guess at what the data looks like when the user has already shown it.
**Do not change scope** — if the user asks about coverage analysis, do not also refactor loaders. Stick to the asked question. Unnecessary scope changes waste time and introduce risk.
**Incomplete-source spatial work** — When generating maps, diagrams, or other spatial output from incomplete or ambiguous source material, first articulate the inferred layout in text and have the user confirm it before producing the final artifact. Treat each correction as a potential full mental-model rebuild, not an isolated patch. A wrong assumption corrected still leaves other assumptions unchecked.

**A regression with unchanged infrastructure points at the newly-exercised path** — When a defect appears but the deployment/configuration is unchanged, the trigger is usually the code path that was newly exercised, not the unchanged infrastructure. The caching decorator was the first caller of the generated `list()` endpoint, surfacing a latent 500 from a corrupt legacy row the GSI queries had never hit.
**A regenerated web app failing to fetch is often a stale browser cache** — In Flutter web (and web apps generally), `ClientException: Failed to fetch` against a healthy, CORS-correct API after a rebuild/redeploy is usually the browser serving a stale build. Verify the API is healthy (curl the exact request, confirm no request reaches the server), then hard-refresh or test in incognito before investigating the backend.

**Reproduce a CI-only failure inside the CI's own image** — When a test passes locally but fails in CI (or the reverse), run the failing path inside the CI's container image — or reproduce CI's checkout state locally with a clean clone — before changing code; the difference is usually environmental (process reaping, available tools, signal handling, or a checkout that omits a git submodule) and is directly observable there. Reproducing `kill-process-group.test.ts` in the `node:22` image showed the killed, orphaned descendant stayed a zombie while macOS reaped it promptly; and a Hugo site's first CI run built without its theme because `actions/checkout` skips git submodules by default, so a clean clone (and one with `--recurse-submodules`) reproduced both the failure and the fix locally.

**Liveness is not existence** — `kill(pid, 0)` (and `kill -0`) succeeds for a defunct (zombie) process, so a poll-until-dead loop never terminates wherever nothing reaps orphans; check the process state (`ps -o stat=`, treat `Z` as dead) and keep any internal wait bounded strictly below the enclosing timeout.

### Read the Failure From Its Record

**A failing suite leaves its cause in a file; read that file, not the console.** Filtering a gate's stdout to the summary lines (`grep '×\|Tests'`, a `tail`) keeps the verdict and deletes the only text naming the failure — one run cost ~30 minutes to recover and produced a commit report calling a live failure "pre-existing". Route each suite through a wrapper that writes the failing tests' messages and stacks to `.gate/<suite>-failures.json`, removes the file on a pass, and passes the exit status through unchanged (template: `skills/project-scaffold/scripts/run-suite.ts`). A piped run is evidence about the exit code and nothing else.

**A stale artefact is not evidence about the current tree.** A measurement taken before your last edit describes the tree before that edit; re-run the covering step instead of reasoning from it. The same rule makes a coverage report older than the code it judges a failure rather than an input.

**A hanging run is bisected, not repeated, and every automated run is wall-clock bounded.** A test that blocks the event loop produces no output and no failure — vitest's `--testTimeout` interrupts only an async test, so a synchronous loop runs until the process is killed. Wrap suite commands with a hard limit (`perl -e 'alarm N; exec @ARGV'` on macOS, where `timeout` is absent) so a hang fails in minutes. Then bisect with instrumentation that bypasses the reporter's buffering (`process.stderr.write` at each step, a log in the fake transport) rather than re-running the same command: on 2026-12-08 four re-runs plus a 40-minute block cost an hour before the test was removed undiagnosed.
