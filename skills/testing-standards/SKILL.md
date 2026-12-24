---
name: testing-standards
description: "Testing standards relocated from AGENTS.md — testability rules (DI, no framework I/O), functional-over-technical tests, wire-format literals, hermetic tests, resilient selectors, pagination testing, property-based testing, port conformance suites, coverage strategy. Load when writing or changing tests."
---

# Testing Standards

Relocated from `AGENTS.md` (branch `refactor/agent-layers`, 2026-09-09). Load when
writing, changing, or debugging tests.

---

### Testability Rules

These rules ensure code is testable:
1. **Dependency Injection is mandatory** - Never use `new SomeClass()` inside constructors or business logic
   - Pass dependencies as constructor parameters or use factory functions
   - This enables swapping real implementations with test doubles
2. **No direct framework I/O in business logic** - Separate external concerns:
   - DOM manipulation, setInterval/setTimeout, window events, localStorage, fetch
   - Inject adapters/ports that can be mocked in tests
3. **Every dependency must be injectable** - All external services must be provided via:
   - Constructor injection with interfaces
   - Factory functions that return interfaces
4. **"If it's hard to test, the code is wrong"** - When tests are difficult, refactor the code first
   - Don't build test utilities to work around bad design
   - Fix the design to make testing easy
5. **Side effects must be controllable in tests** - Any I/O (network, storage, timers) must:
   - Be injectable/mockable
   - Have sensible defaults for production
   - Not execute on module import
6. **Tests must assert observable behaviour** - A test that runs code without asserting on the result satisfies a coverage number while protecting nothing ("coverage theatre"). When a unit's output is unobservable (an opaque type, a third-party runtime with no seam), that is a signal of missing design: extract a pure, assertable representation (e.g., a request descriptor) and test that, or run the code on the target it ships to. Never keep a non-asserting test to prop up coverage.
6a. **Every assertion must be shown to discriminate** - An assertion that was never observed failing is not evidence. An assertion added alongside its own RED is covered by that RED; an assertion added to an already-green test (a seam test, a widened fixture, a new assertion in an existing case) must name the wrong implementation it catches and the observation that proves it — or be treated as unverified. This is the class that ships a feature in halves: each side tested against a fake, none testing their join. For a feature that spans a writer and a reader, one test must perform the write through the real pipeline and read it back.
6b. **A path the code prints must still be there when the test reads it** - When a wrapper, script or CLI names a file in its output — a report it wrote, an artefact path, a generated file — assert that the named path reads back with the intended content. A passing run that prints a path and then deletes it sends the next reader, human or agent, to a file that does not exist, and that misleading line outlives the console it was printed to. In paints-app `scripts/run-suite.ts` reported vitest's "JSON report written to …" line and removed that report on success, so the one line written to help find it pointed at nothing; the fix kept the report and added a test that the printed path parses.
7. **Tests must not inherit ambient host configuration** - Pin every environment input a test depends on (`git init.defaultBranch`, `HOME`, locale, timezone, tool versions) instead of relying on the developer's machine, and treat "passes locally, fails on CI" as the signal that an input was implicit. A suite ran bare `git init` then `git checkout main`, passing on a laptop whose default branch is `main` and failing on a runner whose default is `master`. The repository *pointer* is one of those inputs and the most destructive to inherit, because it does not merely change a result: a fixture spawned from a commit hook carries `GIT_DIR`/`GIT_INDEX_FILE`, so its `git commit` lands on the real repository and its `git add` stages files nobody staged — on 2026-11-24 one fixture's commit moved a shared config repo's `main` while another staged two unrelated files, with every suite green throughout. Give the test-support layer one helper that creates its own repo with `GIT_DIR`, `GIT_INDEX_FILE`, `GIT_WORK_TREE`, `GIT_PREFIX` and `GIT_COMMON_DIR` unset, `HOME`/`XDG_CONFIG_HOME` in a scratch home, `GIT_CONFIG_GLOBAL`/`GIT_CONFIG_SYSTEM` at `/dev/null`, `GIT_CEILING_DIRECTORIES` above the scratch root so git cannot walk up into the caller's repository, and `commit.gpgsign=false` locally (a developer's signing config otherwise hangs a fixture commit and reads as a product bug); it returns a runner that always uses that environment, and a scan in the fast gate fails a test that spawns git anywhere else.

### Functional Tests Over Technical Tests

**Write tests that describe user outcomes, not implementation details.** A test should verify what the user sees or experiences, not how the code achieves it internally.
**Bad (technical):** `expect_text_accepts_application_json_response_test` — tests that a library function handles a content-type header. This is testing the plumbing, not the product.
**Good (functional):** `training_data_from_file_appears_on_ui_test` — tests that content from a data file is rendered in the user interface. This is what the user cares about.
**Rules for writing tests:**
1. **Name tests after the user outcome** — `training_data_appears_on_verify_page_test`, not `parse_training_examples_returns_nonempty_list_test`
2. **Test the wire, not the wrapper** — If data crosses a system boundary (file → server → client → UI), test that the data arrives, not that each layer's helper function works in isolation
3. **Break end-to-end flows into testable segments** — A full E2E test like "file content appears on UI" can be split:
   - "Content from the file is sent by the server" — verify the endpoint returns the file data
   - "Content that is sent is rendered by the UI" — verify the view function renders the data correctly
   - Each segment tests a real contract, not a mock
4. **Use real data, not fabricated data** — Read from actual data files (`simplifile.read("data/training_constraints.json")`) rather than constructing minimal test fixtures that hide integration bugs. When the source file is rewritten by the running application, gate the test against a frozen copy under the test tree instead — the input must be deterministic, and a live file is not.
5. **A passing technical test does not mean the feature works** — If a user reports "no data on the page" and all tests pass, the tests are testing the wrong thing. Rewrite them.
6. **Verify the result of the loop, not the loop condition** — A pagination test must assert that N items reached the repository, not that `hasNextPage()` returned a boolean. A test that passes by checking implementation details will not catch regressions when those details change.
7. **Use mock HTTP responses for boundary-crossing tests** — Use `MockWebConnection` or equivalent to simulate HTTP responses for pagination, error handling, and multi-page flows. Do not construct domain objects directly and pass them to the method under test — this bypasses the parsing layer and hides integration bugs.
8. **Tests must be hermetic** — Each test must clean up its own side effects. Use `vi.restoreAllMocks()` in `afterEach`, not `vi.clearAllMocks()` in `beforeEach`. A spy on `window.confirm` or other globals that leaks across test boundaries causes spurious failures and erodes trust in the test suite.
9. **Use resilient selectors** — Target elements with `data-testid` attributes in tests. Never rely on CSS class names (especially CSS module hashes), DOM structure position, or text content that may change. If you need a CSS module class hash to locate an element, the test is too fragile to survive refactoring. In widget tests, aim the action at the control's interactive element (header, title, or semantics), not at a container that expands to include its children: a key on an `ExpansionTile` covers the expanded body, so a centre tap misses the header and the interaction silently does not happen. When a key is reused on more than one surface of a screen, scope the finder to its surface (`find.descendant`) or give each surface its own key; a bare `find.byKey` reads the first match. When the layout can wrap, a horizontal position comparison does not prove order: assert the structural order (the child list) or a row-aware sequence instead.
10. **A simulator's green test does not enforce the real dependency's constraints** — An in-memory or mocked dependency that omits the real one's limits gives false confidence, and a mock can never falsify an *assumption* about the collaborator it replaces — so give every boundary (datastore, IdP, HTTP) at least one test that exercises the real dependency. When a change depends on a constraint the simulator does not model (e.g., H2 does not enforce Postgres's btree index-row cap, so a 2912-byte unique description inserted fine in tests but aborted the live load; a mocked repository returned every row while the real DynamoDB Query caps at 1 MB; a fake token never expired while the real Cognito ID token did after an hour), add a run against the real system and anchor boundary tests to the real system's measured value, not the code's own constant.

### Prove the Red Before Adding a New API, and Rewind a Skipped Test-First Step

A red test must run and fail for the reason the change addresses. A compile error proves only that a symbol is missing, so for a new API demonstrate the behaviour at a consumer that already compiles (a widget or end-to-end test) against the unchanged implementation before adding the API.

If implementation starts before its failing test exists, do not backfill a test against the finished code — stop and rewind: preserve the diff (`git stash push -- <implementation paths>`), add the test to the pre-change tree, confirm it fails for the intended reason, then reapply the implementation and go green. The stashed RED is evidence that a backfilled green test cannot provide.

### Rewritten Matchers Need Input Classes and an Aggregate Oracle

When a matcher is rewritten for readability (a bitmask replaced by a sort-and-scan, say), the new implementation must be re-verified across every input equivalence class it can receive — duplicates of each position, boundary and ace-low cases, empty and too-short inputs — and against an aggregate count, because a green example suite can miss an entire class the old representation handled implicitly. A `windowed(3)` scan over sorted ranks silently dropped every three-rank run whose middle rank was duplicated (an undercount of 1,056 four-card straights), which examples using distinct or end-duplicated ranks did not exercise; the fix is the missing input class plus an exact count assertion over the whole deck.

### Synchronize on the Event, Not on Wall-Clock Timing

A test that waits for an asynchronous outcome must synchronize on the outcome itself — a bounded poll to a deadline, or an explicit gate/fake the test releases — never sample once after a fixed delay (`sleep 0.3`, a fixed `setTimeout`). Process teardown, signal delivery, and scheduler pacing are asynchronous, so a fixed delay races a loaded CI runner and turns correct behaviour into an intermittent failure.

- **Never assert a fixed sleep's worth of progress.** If the test needs the world to advance, gate on a signal the system emits, not on elapsed time.
- **A bounded wait is not retrying a broken test.** The deadline must be generous enough to absorb scheduling jitter, and the assertion must still fail when the behaviour is genuinely wrong (a process that never dies, an event that never arrives).
- Reproduce the failure deterministically before fixing it — where a flake is environmental, model the slow path explicitly (e.g. a process that exits only after a TERM-triggered delay) so the case is red-by-construction, not red-by-luck.

Example: `scheduler4`'s `tests/process-teardown-test.sh` sampled a killed tree once after `sleep 0.3` and flaked in CI (`survived: 419`). Polling to a deadline is necessary but was not sufficient there: the tree read as alive because the check treated a *zombie* as alive (see the next section).

- **Wait for the state your next step depends on, not a signal that merely precedes it.** A `waitFor` on a mock call resolves before the component's own `await` settles and re-renders, so the next interaction runs against a surface that is still mid-transition. paints-app, 2026-11-24: a project-card name-edit test awaited `onUpdate` being called and then reopened the editor, which flaked on the still-`Saving…` card twice in one session; it now waits for the edit control the next step asserts on.

### A Test Deadline Is a Machine Assumption, Not a Test Budget

A per-test timeout is a guess about how fast the machine is, not a property of the test; inherited from the runner's default it silently encodes the laptop it was written on. A test that awaits nothing cannot hang, so a timeout on it always means the worker was starved — the defect is the budget, and the evidence is the failure's own reported duration.

- Set `testTimeout`/`hookTimeout` (or the runner's equivalent) explicitly, with the reason and the observed worst case recorded beside them, and pin them with a config test so the margin cannot be removed silently.
- Choose between the two cases on evidence, not instinct: work the timeout can bound (a real O(n²), a slow query) is a performance finding about the code; a reported duration far outside the test's normal runtime, or a test with no awaits, is starvation. Read the failure's message before deciding.
- Reproducing a suspected flake means reproducing its condition — extra CPU-bound processes, a cold transform cache, a concurrent gate. Repeating the clean run proves nothing, and an unrealistically saturated machine manufactures a different failure than the one observed.

Example: paints-app, 2026-11-24 — a synchronous jsdom test that normally runs in 1ms was reported as "Test timed out in 5000ms" with a 271s duration while CPU-bound work shared the machine. The suite now sets an explicit 20s budget in `packages/web/vitest.config.ts`, pinned by `tests/vitest-config.test.ts`.

### Liveness Is Process State, Not Existence

A process's PID entry existing is not the same as the process running: `kill -0` (and `process.kill(pid, 0)`) succeeds for a **zombie** — a dead process its parent has not reaped — so a poll-until-dead assertion can hang wherever nothing reaps orphans, notably a container whose PID 1 is not an init. Read the process state and treat `Z` as dead (`ps -o stat= -p <pid>`; both macOS and Linux report `Z`).

- **A test that depends on its environment's reaping behaviour is not hermetic.** The identical assertion passed on macOS (launchd reaps orphans) and on a bare runner (the VM init reaps) but failed in a `container:` CI job whose PID 1 never reaped.
- **2026-10-11:** `scheduler4`'s `tests/process-teardown-test.sh` used `kill -0` for liveness and false-failed three straight CI pushes; the container's non-reaping PID 1 left the killed tree's orphans defunct. Treating state `Z` as dead fixed it; sharing the helper is tracked as B140.

### Enumerate Dependent Tests Before Changing Shared Behavior

Before changing behavior at a shared seam (a command type, an error message, a default value, a response shape), grep the test suite for assertions on the old literal, command, or message and fold those updates into the same change. A 2026-09-11 PR switched `PutCommand`→`UpdateCommand` and sanitized 5xx response bodies; each broke a dependent test the targeted run did not cover, surfacing only at the full gate. Include inline JSON stubs keyed by the endpoint route or response field names — grep the route string and the old field names across every test file, not only the files that import the changed type; a 2026-12-24 cleanup contract change left `SessionPlanningPage.test.tsx`'s inline propose stub on the old shape, which only the full coverage run found.

### A Rendered Model Needs a Test Per Collection and Per Surface

A view for an entity that carries several optional collections (actions, bonusActions, reactions, traits, …) must handle each one and have a test per collection — a parallel branch written field-by-field silently omits one. A shared set rendered by more than one surface (a sheet editor, a selection card, an actions cell, a details dialog) must derive from one canonical projection and be asserted on each surface. The combat actions cell's monster branch rendered attacks/actions/traits/legendary but not bonusActions/reactions, so a Frost Giant's bonus action never appeared; later a character's granted spells were missing from the prepared list, then from Spell Actions, then from the info text because each surface read a different source.

### State-Changing Actions Need Field-Level Assertions

When an action mutates a data structure, assert the specific field that changed — not merely that the action returned successfully. A test proving a delete removes from the intended collection (and not a sibling collection) is the difference between a guard and a formality.

### A Comparison Field Needs an Equal Case Through the Shared Fixture

When a field is added to a comparison, seed it in the fixture builder used by the identical-sources test so the equality path exercises it, and add a second case where it differs; covering only the difference leaves the "no differences" path unproven. The PF2e focus-spell comparison extended `_wgFromBuild` with the Devotion Spells feature so the existing identical-sources test covered equality, then excluded it to assert the `pbOnly` row.

### Every New Branch Needs a Reaching Case, Not Only the Happy Path

Before committing, enumerate the branches the diff adds and name the test that reaches each: a comparator runs only with at least two items, so a single-item fixture covers the map but not the sort; a guard for an empty or undefined input needs a case that supplies one (a group with no slots, a row with no resolved bonus) alongside the matched case; a two-step write (save-then-store, open-then-close) needs an assertion on the order, not just the final value; a callback path belongs in the caller-level test, because the pure helper's test never enters the closure. Example: five commit-tier refusals in one session, each an uncovered branch of exactly this class — a sort comparator exercised by one item, an empty-group guard, an expertise arm with no expertise fixture, a no-slots guard, and a store-after-save order.

### A Multi-Dimensional Constraint Needs a Boundary Test Per Dimension

When a rule constrains several inputs at once — a per-level cap alongside a total, a per-item limit plus an aggregate, a per-category maximum with an overall maximum — test each dimension at its boundary independently, not only the combined outcome. A total-only test stays green while one dimension's limit is wrong: the prepared-spell limit is both a total (six spells) and a per-level cap (four of any one level), so only a per-level boundary case — a fifth spell crowded onto an already-full level — actually exercises the second constraint.

### Assert the Rendered Outcome, Not the Property Meant to Produce It

A test that asserts the property set to achieve an effect (a `textAlign`, a colour, a flag) can pass while the effect is absent, so assert the observable outcome itself — for layout, the rendered geometry (centres, sizes, ordering). In 2026-10-11 a heading carried `textAlign: center` inside a `Flexible` that shrank to its content width, so the flag's test passed while the heading sat visibly left of centre; a geometry test asserting the cell centre equalled the column centre was what actually held it. Reinforced 2026-10-18: `ExpansionTile`'s default centre alignment centred every row when section cards became collapsible, and a header-height change produced no visible difference because the card's top padding dominated the composed gap — assert left alignment and the measured gap, not the property you adjusted.

### An Accessible Name Is a Screen-Scoped Identifier

A control's accessible name identifies it among that screen's controls, so verify it is unique there before choosing the wording: two fields answering to one name make the screen ambiguous for assistive technology and make every name-based query fail with "found multiple elements". On 2026-11-23 a new in-place rename field labelled "Component name" collided with the library screen's existing "Component name" creation field, and only the whole-screen test caught it; the field became "Rename component". The collision also arrives from the other side — when a section heading's text equals a field's label, `aria-labelledby` counts as a label, so `getByLabelText` matches both, and the query goes by role plus name (`getByRole('combobox', { name })`) rather than by label text.

### An Exclusive State Must Assert the Excluded Surface Is Absent

When two surfaces are mutually exclusive — onboarding vs the app, loading vs content, error vs result — a test that only asserts the intended one is present can pass while the excluded one is also mounted and doing work. Assert both sides: the intended surface exists **and** the excluded surface does not (and, where it matters, that the excluded surface's side effects did not run). In 2026-11-06 scheduler4's first-login test asserted the setup wizard rendered but not that the calendar was absent, so the calendar mounted behind the wizard and fetched `/availability`, which 404s until the profile row exists; the regression test now asserts no `calendar-view` and no `/availability` request before setup completes.

### The Default Fixture Must Represent the Ready State

A shared test fixture's default must model the normal, ready production state; make exceptional states explicit per test. If the default is an incomplete or degraded state, most tests silently exercise the exceptional path and normalise its defects. In 2026-11-06 scheduler4's `setupMockFetch` returned a profile without `isSetupComplete` by default, so the calendar rendered behind the setup wizard in most App tests and the first-login 404 stayed invisible; the default now returns a completed profile and each onboarding/failure test overrides it.

### Count-Labelled Lists Must Prove Reachability

When a UI shows a count and a list, assert that every item is reachable, not merely present in the widget tree — a nested constrained scroll can clip rows while the count and widget-presence assertions stay green. On 2026-10-20 the PF2e actions card said 105 actions but an inner 360px scroll clipped the list; the fix removed the bound, and the guard is a scroll-to-the-last-row reachability test.

### Prove a Mechanical Move Is Lossless

When moving code between files (extracting a module, splitting a test file, relocating helpers), prove the move by equality before trusting the suite: assert the moved block is byte-identical to its source and that the set of declared names is preserved (no additions, removals, or duplicates). A green suite alone can hide a silently dropped case or a stale import; the compiler's warnings, not textual occurrence counts, identify unused imports. In the 2026-09-18 B017 split, seven moves each passed a byte-identity assertion plus a test-name multiset check (126 = 126) before the gates ran.

### Extraction Preserves the Consumer's Contract

When extracting code from an existing consumer into a shared module or library, the consumer's test suite is the behavioural contract: run it against the extracted code and preserve every behaviour it exercises — including defensive ones the type system calls impossible. Extracting `getItem`/`updateItem` into `@sxh62/dynamo` dropped the source's `result?.Item` guard; only the consumer's suite (whose mock resolves `undefined`) surfaced it.

### Prove a Characterization Guard Can Fail

A test written against already-correct behaviour — a regression guard, a migration equivalence check, a snapshot of existing behaviour — cannot produce a RED, so its green is not evidence that it guards anything. After writing it, deliberately break the thing it protects (a one-line mutation of the production path) and confirm the test fails, then revert and confirm green. A 2026-09-18 URL-identity guard over captured scraper URLs only became meaningful once changing the product-row URL path from `/product/` to `/products/` made it fail.

### Full-Flow Integrity Tests

For any create/edit/save workflow, add a test that drives the complete cycle — submit, process, persist, navigate back — and asserts the payload is identical and in the same order. Step-local tests pass while the round-trip silently reorders or mutates data. When the persisted record carries **derived** data (a computed sheet, a projection, a rendered value), re-derive it at read rather than freezing the snapshot, and have the round-trip test change the **source** between the first persist and the reload so the re-derivation is actually exercised — a hand-built fixture with the derived value already present proves nothing, and a manual field-by-field refresh silently omits fields added later. Round-trip **every** state-bearing field, not a hand-picked subset: a field added to the model but omitted from the serializer resets silently on reload, so build the round-trip from a fully-populated instance — a test with its own fixed fixture list will not include a field added later.

### Fixtures Must Mirror How Production Produces Derived Data

A fixture for derived or server-computed data must be produced the way production produces it, not hand-built in the shape the assertion expects, or the suite proves the wrong model and actively hides the defect. A Fey Touched test stored server-computed grants in the character's `preparedSpells`, so green tests confirmed a state the server never sends while the real prepared list omitted the spells; drive the fixture through the same derivation path (or use the real service) and assert the user-visible surface. A fixture must also satisfy the type's invariants, not just the fields the assertion reads: a cast or hand-built object asserts everything the type promises, so when production starts reading a field the fixture omitted, the failure surfaces inside the producer rather than at the fixture.

### A Changed Read Path Needs the Previous Persisted Shape

When a read path changes implementation — adopting an ORM/entity layer, replacing a parser, moving validation from application code into a framework — pin the previous persisted shape at the new boundary with a test, because the old layer's defaults and tolerance do not automatically survive the swap. A field defaulted by the previous read schema can become required under the new one and make every legacy row unreadable while the suite stays green on current-shape fixtures; the fixture must be a real pre-change row (attributes deleted, nulls included), not a hand-built current row. In paints-app, replacing `PaletteSchema.parse` (which defaulted `notes` to `''`) with dynamodb-toolbox entities made every pre-rename palette fail the whole list query, and only a repository test using the old `description`-only row caught it.

### A Cross-Boundary Identifier Set Is Part of the Contract

When the same identifier set is maintained on both sides of a boundary — a client card enum and a server validation schema, a request enum and a database check — the boundary is a contract: derive one side from the other or add a conformance test comparing the complete current set, and exercise the write path with that set rather than a fixture recalled from an earlier version. The player-view layout server still listed the removed `resources` card and omitted `turnSequence`/`skills`/`abilityScores`, so every save containing the new cards was rejected while the route tests stayed green on stale fixtures; the app looked like it had lost the layout on refresh. The conformance test must compare the whole set, because a fixture that omits the new value confirms the stale contract rather than the production payload.

### A Source-Neutral Field Needs a Per-Origin Identity Test

A field on a source-neutral model must be asserted for every origin the model accepts, because a parser that reads one source's flat shape silently defaults the others. The PC roster showed Level 1 for every PF2e character until `playerCharacterFromJson` mapped level, species and class from the snapshot or build; the test now uses a level-2 PF2e origin. A repeated row must also be tested with the same label at two source indexes (the same prepared spell in two slots), because a key built from the label collides in the widget tree.

### Pin the Visual Target Before Tuning Spacing

A style request without a target is unbounded; measure a reference gap, token or screenshot before adjusting spacing, then assert the measured geometry. Equipment row spacing changed four times in one session before a measured gap and a 0.8 checkbox scale settled it.

### A Layout or Style Claim Needs a Renderer

Without a renderer, style assertions are unfalsifiable: jsdom does not paint, so a test can pass while the element is invisible. Tree connector lines were "verified" in a jsdom suite and shipped absent, because the rules relied on a positioned span that nothing under jsdom computes. When the claim is visual (a connector, a sticky header, a colour, an alignment), render the markup against the stylesheet in a real browser and keep the artefact, then assert on it — a screenshot's existence, size and signature at minimum, a sampled colour where the claim is a colour. Three constraints: author the fixture against the stylesheet's own selectors when CSS modules hash class names at build time (the check is about the rules, not the hash); fail loudly with the fix when no browser is present (point at `CHROME_PATH`) rather than skipping — a missing renderer means the claim is unverified, not verified; and when a fixture inlines several sheets, load the shared base sheets before the module sheets, because a shared rule loaded after its module overrides that module's own media queries (a list screen's 900px stacking rule lost to a later base padding rule until the order was fixed, after which the render was pixel-identical). When the claim is that a refactor did not change appearance, render the fixture **before** the change and keep those images: "pixel-identical" is then a byte comparison against a real baseline, and no amount of after-the-fact reasoning can replace it — paints-app captured eight baselines first, and `cmp` proved both screens unchanged at 375 and 1280. Composition: render on demand for the feature, and keep the hermetic discovery/failure paths in the permanent suite.

### A Layout Assertion Covers Every State of the Control It Aligns

A layout claim that "the two sides line up" is proven only for the state its test renders: if the aligned control is hidden, disabled or absent in another state, that state leaves a different gap and the assertion never sees it. Test every state that changes the control's presence, and when a new alignment requirement depends on a sibling control, reconcile the earlier rule that hides it (rpg_prep_tool, 2026-12-24: bottom-aligning the Session planning Journals and Clean up session rows passed in a both-journals fixture while the side with an unset journal dropped the whole action row and reserved no space; the button became always-visible but disabled until both journals are set).

### A Shared Primitive's New Visual State Asserts the Token That State Adds

When a shared primitive gains a visual state — a selected pill, a disabled row, a validation error — assert the token or class that state contributes, and include the combination of states the design actually uses. In 2026-12-06 the compact game-system pill applied `compact` before `selected`, so every compact toggle rendered outlined while the tests asserted presence and `aria-pressed`; the user reported the active system was not gold. Presence and ARIA state do not prove a visual affordance exists. Where the harness resolves styles, assert the computed outcome as "A Layout or Style Claim Needs a Renderer" requires; where it does not, assert the class/token the state adds.

### Never Drive an Action That Unmounts Its Own Modal in a Screen-Level jsdom Test

A screen-level jsdom test that clicks a selectable row whose handler closes the surrounding `Modal` hung a Vitest worker at ~100% CPU with no output (2026-12-06; root cause unestablished, the standalone dialog test and the cancel path both pass). Cover the selection in a dialog-level test, unit-test the write handler, and use screen-level tests only for paths that leave the modal mounted. Revisit if `Modal` or the row primitive changes.

### Verify Algorithm Scenarios Before Implementing

Before implementing a sorting, ranking, or volume-sensitive algorithm, restate the expected output for realistic scenarios (small change, large jump, multiple moves) and confirm before coding. Otherwise the implementation encodes the wrong definition of the goal.

### Parsing User-Supplied Delimited Data

User-supplied CSV/TSV can contain free-text fields with embedded newlines; never split rows with a naive `split(text, "\n")` — use a state machine that tracks quote state and handles escaped quotes (`""`). Test with a literal multiline quoted field plus a following normal row to prove the row boundary resets.

### API Pagination

**Verify the actual pagination mechanism before implementing** — Check HTTP headers AND response body structure with a real request (curl). Do not assume Link headers exist solely because the API is from a known platform (Shopify, etc.). Test with a real endpoint.
**Prefer response body pagination detection** (product count, next-page token) over HTTP headers when the body is already parsed for data extraction. An extra network dependency on headers is fragile.
**Pagination tests must use mock HTTP responses** that simulate multiple pages (e.g., MockWebConnection) and verify all pages were processed, not just that `hasNextPage()` returned a boolean.

### Property-Based Testing

Example tests are existential — they prove an outcome for the inputs chosen. A
contract is universal. For any function that carries an invariant or a
postcondition, add a property test over generated inputs that asserts the
property holds for all of them (Hypothesis for Python, fast-check for JS/TS,
StreamData for Elixir; the framework matters less than the property), and
generate the precondition-violating inputs separately to prove the function
rejects them at the boundary.

- **Assert the invariant, not the example** — "reordering rows of equal rank
  leaves the score unchanged" is a property; an example test cannot show it holds
  beyond the cases written down.
- **Preconditions are inputs too** — the property set must include the rejection
  path: invalid input is refused at the edge, not silently coerced.
- **Shrinking matters** — a property test that cannot report a minimal
  counterexample is stated too broadly to be useful.
- **No framework is not an excuse** — where a PBT library is unavailable or
  unwanted, a seeded PRNG plus a small generator is enough (mulberry32 is ten
  lines), and the generator gets its own test asserting it only emits inputs the
  model permits. A seed makes a failure reproducible: "seed 21" is a bug report,
  "it failed once in CI" is not.
- **Examples can pass while the property fails** — in 2026-11-20 (paints-app) the
  documented invariant "a component is ordered before its parts" held for every
  hand-written example because they listed parents first; contributions listed
  child-first put a part ahead of its assembly, and only the seeded property test
  over random DAGs caught it. When prose states an invariant, the example tests
  are not evidence that it holds.

See the `design-by-contract` skill for what each contract means and how far it
can be pushed into the type.

### Port Conformance Suites

When a port has more than one implementation (a production adapter and a test
double), write **one** conformance suite that exercises the port's precondition,
postcondition, and invariant, and run it against every implementation. This is
the coverage-analog for contracts: an adapter's own example tests prove nothing
about substitutability, and the conformance suite is the concrete artifact behind
the LSP variance rule.

- Assert the contract, not the adapter's internals — the same assertions must
  pass for the real adapter and the double.
- Include the rejection path: a precondition violation is refused consistently by
  every implementation.
- If a port has a single implementation and no double, document the contract on
  the port and defer the suite until a second implementation exists.

See the `design-by-contract` skill for the LSP criterion and the backend
translation.

### A Parity Claim Is an Assertion Diff, Not a File List

When one client is being ported to another (a Flutter app to a web app), a screen
is "ported" only when every user-observable behaviour its **Dart test asserts** is
reproduced on the new client — proven by comparing assertions, not by a
replacement file existing. A checklist that names source files per row, or reads
one build method, marks a screen Ported while its behaviour is missing: a test-
assertion comparison across six surfaces once found 53 gaps on rows all marked
Ported. Do not derive a row's status from the file tree; derive it from the test
bodies, and keep a per-screen audit (behaviour, evidence both sides, class) as
the instrument.

### Coverage Strategy

**Focus on line coverage only** — Branch, function, and statement coverage are secondary metrics. Line coverage is the primary measurable target.

**Changed lines ship covered — the package total cannot see a rewrite** — Every statement that *starts* on a line the diff adds or modifies must have executed at least once, and a changed measured file with no coverage entry counts as uncovered. The package percentage hides this by construction: a rewritten function sits at 0 % while its siblings carry the average above the threshold. Measure it per stack — istanbul `coverage-final.json` (`statementMap` + `s`) for vitest/JS, `DA:<line>,<hits>` in `lcov.info` for Dart/Flutter — and fail the diff rather than the package. A report older than the newest changed source it would judge is a **failure, not an input**, because a stale report can pass an uncovered line as covered, the dangerous direction. Template: `skills/project-scaffold/scripts/check-changed-line-coverage.ts`. Never soften it to a ratio.

**Where the project also configures branch (or function/statement) thresholds, check them in the same run** — the changed-line gate judges statements only, so a branch-heavy new handler can cover every changed line and still drop the global branch percentage below the configured threshold: the assistant edit tools covered every line yet left branch coverage at 94.83% against 95% until the error-path tests were added (2026-12-23, rpg_prep_tool). Read the whole coverage summary — branch percentage included — after the final full run and add the refusal/error-path cases before closing the task.

**An invariant-unreachable guard fails the line gate; write the positive guard** — A defensive `if (x === undefined) return;` puts a `return` statement on a line no test can reach when the surrounding invariant guarantees `x`, so changed-line coverage refuses it even though the condition line executed. Write the positive form instead — `if (x !== undefined) { … }` — so the tested (defined) path is the body and the condition line is the one coverage judges, or prove reachability with a case that supplies the undefined input. Example: a turn-restore `if (snapshot === undefined) return;` was unreachable because a rewind success implies a pushed snapshot; rewriting it as `if (snapshot !== undefined) { … }` passed the gate with no behaviour change.

**Iterate the uncovered line with the targeted suite; run full coverage once, staged** — When changed-line coverage names a specific uncovered line or branch, run only that test file (`vitest run <file>`) while you add the covering case, and invoke the full coverage command once at the end against the staged tree. Re-running the whole workspace suite after every edit multiplies a ~90 s gate by the number of iterations (seven runs ≈ ten minutes in one session) for no extra information, because the refusal already names the lines. **Never pass `--coverage` with a narrowed include/filter**: the changed-line gate judges a report fresh by mtime against the changed sources, so a partial report written to the canonical path looks newer than the code and the gate judges the diff against a report that omits files (it reported a covered line as uncovered, then a tested file as "no coverage entry" — 2026-12-18, rpg_prep_tool). Write only the canonical full report to its path. Author the guard, refusal and error branches in the task's RED test set up front for the same reason — the uncovered lines a first coverage run finds then need no iteration (2026-12-23, rpg_prep_tool: four tasks each paid two extra full runs for branches added after the report).

**The commit hook is the full gate; a manual run before it is preflight only** — A full suite plus coverage run by hand and then again by the commit hook pays for the same measurement twice, at 90–120 s each. Between edits run only the affected test file; before the commit run preflight (format, lint, type-check) and let the hook be the single full run — on 2026-12-12 three tasks paid roughly eight minutes twice over in `rpg_prep_tool` and nine in the plugin repo for no extra information.

**Coverage obligation follows the import graph, so a test belongs with the code it rules on** — A coverage tool measures every file a test's module graph reaches, attributing them to the project that ran the test. A conformance test placed outside the package (a repo-level `scripts/` suite) that imports package source therefore pulls that source into the outer project's denominator with only partial coverage, and the threshold fails for a reason unrelated to the code. Keep a rule's test in the package that owns the rule; where a repo-level suite must compare across packages, read the other package's sources as text rather than importing them.

**Multi-package average, not per-package minimum** — When a project has multiple packages, the 95% target applies to the **average line coverage across all packages**, not to each package individually. This allows strategic allocation of effort.

**Maximize easy wins first** — When improving coverage across multiple packages:
1. Get packages closest to 100% to 100% (smallest effort, highest return)
2. Then work on the next closest package
3. Leave the hardest package for last — the easy wins from other packages reduce how much the hardest package needs to improve

**Do not assume packages above the target are done** — A package at 98% may be easier to bring to 100% than a package at 85% is to bring to 90%. Always evaluate the effort required before deciding where to focus.

## Boundary contracts

Unit tests with mocked collaborators do not verify the edge they mock. Apply `boundary-contracts`: every edge needs one contract that runs the real code on both sides and enumerates its surface; a check meant to catch an omission (route, field, binding) must enumerate the expected set, not sample examples. Conformance suites are the model — run the same suite against every real implementation, including the production one.

