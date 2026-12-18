---
name: code-review-and-quality
description: Conducts multi-axis code review. Use before merging any change. Use when reviewing code written by yourself, another agent, or a human. Use when you need to assess code quality across multiple dimensions before it enters the main branch.
---

# Code Review and Quality

## Overview

Multi-dimensional code review with quality gates. Every change gets reviewed before merge — no exceptions. Review covers nine axes: correctness, readability, beauty, architecture, security, performance, accessibility, test quality, and quality-gate integrity.

**The approval standard:** Approve a change when it definitely improves overall code health, even if it isn't perfect. Perfect code doesn't exist — the goal is continuous improvement. Don't block a change because it isn't exactly how you would have written it. If it improves the codebase and follows the project's conventions, approve it.

## When to Use

- Before merging any PR or change
- After completing a feature implementation
- When another agent or model produced code you need to evaluate
- When refactoring existing code
- After any bug fix (review both the fix and the regression test)

## The Nine-Axis Review

Every review evaluates code across these dimensions:

### 1. Correctness

Does the code do what it claims to do?

- Does it match the spec or task requirements?
- Are edge cases handled (null, empty, boundary values)?
- Are error paths handled (not just the happy path)?
- Does it pass all tests? Are the tests actually testing the right things?
- Are there off-by-one errors, race conditions, or state inconsistencies?

### 2. Readability & Simplicity

Can another engineer (or agent) understand this code without the author explaining it?

- Are names descriptive and consistent with project conventions? (No `temp`, `data`, `result` without context)
- Is the control flow straightforward (avoid nested ternaries, deep callbacks)?
- Is the code organized logically (related code grouped, clear module boundaries)?
- Are there any "clever" tricks that should be simplified?
- **Could this be done in fewer lines?** (1000 lines where 100 suffice is a failure)
- **Are abstractions earning their complexity?** (Don't generalize until the third use case)
- Would comments help clarify non-obvious intent? (But don't comment obvious code.)
- Are there dead code artifacts: no-op variables (`_unused`), backwards-compat shims, or `// removed` comments?
- **Is a new conditional bolted onto an unrelated flow?** That's a design smell, not a nit — push the logic into its own helper, state, or policy instead of tangling an existing path.
- **Do repeated conditionals on the same shape appear?** They signal a missing model or dispatcher. A "temporary" branch is usually permanent debt.

### 3. Beauty (Human Craft)

Does the code read as something a human made with care, or as something emitted? Readability asks "can I understand it?"; beauty asks "do I enjoy reading it, and does it repay the attention?" These signals are not taste: each names a cost the reader pays.

- **Say each fact once, in its home.** Rationale told in two docblocks (a migration and its script, a comment and the incident record) will drift. State the invariant in the code, name the single home for the history (incident, ADR, docblock) and point at it — never retell it. Prose duplication is duplication: the second telling is a missing reference.
- **A comment answers "why is this line here?", not "what happened last month".** A six-line incident history above a one-line function is a smell; keep the invariant and the pointer. Fix stale wording in comments while you are there ("route tests" that are not route tests).
- **Names state the behaviour; they do not argue the case.** A test name is the guarantee ("builds the player view's hash URL"), not its defence ("…never a path that needs the SPA fallback"). The assertion and the incident record hold the argument.
- **Every branch must be reachable and have a reason the reader can see.** A defensive guard that repeats what the query/filter already guarantees — whose only test feeds an impossible response — stops the reader and hides the real contract. Delete it (one source of truth) or write the one-clause reason.
- **One thought per unit.** Repeated arrange/dispose boilerplate in sibling tests hides the assertion; extract a small helper so each test's single variable is visible. A call wrapped across three lines because of a long literal reads heavier than the same call with a local `USAGE` constant.
- **Vocabulary is consistent across the change.** One phrase for the same fact, date or field across code, comments, tests and docs — not four paraphrases.
- **A finding cites the current file:line.** Re-read the line before naming it: a premise already fixed at HEAD (a call the formatter keeps on one line, a renamed file) is withdrawn at capture, not carried into the backlog as a task someone must first disprove.
- **The reader should be able to quote it.** Would you show this function or test as an example of how to write it? If you would apologise for a comment, a name or a branch before showing it, fix it.

A beauty finding is Nit only when the cost is genuinely taste; when it makes the reader reconcile two copies, decode an unexplained branch, or skip boilerplate, say what the reader pays (duplicated rationale that must be kept in sync is Required, however small).

### 4. Architecture

Does the change fit the system's design?

- Does it follow existing patterns or introduce a new one? If new, is it justified?
- Does it maintain clean module boundaries?
- Is there code duplication that should be shared?
- Are dependencies flowing in the right direction (no circular dependencies)?
- Is the abstraction level appropriate (not over-engineered, not too coupled)?
- **Does this refactor reduce complexity or just relocate it?** Count the concepts a reader must hold to follow the change. If a "cleaner" version leaves that count unchanged, it isn't cleaner — prefer the restructuring that makes whole branches, modes, or layers disappear over one that re-centralizes the same logic. Prefer deleting an abstraction to polishing it.
- **Is feature-specific logic leaking into a shared or general-purpose module?** Keep logic in its owning layer, reuse the existing canonical helper instead of a near-duplicate, and don't normalize architectural drift.
- **Is this a second-surface analog?** If a sibling surface already implements the behavior, require one shared strategy (or a recorded justification for divergence); do not accept a copy.
- **Are type boundaries explicit?** Question gratuitous `any`/`unknown`/optional/casts and silent fallbacks that paper over an unclear invariant — making the boundary explicit often makes the surrounding control flow simpler.
- **Are the contracts of the types and ports it touches still honoured?** For every override or adapter implementing a port, apply the variance rule — preconditions weakened, postconditions strengthened, invariants preserved, never the reverse. A boundary that silently accepts or returns a value outside its contract is a finding. See `design-by-contract`.
- **Does this change add a capability that needs a new deployment grant?** A new mail send, datastore, queue, or external service needs an IAM link/permission in the infrastructure config; verify the grant, not just the code path. A capability added in code without its infrastructure grant works in unit tests and fails in production.

### 5. Security

For detailed security guidance, see `security-and-hardening`. Does the change introduce vulnerabilities?

- Is user input validated and sanitized?
- Are secrets kept out of code, logs, and version control?
- Is authentication/authorization checked where needed?
- Are SQL queries parameterized (no string concatenation)?
- Are outputs encoded to prevent XSS?
- Are dependencies from trusted sources with no known vulnerabilities?
- Is data from external sources (APIs, logs, user content, config files) treated as untrusted?
- Are external data flows validated at system boundaries before use in logic or rendering?

### 6. Performance

For detailed profiling and optimization, see `performance-optimization`. Does the change introduce performance problems?

- Any N+1 query patterns?
- Any unbounded loops or unconstrained data fetching?
- Any synchronous operations that should be async?
- Any unnecessary re-renders in UI components?
- Any missing pagination on list endpoints?
- Any large objects created in hot paths?

### 7. Accessibility

Does the change work for keyboard, screen-reader, and assistive-technology users? This axis is not optional for UI changes — focus management and ARIA break in ways unit tests often cannot see (see Test Quality below for the environment-limitation caveat).

- Are interactive elements keyboard-reachable and is focus managed correctly (focus enters a dialog/modal, traps inside it, and restores to the trigger on close)?
- Is every interactive element reachable via Tab/Shift+Tab and operable via keyboard (Enter/Space), not just mouse?
- Does Tab/Shift+Tab cycling stay inside open dialogs/modals — can focus escape the trapped region (e.g., a focusable backdrop outside the trap)?
- Are ARIA attributes correct and unique: `aria-label`/`aria-labelledby` referencing existing, per-instance-unique ids (`useId()`, never hardcoded ids that collide across instances)?
- Is `aria-modal`/`role="dialog"` present on modal containers, and are decorative icons hidden from AT (`aria-hidden`)?
- Are buttons with only icons given both `aria-label` and `title`?
- Do inputs/textarea have accessible names (label or aria-label), not just placeholders?
- Is focus restoration handled on unmount-while-open, not only on the close transition?
- Are layout/typography properties in CSS, not inline styles (except genuinely dynamic values)?
- Do buttons have explicit `type` attributes so they don't default to submit?

### 8. Test Quality

Do the tests actually protect the behavior, or just pass? A green suite is not evidence of correctness if the tests are tautological, leaky, or blind to their environment.

- Do tests assert the observable outcome, not implementation internals (no assertions on CSS class hashes, internal function calls, or DOM structure position)?
- Would the test fail if the behavior regressed? (A test that passes against code that should fail is a false-green — see the jsdom gap below.)
- Do assertions carry real values, not bare invocations? Flag **bare `toHaveBeenCalled()` with no arguments** — it passes even if the call carries wrong or missing payload (e.g., a delete that removes the wrong record). Require `toHaveBeenCalledWith(expect.objectContaining({ ...key fields }))` for at least the critical data. Also flag **count-only assertions** (`expect(result.length).toBe(2)`) where the behavior under test is ordering or content — a completely broken sort that returns items in the wrong order still passes; assert the resulting order or values (`result.map(g => g.name)`) instead.
- Are tests hermetic: do they clean up their own side effects (globals, listeners, mocks restored in `afterEach`, no `unhandledRejection` leaks from `finally` blocks)?
- Are test doubles faithful to the real contract (`mockResolvedValue` where the production path resolves, `mockRejectedValue` only where it actually rejects)?
- Do tests cover the test-environment gap? jsdom and other simulators model only a subset of browser behavior — if the assertion targets behavior the environment doesn't simulate (e.g., focus dropping from a disabled element, real clipboard), the test can pass against broken code. Rewrite such assertions to target the observable DOM contract (e.g., the `disabled`/`aria-disabled` attribute) instead.
- Are edge and error paths covered (empty, boundary, rejection), not just the happy path?
- Do tests use resilient selectors (`data-testid`, roles, accessible names) rather than text content or structure that may change?
- Would the test catch a regression if the implementation changed?
- Do invariant-bearing functions have property tests over generated inputs, not only example cases? An example test cannot show an invariant holds for inputs nobody wrote down.
- Where a port has more than one implementation, is a single conformance suite run against all of them (see `design-by-contract`)?

For UI/desktop apps: unit tests are necessary but not sufficient — a smoke test must verify the app builds, launches, and renders.

### 9. Quality-Gate Integrity

Does the project actually enforce its quality gates, or only describe them? A gate that is missing, stubbed, or silently disabled is worse than no gate — it manufactures false confidence, and it is the root enabler of silent defect accumulation.

The standard gate set (defined by `project-scaffold`):

- **Pre-commit hook** — linting, full test suite, coverage at the project threshold, and a smoke test for apps with a build pipeline or desktop shell.
- **CI** — lint, tests, coverage, and build on every push; production deploys gated to main or tagged releases.
- **Coverage threshold** — configured in the tool's own config (c8/vitest/etc.), hardcoded from one canonical measurement with a deliberate buffer, never auto-ratcheted.
- **start.sh** (or equivalent) — actually starts the project end to end.

For each gate, in this review:

- Verify existence by **reading the artefact** (hook script, workflow YAML, config file) — never the README or a claim in the description.
- Verify it **actually gates**: a hook that is present but stubbed (`echo 'disabled'`), a workflow that never triggers, or a threshold set below the current measurement is a finding, not a pass.
- Verify the gate's **failure path**: inject the failure it exists to catch and confirm a non-zero exit. A gate that only ever passes is untested — a coverage runner that discarded its test runner's error result reported a passing total while the suite had been cancelled.
- Verify the config **resolves in a pristine checkout** — referenced files are committed, not gitignored generated output.
- Where a gate is **absent**, the absence must be an explicit, user-approved exclusion recorded in the project. Silent absence is a Required finding.
- A gate that is **disabled with intent to re-enable** needs a re-enable path and an owner. "Temporarily disabled" left in place is a finding, not a note.

## Structural Remedies

When you flag a structural problem, propose the move — not just the problem. A review that only says "this is complex" leaves the author guessing. Reach for a named restructuring:

- **Replace a chain of conditionals** with a typed model or an explicit dispatcher.
- **Collapse duplicate branches** into a single clearer flow.
- **Separate orchestration from business logic** so each reads on its own.
- **Move feature-specific logic** out of a shared module into the package that owns the concept.
- **Reuse the canonical helper** instead of a bespoke near-duplicate.
- **Make a type boundary explicit** so downstream branching disappears.
- **Delete a pass-through wrapper** that adds indirection without clarifying the API.
- **Extract a helper, or split a large file** into focused modules.

Prefer the remedy that removes moving pieces over one that spreads the same complexity around.

## Change Sizing

Small, focused changes are easier to review, faster to merge, and safer to deploy. Target these sizes:

```
~100 lines changed   → Good. Reviewable in one sitting.
~300 lines changed   → Acceptable if it's a single logical change.
~1000 lines changed  → Too large. Split it.
```

**Watch file size, not just diff size.** A small diff can still push a file past a healthy boundary — around 1000 *total* lines in a single file (distinct from the ~1000 *changed*-lines threshold above) is a common inspection signal, not a hard cap. When a change materially grows an already-large file, ask whether to extract helpers, subcomponents, or modules *first*, before piling more on. Decompose, then add.

**What counts as "one change":** A single self-contained modification that addresses one thing, includes related tests, and keeps the system functional after submission. One part of a feature — not the whole feature.

**Splitting strategies when a change is too large:**

| Strategy | How | When |
|----------|-----|------|
| **Stack** | Submit a small change, start the next one based on it | Sequential dependencies |
| **By file group** | Separate changes for groups needing different reviewers | Cross-cutting concerns |
| **Horizontal** | Create shared code/stubs first, then consumers | Layered architecture |
| **Vertical** | Break into smaller full-stack slices of the feature | Feature work |

**When large changes are acceptable:** Complete file deletions and automated refactoring where the reviewer only needs to verify intent, not every line.

**Separate refactoring from feature work.** A change that refactors existing code and adds new behavior is two changes — submit them separately. Small cleanups (variable renaming) can be included at reviewer discretion.

## Change Descriptions

Every change needs a description that stands alone in version control history.

**First line:** Short, imperative, standalone. "Delete the FizzBuzz RPC" not "Deleting the FizzBuzz RPC." Must be informative enough that someone searching history can understand the change without reading the diff.

**Body:** What is changing and why. Include context, decisions, and reasoning not visible in the code itself. Link to bug numbers, benchmark results, or design docs where relevant. Acknowledge approach shortcomings when they exist.

**Anti-patterns:** "Fix bug," "Fix build," "Add patch," "Moving code from A to B," "Phase 1," "Add convenience functions."

## Review Process

### Step 1: Understand the Context

Before looking at code, understand the intent:

```
- What is this change trying to accomplish?
- What spec or task does it implement?
- What is the expected behavior change?
```

### Step 2: Review the Tests First

Tests reveal intent and coverage:

```
- Do tests exist for the change?
- Do they test behavior (not implementation details)?
- Are edge cases covered?
- Do tests have descriptive names?
- Would the tests catch a regression if the code changed?
```

### Step 3: Review the Implementation

Walk through the code with the nine axes in mind:

```
For each file changed:
1. Correctness: Does this code do what the test says it should?
2. Readability: Can I understand this without help?
3. Beauty: Does it read as written, not emitted — fact stated once, comments that explain the line, names that state behaviour, no branch the reader must decode?
4. Architecture: Does this fit the system?
5. Security: Any vulnerabilities?
6. Performance: Any bottlenecks?
7. Accessibility: Is it usable by keyboard/screen-reader users with managed focus?
8. Test Quality: Would the tests actually fail if the behavior regressed?
9. Quality Gates: Do the project's gates exist, run, and actually fail when they should — or is the absence explicitly excluded?
```

### Step 3b: Project-Wide Simplification Sweep (mandatory)

The nine axes review the change; this step reviews the codebase the change sits in. A diff-scoped review cannot see that the fifth copy of a handler, or a sibling screen, already implements the same thing — so look outside the diff.

- Read every changed file **in full**, not just the hunks. Duplication is a property of the whole file.
- Run the project's structural-debt scan (if it has one); where it offers a structural report, run that too and triage the candidates. A project may also cap the structural count: a cap failure is a gate failure, while the uncapped report is review input.
- For each touched module, look for: repeated blocks that differ only by field/name substitution, parallel implementations of the same behaviour on two surfaces, near-duplicate helpers, and over-abstraction that a simpler shape would remove.
- **Consolidate every duplication finding in this change.** A second copy of an existing mechanism is a defect in the change that introduces it, so the change is not complete until the copies are one mechanism. The sweep is where you *find* it; the same commit is where you *fix* it.
- **Check changed-lines coverage, not the module aggregate.** A package-level percentage cannot see that the one function you rewrote has no test: four repository methods were rewritten in a module sitting at 54.5% lines, and their contract tests had to be written afterwards. For every function whose body the diff touches, name the test that pins it; if there is none, writing it belongs in this change.
- `pcp_capture` is for work with genuinely separate ownership — a different module, a different team, a mechanism the change cannot touch. It is never the destination for duplication in the area you are already editing; recording it there defers the fix to a human who has no reason to know the work is owed.
- Record what you consolidated in the commit report/proposal, with the file:line of each consolidated site. "No findings" is a valid result, but it must follow the sweep, not replace it — and a clean scanner ratio is not that result. A scanner that compares declarations and blocks reports zero for semantically parallel mechanisms (owner/token route pairs, write/read models, per-surface row builders); a session whose work is consolidation is proof the previous ratio was a false negative.

The sweep is only as good as its tooling. A scanner that cannot parse a language, or that only compares declarations, will miss structural duplicates — when that gap causes a miss, capture the scanner improvement as a backlog item too.

### Step 4: Categorize Findings

Label every comment with its severity so the author knows what's required vs optional:

| Prefix | Meaning | Author Action |
|--------|---------|---------------|
| *(no prefix)* | Required change | Must address before merge |
| **Critical:** | Blocks merge | Security vulnerability, data loss, broken functionality |
| **Nit:** | Minor, optional | Author may ignore — formatting, style preferences |
| **Optional:** / **Consider:** | Suggestion | Worth considering but not required |
| **FYI** | Informational only | No action needed — context for future reference |

This prevents authors from treating all feedback as mandatory and wasting time on optional suggestions.

**Lead with what matters.** Order findings by leverage: correctness and security first, then structural regressions and missed simplifications, then everything else. Don't bury a real issue under cosmetic nits — a few high-conviction comments beat a long list. If you have one structural problem and ten nits, the structural problem *is* the review.

### Step 5: Verify the Verification

Check the author's verification story:

```
- What tests were run?
- Did the build pass?
- Was the change tested manually?
- Are there screenshots for UI changes?
- Is there a before/after comparison?
```

## Multi-Model Review Pattern

Use different models for different review perspectives:

```
Model A writes the code
    │
    ▼
Model B reviews for correctness and architecture
    │
    ▼
Model A addresses the feedback
    │
    ▼
Human makes the final call
```

This catches issues that a single model might miss — different models have different blind spots.

**Example prompt for a review agent:**
```
Review this code change for correctness, security, and adherence to
our project conventions. The spec says [X]. The change should [Y].
Flag any issues as Critical, Required, Optional, or Nit.
```

## Dead Code Hygiene

After any refactoring or implementation change, check for orphaned code:

1. Identify code that is now unreachable or unused
2. List it explicitly
3. **Ask before deleting:** "Should I remove these now-unused elements: [list]?"

Don't leave dead code lying around — it confuses future readers and agents. But don't silently delete things you're not sure about. When in doubt, ask.

```
DEAD CODE IDENTIFIED:
- formatLegacyDate() in src/utils/date.ts — replaced by formatDate()
- OldTaskCard component in src/components/ — replaced by TaskCard
- LEGACY_API_URL constant in src/config.ts — no remaining references
→ Safe to remove these?
```

## Review Speed

Slow reviews block entire teams. The cost of context-switching to review is less than the waiting cost imposed on others.

- **Respond within one business day** — this is the maximum, not the target
- **Ideal cadence:** Respond shortly after a review request arrives, unless deep in focused coding. A typical change should complete multiple review rounds in a single day
- **Prioritize fast individual responses** over quick final approval. Quick feedback reduces frustration even if multiple rounds are needed
- **Large changes:** Ask the author to split them rather than reviewing one massive changeset

## Handling Disagreements

When resolving review disputes, apply this hierarchy:

1. **Technical facts and data** override opinions and preferences
2. **Style guides** are the absolute authority on style matters
3. **Software design** must be evaluated on engineering principles, not personal preference
4. **Codebase consistency** is acceptable if it doesn't degrade overall health

**Don't accept "I'll clean it up later."** Experience shows deferred cleanup rarely happens. Require cleanup before submission unless it's a genuine emergency. If surrounding issues can't be addressed in this change, require filing a bug with self-assignment.

## Honesty in Review

When reviewing code — whether written by you, another agent, or a human:

- **Don't rubber-stamp.** "LGTM" without evidence of review helps no one.
- **Don't soften real issues.** "This might be a minor concern" when it's a bug that will hit production is dishonest.
- **Quantify problems when possible.** "This N+1 query will add ~50ms per item in the list" is better than "this could be slow."
- **Push back on approaches with clear problems.** Sycophancy is a failure mode in reviews. If the implementation has issues, say so directly and propose alternatives.
- **Accept override gracefully.** If the author has full context and disagrees, defer to their judgment. Comment on code, not people — reframe personal critiques to focus on the code itself.

## Dependency Discipline

Part of code review is dependency review:

**Before adding any dependency:**
1. Does the existing stack solve this? (Often it does.)
2. How large is the dependency? (Check bundle impact.)
3. Is it actively maintained? (Check last commit, open issues.)
4. Does it have known vulnerabilities? (`npm audit`)
5. What's the license? (Must be compatible with the project.)

**Rule:** Prefer standard library and existing utilities over new dependencies. Every dependency is a liability.

**Upgrading an existing dependency** is a code change like any other, and the riskiest upgrades are the ones merged in bulk with a message like "bump deps." Review them with the same discipline:

1. **Read the changelog, not just the version number.** Semver is a promise the maintainer may not have kept — a "patch" can carry a behavioral change. For a major bump, read the migration notes and find what breaks.
2. **One dependency per change.** Upgrade and merge them individually (or in small related groups). When a bulk bump breaks the build, you've lost which package did it; a single-package change makes the cause obvious and the revert clean.
3. **Let the tests decide.** The upgrade is verified by a green suite before *and* after, not by "it installed." If coverage around the dependency's behavior is thin, that gap is the real finding — add a test first.
4. **Mind the transitive graph.** Most installed packages are ones nobody chose directly. Review the lockfile diff, not just `package.json`; a single direct bump can pull in dozens of indirect changes.
5. **Keep the lockfile honest.** Commit it, review its diff, and never hand-edit it. The lockfile is the thing that actually pins what ships.

For triaging `npm audit` findings and supply-chain risk (typosquatting, compromised maintainers), follow the `security-and-hardening` skill — this section covers the upgrade *workflow*, that one covers the security verdict.

## The Review Checklist

```markdown
## Review: [PR/Change title]

### Context
- [ ] I understand what this change does and why

### Correctness
- [ ] Change matches spec/task requirements
- [ ] Edge cases handled
- [ ] Error paths handled
- [ ] Tests cover the change adequately

### Readability
- [ ] Names are clear and consistent
- [ ] Logic is straightforward
- [ ] No unnecessary complexity

### Beauty
- [ ] Each fact stated once, in its home (no duplicated rationale across docblocks or docs)
- [ ] Comments explain the line/invariant, not retell history that lives elsewhere
- [ ] Names state the behaviour; test names do not argue the case
- [ ] Every branch is reachable or its reason is stated (no unreachable defensive guard with an impossible fixture)
- [ ] Repeated boilerplate extracted so each unit's single thought is visible
- [ ] Vocabulary consistent across code, comments, tests and docs

### Architecture
- [ ] Follows existing patterns
- [ ] No unnecessary coupling or dependencies
- [ ] Appropriate abstraction level
- [ ] Refactors reduce complexity rather than relocate it
- [ ] No feature logic in shared modules; file stays within a healthy size
- [ ] Second-surface behavior reuses one strategy rather than a parallel analog
- [ ] UI affordances reuse the shared primitive and placement convention (or the divergence is justified and captured); a bespoke row/icon/dialog is a finding
- [ ] Port/type contracts honoured (preconditions weakened, postconditions strengthened, invariants preserved)
- [ ] A new capability that crosses a deployment boundary (mail, new datastore/service) has its infrastructure grant (IAM link/permission) verified

### Simplification sweep (Step 3b)
- [ ] Every changed file read in full, not just the diff
- [ ] Project structural-debt scan run
- [ ] Duplication/over-abstraction findings captured as backlog items with file:line and expected saving
- [ ] Captured ids listed in the commit report

### Security
- [ ] No secrets in code
- [ ] Input validated at boundaries
- [ ] No injection vulnerabilities
- [ ] Auth checks in place
- [ ] External data sources treated as untrusted

### Performance
- [ ] No N+1 patterns
- [ ] No unbounded operations
- [ ] Pagination on list endpoints

### Accessibility
- [ ] Keyboard-reachable and operable (Tab/Shift+Tab, Enter/Space)
- [ ] Focus managed: enters, traps inside, restores on close (incl. unmount-while-open)
- [ ] ARIA attributes correct and per-instance unique (no hardcoded ids)
- [ ] Icon-only buttons have aria-label + title
- [ ] Inputs have accessible names (not just placeholders)
- [ ] Layout/typography in CSS, not inline styles
- [ ] Explicit button `type` attributes

### Test Quality
- [ ] Tests assert observable outcomes, not implementation internals
- [ ] Tests would fail if the behavior regressed (no false-greens)
- [ ] Assertions carry real values — no bare `toHaveBeenCalled()`, no count-only `length` checks where order/content is the behavior
- [ ] Tests are hermetic (no leaks, globals/mocks restored)
- [ ] Test doubles match the real contract
- [ ] Edge and error paths covered
- [ ] Resilient selectors (data-testid/roles/names)
- [ ] Invariant-bearing functions have property tests; multi-implementation ports have a conformance suite

### Quality Gates
- [ ] Pre-commit hook exists, runs lint/tests/coverage/smoke, and is not stubbed or bypassed
- [ ] CI runs lint/tests/coverage/build on every push (and gates production deploys)
- [ ] Coverage threshold lives in tool config, hardcoded from the canonical measurement (no auto-ratchet)
- [ ] Gate config resolves in a pristine checkout (no gitignored generated files referenced)
- [ ] Every absent gate is an explicit, user-approved exclusion — no silent gaps

### Verification
- [ ] Tests pass
- [ ] Build succeeds
- [ ] Manual verification done (if applicable)

### Verdict
- [ ] **Approve** — Ready to merge
- [ ] **Request changes** — Issues must be addressed
```
## See Also

- For detailed security review guidance, see `references/security-checklist.md`
- For performance review checks, see `references/performance-checklist.md`
- **structural-debt-auditor** — this skill reviews the *diff* (nine axes on the change) plus Step 3b's per-change simplification sweep; structural-debt-auditor is the deeper *structure between diffs* pass (missing abstractions across the whole codebase). Run both: Step 3b per change, structural-debt-auditor on cadence/layer-touch. This skill's Architecture axis ratifies the existing baseline; structural-debt-auditor measures the baseline itself.
- **project-scaffold** — defines the required gates (start.sh, pre-commit hook, CI) that the Quality-Gate Integrity axis verifies.
- **design-by-contract** — the contract discipline (preconditions, postconditions, invariants, and the LSP variance rule) applied in the Architecture and Test Quality axes.
- **boundary-contracts** — the edge/relationship layer the nine axes lack: derive which boundaries a change touches, require each to be BOUND by one executable contract that spans both real sides, and gate it. The axes judge nodes; this judges edges.

## Common Rationalizations

| Rationalization | Reality |
|---|---|
| "It works, that's good enough" | Working code that's unreadable, insecure, or architecturally wrong creates debt that compounds. |
| "I wrote it, so I know it's correct" | Authors are blind to their own assumptions. Every change benefits from another set of eyes. |
| "We'll clean it up later" | Later never comes. The review is the quality gate — use it. Require cleanup before merge, not after. |
| "AI-generated code is probably fine" | AI code needs more scrutiny, not less. It's confident and plausible, even when wrong. |
| "The tests pass, so it's good" | Tests are necessary but not sufficient. They don't catch architecture problems, security issues, or readability concerns — and they can be false-green: passing against code that should fail (tautological assertions, jsdom blind spots). Check the tests themselves, not just their green status. |
| "It's not accessible but we'll fix it later" | Focus traps, ARIA ids, and keyboard paths don't fix themselves. A dialog with an escape-able focus trap or hardcoded duplicate ids is broken for keyboard/AT users at merge time — review it on this change, not later. |
| "The refactor makes it cleaner" | Relocating complexity isn't reducing it. If the reader still holds the same number of concepts, the structure didn't improve — look for the version where branches disappear. |
| "It's only a small addition to this file" | Small diffs still push files past a healthy size and bolt branches onto unrelated flows. Judge the resulting structure, not the diff size. |
| "The diff is clean, so there's no duplication" | Duplication is a property of the whole file and its sibling surfaces, not of the diff. A clean diff can still be the fifth copy — run Step 3b. |
| "It's just a version bump" | A bump is a behavior change you didn't write. Read the changelog; semver doesn't guarantee no breakage. |
| "I'll upgrade everything in one PR to save time" | A bulk bump that breaks the build hides which package did it. One dependency per change keeps the cause and the revert clean. |
| "The gate is disabled for now to avoid noise" | A disabled gate is the root enabler of silent defect accumulation — the fix is re-enabling with proper scoping, not documenting intent. |
| "The hook is in the repo, so it's enforced" | Presence is not enforcement. Verify it runs, and that it fails when it should. |
| "Beauty is subjective — it's just a comment or a test name" | Beauty here is the reader's cost, not taste: a fact told twice drifts, an unexplained branch stops the reader, boilerplate hides the assertion. State the cost; only then is it a Nit. |

## Red Flags

- PRs merged without any review
- Review that only checks if tests pass (ignoring other axes)
- "LGTM" without evidence of actual review
- Security-sensitive changes without security-focused review
- Large PRs that are "too big to review properly" (split them)
- No regression tests with bug fix PRs
- Review comments without severity labels — makes it unclear what's required vs optional
- Accepting "I'll fix it later" — it never happens
- A refactor that moves code around without reducing the number of concepts a reader must hold
- A change that grows an already-large file instead of decomposing it
- A review that never looks outside the diff for duplication or simplification (Step 3b skipped)
- New conditionals scattered into unrelated code paths (a missing abstraction)
- A bespoke helper that duplicates an existing canonical one, or feature logic placed in a shared module
- A new UI affordance that hand-rolls a row/icon/dialog already implemented on a sibling surface
- A bulk "bump dependencies" PR with no changelog review and no per-package isolation
- A lockfile change that's hand-edited, uncommitted, or merged without reviewing its diff
- A gate that exists in name only (stubbed script, workflow that never triggers, threshold set below the measured value)
- A missing gate with no recorded exclusion
- A gate disabled "temporarily" with no re-enable path
- The same rationale written twice (docblock and script, comment and incident) so the copies will drift
- An unexplained defensive branch the reader must decode, or a test feeding a response the real dependency cannot produce
- Test names or comments that argue their justification instead of stating the behaviour
- Boilerplate in a test that buries the one assertion it makes

## Verification

After review is complete:

- [ ] All Critical issues are resolved
- [ ] All Required (no-prefix) changes are resolved or explicitly deferred with justification
- [ ] Tests pass
- [ ] Build succeeds
- [ ] The verification story is documented (what changed, how it was verified)
- [ ] Dependency upgrades were reviewed against their changelog, isolated per package, and verified by a green suite with the lockfile diff reviewed

**Presumptive blockers:** surface and propose the simpler design for each of these; escalate to Required only when the change actively makes structure worse: a refactor that relocates complexity instead of reducing it; a change that pushes a file past the size boundary with no decomposition; feature logic added to a shared module; a near-duplicate of an existing canonical helper; a silent fallback that hides an unclear invariant.
