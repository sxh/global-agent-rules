---
name: structural-debt-auditor
description: "Finds missing abstractions continuously and incrementally — the coverage-analog for structure. Use on a cadence (per sprint, per layer touched, per milestone) to surface duplication, over-abstraction, and wrong-level boundaries before they accumulate into review-after-review symptom fixing."
---

# Structural Debt Auditor

## What This Is

Code coverage measures "code executed" continuously and gates it. This skill measures **"structure unified"** the same way: a continuous, quantitative, gated signal (duplication ratio) plus an iterative, layer-scoped discovery pass. It exists because per-diff review **cannot** see missing abstractions — the `Fetcher` duplicated across three repositories, the error-handling contract repeated in 23 methods, the `notifyError` helper defined three times. Those are visible only when you scan the whole layer, and they only accumulate silently because structural typing blesses each duplicated shape as "valid."

The goal is not a one-off audit. It is a **repeatable mechanism** that makes the missing-abstraction discovery happen on a schedule, so you stop finding one small problem after another.

## Ownership — this is first-party code

This skill is **ours**: written for this project by its agent, owned and maintained alongside it. It is not a third-party dependency, even though it is installed under `~/.config/opencode/skills/` — that location is a *deployment*, not provenance.

- The script here (`scripts/structural-debt-scan.mjs`) is the source of truth. A project that gates on it vendors a copy (for example `scripts/lib/structural-debt-scan.mjs`, pinned by `structural-debt-scan.lock.json`) because CI has no home directory to read; the copy must stay **byte-identical**, and a behavioural "parity test" between the two is a symptom of drift, not a safeguard.
- A bug in the scanner — a report that outgrows a pipe buffer before stdout drains, an option one copy honours and the other ignores — is **ours to fix here first**, then re-vendor. Never treat it as an upstream constraint.
- **Every edit to the script here is a re-vendor in the same change.** The lock pins a `sha256`, so a consumer's parity test fails the moment this file changes and blocks *every* commit in any project that has not re-vendored — the drift is invisible until someone commits there (rpg_combat_tool, 2026-12-01: an exclusion-matcher fix left its vendored copy and lock stale, and the matcher nobody had re-run refused the next unrelated commit). After editing, copy the file over each consumer's vendored path, move both hashes in its lock, and re-run the scan there to confirm the ratio did not move.
- Project-specific policy (exclusions, thresholds, which classes the gate counts) belongs in the project's data files and flags, not in a patched copy of this script.

## When to Run

| Trigger | Command |
|---|---|
| **Cadence** (per sprint, per N commits) | Scan the whole repo |
| **Layer touched** (any change to repositories, hooks, components, API handlers) | Scan that layer |
| **Milestone / pre-release** | Scan whole repo with a hard threshold |
| **After any extraction/refactor** | Scan to verify ratio dropped, not rose |

### Gate the baseline, not the ratio

Wire the scan into the push tier (CI runs the same tier) with a **signature baseline**, not
`--fail-on`: a ratio's denominator grows with the file count, so a fixed threshold lets a single
new duplicate fall below it. `scripts/check-structural-debt.mjs` (copied from rpg_prep_tool,
2026-12-24) runs the vendored scanner with `--json`, fails on any `pattern_signature` not in
`scripts/structural-debt-baseline.json`, and fails on stale baseline entries so the list only
shrinks. Keep the baseline empty when possible.

## How It Works

### 1. The Continuous Signal (coverage-analog)

```
node ~/.config/opencode/skills/structural-debt-auditor/scripts/structural-debt-scan.mjs [dir] [--json] [--fail-on N]
```

- Scans for repeated **top-level named declarations** (same `type`/`interface`/`const`/`function`/`class`, same name, same body) across files — the primary, language-agnostic signal of a missing abstraction.
- Excludes `node_modules`, `dist`, `build`, `.git`, coverage, and test/benchmark files (`.test.`, `.spec.`, `.bench.`) by default.
- **Virtualenv handling:** the scanner excludes any directory carrying a `pyvenv.cfg` marker
  (PEP 405), so a virtualenv is skipped whatever it is named (verified with a venv named
  `arch_env`). As a backstop, any scanned-but-unsupported extension is surfaced under
  `unsupportedExtensions` rather than silently ignored.
- **Language coverage:** `.ts/.tsx/.js/.jsx/.mjs/.cjs/.gleam/.kt/.java/.py/.dart` are the scanned
  source extensions. Dart is parsed by a dedicated extractor; Dart test files (`test/`, `*_test.dart`),
  the `.dart_tool/` build cache, and generated Dart (`.g.dart`/`.freezed.dart`/`.gr.dart`/`.mocks.dart`/
  `generated_plugin_registrant.dart`) are excluded as non-source. Any scanned extension still without
  an extractor is surfaced under `unsupportedExtensions` rather than silently ignored.
- Reports a **duplication ratio** (duplicated declarations / total) and a per-candidate list with `pattern_signature`, files, and reason.
- **Parallel derivations (report class, counts toward `--max-structural`).** Comparing declarations
  and blocks misses the same *expression* written repeatedly. The scan also reports two
  classes per file, for `.ts/.tsx/.js/.jsx/.mjs/.cjs`:
  - `parallel-derivation` — two or more call chains whose receiver reads the same source and
    which then apply at least two calls each, e.g. `Object.values(SPECIES_RULES).filter(…).map(…)`
    written three times. The receiver text and its argument are the key, so
    `Object.values(OTHER_RULES)…` is not the same derivation; a zero-argument call (`z.number()`)
    builds a value rather than deriving one, so it is not a candidate.
  - `repeated-list` — the same flat list literal of three or more simple items written into two
    lists of one file, e.g. a spell vocabulary copied beside the list a lookup reads.
  Candidates are reported, not proven: verify each at the source (same shape, same ownership)
  before consolidating. A rules-data table whose rows happen to share a four-name class list is
  data, not a missing helper — record it in the exclusion registry with that reason.
- **A parallel mechanism can hide in two differently shaped reads of one table.** The scan compares
  declarations, call chains and literals, so two repository methods that answer the same concept with
  different return shapes — a top-level folder list beside a folder-with-counts listing — report zero.
  When a session adds a query beside an existing one, verify at the source that one concept is not
  served twice; treat a zero ratio on such a session as a false negative, not a clean bill.
- `--fail-on N` exits 1 when ratio ≥ N — the gate.

**Ratchet rule (same as coverage):** once you set a threshold, never lower it. When the gate fails, investigate the rise and unify — do not relax the number. A rising ratio is the early warning that replaces "we keep finding one small problem."

**Excluding known-intentional duplication.** Deliberately-downgraded candidates (e.g. composition-root wiring that legitimately repeats across route files) must not be re-litigated every scan. Record them in a per-project registry at the scan root, `.structural-debt-exclusions.json`:

```json
{
  "excludedSignatures": [
    { "pattern_signature": "const_handler", "reason": "B083 composition-root wiring — intentional per-route service graphs" }
  ]
}
```

The scanner accepts `--exclusions=<path>` and otherwise auto-loads `<dir>/.structural-debt-exclusions.json`. Excluded candidates are reported under `downgraded` (visible, not hidden) and no longer count toward the duplication ratio. Every entry requires a recorded reason — an exclusion without one is silent absence, not a downgrade.

> **Kotlin/Java projects:** the bundled scanner extracts Kotlin/Java top-level
> declarations (`.kt`/`.java`) alongside TypeScript and Gleam, and excludes
> `src/test`, `src/androidTest`, and `src/testFixtures` by default. Any other
> scanned extension without an extractor is surfaced under
> `unsupportedExtensions` rather than silently ignored.

### 2. The Discovery Pass (per-layer re-derivation)

For each layer the scan flags, ask the re-derivation question: **"If I wrote this layer fresh, what would the boundaries be?"** Do not ask "what's wrong with this change?" — that frame ratifies the existing baseline.

Workflow per candidate:

1. **Evidence gate:** is it truly the same shape in ≥2 files? (Same name, same body, same ownership/lifecycle?) — The scanner gives you the candidates; verify each at the source.
2. **Layer-2 check:** is the duplication *intentional*? Different security contexts, divergent evolution paths, or decoupling-by-design are legitimate — downgrade those.
3. **Decide the boundary:** unify (extract the shared module/type/helper/base class), or explicitly record why not.
4. **Encode it as a contract** once unified (see below), so the gate *refuses* the next copy instead of relying on review.

### 3. Encode the Abstraction as an Enforceable Contract

A unified abstraction that isn't enforced will re-diverged. After extracting, add a guard that makes the 2nd copy fail:

- A **contract test** asserting all implementations delegate to the shared helper (e.g., "all repositories route `response.ok` handling through the shared client").
- A **local lint rule** rejecting a second local definition of the extracted symbol.
- **Architecture validation** (dependency-cruiser, ArchUnit) forbidding the pattern elsewhere.

This is the same mechanism as the `no-n-plus-one-dynamo` local rule: a defect class that kept recurring is now *impossible to commit*. The gate is what ends the whack-a-mole; the scan is what tells you *when* to build the next gate.

## Severity Categorization

| Signal | Severity | Action |
|---|---|---|
| Same named type/const/function in ≥3 files | **High** | Extract shared abstraction this pass |
| Same named declaration in 2 files | **Medium** | Evaluate; extract if ownership matches |
| Single-implementation abstraction (interface/base with 1 impl) | **Medium (KISS)** | Consider inlining — unused extensibility is dead weight |
| Ratio rising across scans without a unifying commit | **High** | Stop and investigate the rise now |
| Ratio stable or falling | **Green** | No action |

## Findings Output

Each finding should be captured with:

```
pattern_signature: type_Fetcher          # stable key for cross-scan aggregation
kind:              duplicate-declaration
files:             [repo1.ts, repo2.ts, repo3.ts]
reason:            declared identically in 3 files — likely a missing shared abstraction
```

Record findings to the project backlog (PCP `pcp_capture`) so they are tracked, not lost to the session.

**Name the production path.** Every finding must state how production code reaches the suspect
declaration or branch; code no production path reaches is a dead-code finding, not a live
duplication or rule violation. A fallback that only runs when a server payload is absent is not
the same finding as a rule production uses (2026-11-03: a `pf2ePreparedSlots` fallback described
as a second live capacity rule was unreachable because the server always sends `slots`).

## Definition of Done

- [ ] Scan ran on the target scope (whole repo or layer)
- [ ] Ratio recorded (and compared to the previous scan's baseline)
- [ ] Every candidate verified at the source (evidence gate) — none reported from the scan alone
- [ ] Intentional duplication downgraded with a recorded reason
- [ ] Each unified abstraction encoded as a contract (test, lint rule, or architecture rule)
- [ ] Gate threshold maintained (never lowered)
- [ ] Findings captured to backlog

## Relationship to Other Skills

- **code-review-and-quality** — reviews *the diff*; this skill reviews *the structure between diffs*. Run this on cadence; run that on every change.
- **ln-623-duplication-overabstraction-auditor** — the deeper DRY/KISS/YAGNI evidence audit; use for Layer-2 verification of scanner candidates when the scanner lacks context.
- **retrospective** — when a defect recurs despite review, the missing abstraction is often the cause; run this skill before writing the retrospective entry.

## The Core Insight

Per-diff review validates new code **against** the existing baseline, so it ratifies the current abstraction level forever. This skill breaks that by measuring the baseline itself — continuously, like coverage — and forcing the re-derivation question on a schedule. The one change that kills the "one small problem after another" exhaustion is the enforcement contract: once an abstraction is a gate, it stops being something you rediscover review-after-review.
