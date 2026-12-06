---
name: retrospective
description: Analyze the current session to identify lessons learned and record them at the right layer — docs/incidents.md (default), the AGENTS.md contract (rare), a skill, or a mechanism. Use when the user says "run retrospective", "reflect on session", "do a retrospective", or "let's do a retrospective".
---

# Retrospective Skill

## Purpose

Analyze the work done in the current conversation context to extract lessons learned — both positive and negative — and record them at the right layer, to prevent recurrence of defects, reinforce good practices, and keep the always-loaded prompt small.

The five destinations:

- **`docs/incidents.md`** — the default. Tool gotchas and dated findings. Not loaded into the prompt; retrieved by grep when a class of problem recurs.
- **Contract (`AGENTS.md` in the shared config)** — only rules that apply every turn, cannot be enforced mechanically, and are non-obvious. Hard budget: 200 lines.
- **Skills** — standards and playbooks that apply when a situation arises.
- **Mechanisms** — hooks, lint rules, CI gates, scripts. The preferred destination for any recurring failure class; prose is the last resort.
- **MONITOR** — a real finding that does not yet justify its own cost. Record the principle in the incidents store with an explicit **trigger** (the observation that would escalate it), put nothing in the tracker, and re-check the trigger in the next retrospective's Effectiveness Audit. A monitor verdict that recurs past its trigger becomes a mechanism proposal, not another monitor. Forcing every finding into "build it" or "capture a task" is how a retrospective manufactures infrastructure work nobody asked for.

### Paths and integrations

This skill runs in several projects on several machines, so nothing below hard-codes a path or a tool that may be absent. Resolve these before use:

- **`<config>`** — the shared agent configuration directory that contains this skill's `skills/` parent (wherever the agent loads globally-shared rules from on this machine). Every path written as `<config>/…` is relative to it.
- **The incidents store** — `<config>/docs/incidents.md`, unless the project keeps its own `docs/incidents.md` (or a store its `AGENTS.md` names); record project-scoped findings there and reserve the shared store for lessons with no project home. It is **shared by every project on this machine**, which drives one rule: an entry never carries a tracker id. Work ids are per-project by definition, so a qualified id is meaningless in another project's checkout; describe the outstanding work in the entry and let the tracker stay the tracker.
- **PCP** — optional. When the project exposes the `pcp_*` tools, capture backlog items with `pcp_capture`; when it does not, record them in whatever tracker the project actually uses (issue list, TODO file) and say which in the summary. Do not invent a tracker that is not there.
- **The config directory is often a git repository of its own** — when it is, commit and push the changes there as soon as they are green; do not leave them uncommitted on the assumption they are outside version control. The checkout is shared with every other session and command, so an unrelated `git add -A` can sweep uncommitted work into someone else's commit and a swept change is owned by nobody — on 2026-11-24 a completed fix sat uncommitted here and was carried into an unrelated commit, which was then reset away.

### Session Definition

A "session" is the span of conversation since the last retrospective was run, or since the start of the current conversation if no retrospective has been run yet. If the context window has rotated and earlier turns are no longer accessible, limit analysis to what is available in the current context. Do not fabricate or assume details from lost context — note "insufficient context" if needed.

## Process

### Step 1: Analyze Current Context

- Review the messages available in the current conversation context window.
- Identify what was worked on, what bugs were found and fixed, what design decisions were made, and what process feedback was given.
- Explicitly look for **both** problems and successes — what went well is as important as what went wrong.
- Look for explicit mentions of "the problem was...", "I found the issue...", "the bug was...", "I learned...", "we learned...", and any user feedback about the process itself.
- **Mandatory question — did this session add a second mechanism for a concept that already existed?** A twin route, a second quantity map beside an existing one, a write model and a read model for the same shape, a second persistence helper, a second row builder. If yes, that is a **process failure in this session**, recorded as a defect here regardless of green gates — not a refactoring opportunity to note and move on. The mechanism belonged in the same change as the feature.
- **Mandatory question — did the user have to intervene to get existing duplication consolidated?** If the consolidation only happened because the user demanded it, name that as the finding. Detection and ownership are the agent's; a backlog item the user had to invent is a failure to surface, not a scheduling gap.

### Step 2: Run Structural Debt Scan (software projects only)

If the session's project is a **software project** (a codebase with source files that can be scanned — not a docs-only or config-only repo), run the **structural-debt-auditor** skill alongside the session analysis:

1. **Run the scan** on the project:
   ```
   node <config>/skills/structural-debt-auditor/scripts/structural-debt-scan.mjs [project-dir] [--json]
   ```
   If the project does not have source code the scanner supports, skip this step and note why. The bundled scanner only extracts TypeScript; for Kotlin/Java use the Kotlin extractor referenced in the `structural-debt-auditor` skill — a scan reporting "0 declarations" on `.kt`/`.java` is an unsupported-language result, not a "no duplication" result. In a monorepo, pass the source root (for example `packages`) rather than the repository root, and confirm `totalDeclarations`/`fileCount` are non-zero before trusting a ratio; a repo-root scan can report 0 declarations, which is a silent clean.
2. **Apply the evidence gate** to every candidate (see `structural-debt-auditor/references/evidence-gate.md`): verify at the source that the same-named declaration is truly the same shape with the same ownership; downgrade intentional duplication (different security contexts, divergent evolution paths, deliberate decoupling).
3. **Treat each verified candidate as a finding** — it feeds the same pipeline as defect and positive findings: it gets generalized to a principle in Step 3, checked for coverage in Step 4, reported in the summary (Step 5), and becomes a backlog item.
4. **Record the ratio** in the retrospective summary as a baseline for the next retrospective — a rising ratio between retrospectives is itself a finding ("structure is diverging"), even if no single candidate is severe.
5. **Reconcile the ratio against the session's actual work.** A clean ratio is a measurement, not a verdict. If the session's changes were mostly consolidation, or a second mechanism appeared without any candidate, the ratio was a **false negative**: report it as the session's most important finding and emit a scanner-improvement item, because the instrument cannot see the class that is costing the time (semantically parallel mechanisms — owner/token route pairs, write/read models, per-surface row builders — differ in names and layers, so declaration- and block-level comparison reads zero).

The scan catches the _missing abstractions_ the session analysis cannot see: duplicated types, helpers, and boilerplate that accumulate silently across files because per-diff review ratifies the existing baseline. A retrospective that only analyzes the session's changes will keep finding the same class of symptom; the scan is what surfaces the underlying structure.

### Step 2b: Development Cycle Speed (mandatory in every retrospective)

Every retrospective must include a speed analysis, even when the session went well. The goal is to find the mechanisms that make the next session finish sooner, not to narrate the work.

1. **Measure the phases.** From the context, state the wall-clock cost of the three most expensive phases. Typical phases: the pre-commit/full gate, repeated gate re-runs after a close, deploy/CI waits, test or coverage iteration, research/tool discovery, and rework caused by a reversed decision. If exact times are unavailable, give a bounded estimate and say it is an estimate.
2. **Rank by total cost, not by single occurrence.** A 30-second step run twenty times costs more than a one-off five-minute wait. Multiply frequency by duration.
3. **For every cost above two minutes total, name a mechanism.** Speed findings take the same destinations as every other finding: a hook, a staged-file gate, a cached or affected-only test run, a background wait, a script, or a skill rule. Prose is the last resort. If the right fix is a contract change (e.g. moving the full suite from pre-commit to CI), say so explicitly and treat it as a mechanism proposal.
4. **Check whether any wait was avoidable by ordering.** A gate run after `pcp_done` that fails, a visual claim made without a renderer, a migration applied before the code that stops reading it, or a decision reversed after implementation are ordering costs. Each one is a candidate for a checklist step or a helper script, not just a note.
5. **State the single biggest speed cost and its proposed fix** in the summary. Track whether the previous retrospective's speed fixes landed and whether the same cost recurred — recurrence means the fix was documentation, not a mechanism.

### Step 3: Identify Defect Pattern and Positives

- **If a defect/bug was found and fixed in this session:**
  - Run the full 5-tier **Five Whys** analysis.
  - Document: root cause, the missing/insufficient test, the process gap, the guidance gap.
- **If no defect was found** (just feature work, refactoring, or discussions):
  - Skip Five Whys.
  - Extract lessons learned from the conversation.
- **Always also analyze positives** — for each significant positive outcome:
  - Run the full 5-tier **Positive Amplification Analysis**.
  - Document: the enablers at each layer (direct, practice, preparation, mindset).
  - The goal is to identify what to _repeat and reinforce_, not just what to fix.
- **If both a defect and a positive outcome occurred** (common): run both analyses independently.
- **At the end of analysis** — for every significant finding (defect root cause, positive enabler, lesson learned):
  - Formulate actionable backlog items: concrete tasks that can be executed in a future sprint.
  - See "Backlog Generation" guidelines below.

### Step 4: Generalize Findings to Principles

Before filtering or writing entries, generalize each finding:

**For each finding from Steps 2–3 (structural-debt candidates, defects, positives), state the underlying principle** that produced it. A principle is a stable rule that, if followed or violated, explains the finding. The same principle should apply to a different scenario with different tooling.

Examples of principles vs findings:

| Finding (narrow)                            | Principle (general)                                                          |
| ------------------------------------------- | ---------------------------------------------------------------------------- |
| "Forgot `--mode=mono` on SST dev"           | "Infrastructure config requires tool-specific syntax, not general reasoning" |
| "Shell quoting bugs in start.sh"            | "Infrastructure config requires tool-specific syntax, not general reasoning" |
| "Wrong `$interpolate` syntax in SST config" | "Infrastructure config requires tool-specific syntax, not general reasoning" |
| "API test used wrong field name"            | "Test assertions must reference the actual data, not assumptions about it"   |
| "Validation didn't catch null URL"          | "Every required field needs both a set and an unset test"                    |

If two or more different findings from this session (or from recent retrospectives) map to the same principle, propose **one entry for the principle**, not one per finding.

If a finding does not generalize to a principle that would prevent a different class of defect, it is likely a one-off — discard or move to backlog.

### Step 5: Choose the Destination, Then Check Principle Coverage

- Read all three stores: `docs/incidents.md` (entry archive), `<config>/AGENTS.md` (contract), and the relevant `skills/*/SKILL.md`.
- For each **principle** identified in Step 4, choose its destination first:
  - **MECHANISM** — can be enforced by a hook, lint rule, gate, or CI check. Do not write prose; emit a backlog item instead.
  - **CONTRACT** — must hold every turn, cannot be enforced mechanically, and is non-obvious. All three must hold; the contract file states this admission test.
  - **SKILL** — a situational standard or playbook. Patch the relevant skill.
  - **MONITOR** — a real finding whose cost is not yet justified: record it as an incident entry whose body carries the trigger that would escalate it, capture no task, and re-check the trigger next retrospective. This is a legitimate verdict, not a deferral to be re-argued.
  - **INCIDENT** — everything else. This is the default destination: `docs/incidents.md`.
- Then check coverage _within that destination_: search for the same **principle**, not the same wording. Two entries may have different titles but the same governing idea.
  - Already covered: **do not add a new entry.** Propose a refinement that clarifies scope (a sentence, or this session's example).
  - Not covered: propose a new entry (or a contract/skill line, per the destination), carrying a status tag — `[ENFORCED]` (name the covering gate), `[EXPIRED]`, or `[KNOWLEDGE]` (a gotcha/principle with no enforceable mechanism by design). If a mechanism is identified but not built, the open work is a tracker item, not a prose tag: capture it in the project's tracker and describe it in the entry — never as a tracker id, because this store is shared across projects and a per-project id means nothing in another checkout. An entry that asserts a rule without a tag is a leak and must be resolved before the summary is presented.
  - Contradicted: mark the old entry for removal or amendment.
- **Compression scan:** If 3+ incident entries from different sessions express the same principle, propose merging them into one and archiving the surplus.
- **Recurrence check:** If an incident's failure class recurs despite being documented, the gap is enforcement, not documentation — emit a mechanism backlog item rather than another entry.

### Step 5b: Promote the Mechanism, Not the Lesson

A lesson's destination is not the same question as where the artefact belongs. When this
session built a gate, hook, script, wrapper or template to solve a problem, a sentence in the
project's `AGENTS.md` does not carry it — the next project rebuilds the same thing, and the
improvement never leaves the checkout that paid for it.

For **every mechanism the session added or changed**, answer one question and record the answer:

- **Project-only** — it names this repository's packages, routes, modules or tracker. Say why,
  and stop.
- **Shared** — it is a pattern any project of this shape needs (a gate wrapper, an exclusive
  lock, a staged-tree receipt, a coverage checker, a push tier). Then, in the same session:
  1. Copy the artefact itself into `<config>/skills/<skill>/scripts/` or `templates/`, with a
     one-line provenance header naming the source project and date.
  2. Reference it from the skill's required-gates section **and** its template table — a
     script sitting unreferenced in `templates/` is not a mechanism anyone will adopt.
  3. Update the conformance checker (`check-gates.sh` or equivalent) in the same change, so a
     project that adopts the new shape is not reported as having an absent gate.
  4. Name the source project and what the shared version replaces in the summary.

Promotion is recorded even when permission to edit `<config>` was not granted: the summary
states the artefact, the skill section it belongs in, and the project it came from, so the next
session can finish it. The failure this step exists to stop is a real, tested mechanism living
only in the project that discovered the need.

### Step 6: Effectiveness Audit (closes the loop)

Before presenting the summary, audit the previous retrospective's outputs. This is what makes the process a loop rather than a document generator:

- **Report every incident entry that names outstanding work**, with its age: verify the work is still open in whichever tracker owns it, and that the entry's rule is not actually enforced. An entry carrying a per-project tracker id is itself a finding when this store is shared, because that id cannot be resolved from another project — describe the work instead. A dangling reference (item closed or dismissed) is the finding — resolve or drop the entry. The tracker is the single place open work lives; an incident entry must not park unbuilt enforcement as prose.
- **Verify every `[ENFORCED]` claim** by reading the covering artefact: the hook exists and is not stubbed, the lint rule is configured, the CI job triggers, the test is present, and the guard is **loaded in the context it protects** (a function sourced only from `.zshrc` is absent from a non-interactive shell, so its self-test must exercise the real entry point, not an explicit `source`). A gate that has been disabled or removed since the claim is a finding.
- **Check recurrence** — for each documented failure class, state whether it occurred again since the entry's date. Recurrence means the documentation did not change behaviour: require the mechanism (backlog item), do not write another entry.
- **Re-check each MONITOR trigger** — for every entry recorded as a monitor verdict, state whether its trigger has been observed. Observed means it is now a mechanism proposal with a measured cost; not observed means it stays a monitor, and it is not re-argued from scratch.
- **Flag leaks** — any entry asserting a rule with no mechanism and no status tag. Resolve each as enforcement, `[EXPIRED]`, or a justified knowledge entry.
- **Report the audit** in the summary under its own heading, before the proposed changes.

### Step 7: Present Summary

Show the user a summary BEFORE confirming. The summary must include:

```
## Retrospective Summary

### Session Overview
[Brief description of what was worked on, with time boundary noted]

### Structural Debt Scan (software projects only)
[Duplication ratio, list of verified candidates with pattern_signature, candidates downgraded as intentional, ratio vs previous baseline]

### Effectiveness Audit
[Previous retrospective's outputs: which mechanisms landed, which referenced backlog items remain (with age), which failure classes recurred since, and any rule-bearing entry with no mechanism and no tag (a leak)]

### Development Cycle Speed
[The three most expensive phases with durations or bounded estimates, ranked by frequency × duration; the biggest cost and its proposed mechanism; which previous speed fixes landed; any cost that recurred]

### What Went Well
1. [Positive practice or good outcome]
2. ...

### Defect Analysis (if applicable)
[5 Whys analysis or note that no defect was found]

### Positive Analysis (if applicable)
[Positive Amplification Analysis or note that no notable positive was identified]

### Lessons Learned
1. [Lesson 1 and where it should go: global/local]
2. ...

### Global Promotion
[Every mechanism this session added or changed: project-only (with the reason) or shared —
the artefact promoted to `<config>/skills/…`, the skill section that now references it, and
the source project]

### Backlog Items
1. [Actionable task 1 — e.g., "Add NOT NULL constraint to products.url"]
2. [Actionable task 2 — e.g., "Set up automated schema validation in precommit hook"]
...

### Monitoring
[Findings recorded with a trigger instead of a task: the principle, why it does not justify its cost yet,
and the observation that would escalate it next time.]

### Duplicate / Stale Entry Check
[Notes on existing similar content, entries to update or remove]

### Cross-Skill Impact
[Note if any other skill files (XP Craftsman, etc.) need updating]

### Proposed Changes
- docs/incidents.md: [entries to add, merge, or archive]
- Contract (global AGENTS.md): [only findings that pass the admission test]
- Skills: [skill files to patch, with the specific rule]
- Mechanisms: [hook/lint/CI backlog items — the enforcement route for recurring classes]
- Local AGENTS.md: [what to add, update, or remove, if applicable]
```

Wait for user confirmation before proceeding.

### Step 8: Apply Changes (after confirmation)

If user confirms:

- **Add, update, merge, or archive** entries in `docs/incidents.md` (`<config>/docs/incidents.md`) as proposed. When updating, replace the entry in place. When merging, keep the surviving entry and archive the surplus under the archive heading at the bottom of the file.
  - **If `<config>` is a git repository** (it usually is), commit and push the changes there — do not leave them uncommitted or assume they are outside version control.
- **Contract changes are rare** — touch the contract (`<config>/AGENTS.md`) only for findings that pass the admission test (applies every turn, cannot be enforced mechanically, non-obvious). The contract has a hard 200-line budget; anything that pushes it over must displace something else.
- **Add, update, or remove** entries in local AGENTS.md (`./AGENTS.md`) if in a project with a local AGENTS.md.
- **Update skill files** if the lesson reveals a gap in a skill (XP Craftsman, RPG Master, etc.). Propose the specific edits to the user.
- **Mechanisms** — a recurring failure class becomes a backlog item for enforcement (hook, lint rule, CI gate, script), not a prose entry. When the session already built the mechanism, promote the artefact per Step 5b (copy it into `<config>/skills/<skill>/scripts|templates/`, reference it from the skill, update the conformance checker) instead of capturing it as future work.
- **Capture backlog items** — when the project exposes the `pcp_*` tools, call `pcp_capture` with a clear title and optional context; otherwise add each item to the tracker the project actually uses (issues, a TODO file) and name it in the summary. Open work must land somewhere the next session will look.
- Show confirmation that all updates were made.

### Step 9: Compact (every session)

Every retrospective must propose a compaction pass, even if no new entries are added:

- Scan the last 20 entries in `docs/incidents.md` (or all entries since the last compaction).
- Identify any 2+ entries that express the same principle (different titles, same idea) and propose merging them.
- If merging, keep the principle and update the date of the surviving entry to the current date. Archive the surplus entries.
- Also apply the principle-coverage check from Step 5: if a new principle subsumes older entries, those older entries should be archived.
- Also check the contract (`<config>/AGENTS.md`) against its hard 200-line budget: if it is at or over budget, propose what to remove or demote before anything new is added.
- Propose the specific merges and archive actions in the summary for user confirmation.

## Guidelines

### 5 Whys Analysis Template

For each defect found, trace through 5 levels:

1. **Immediate symptom** — What was the user-facing bug?
2. **Direct cause** — What code/behavior caused this?
3. **Design/process issue** — What naming, module, or architectural issue allowed this?
4. **Process gap** — What development step was skipped or inadequate?
5. **Guidance gap** — What principle or rule was missing from team understanding?

The goal is not a single "root cause fix" but a set of complementary investments at every layer of the chain.

**After the 5 Whys, extract the underlying principle** — what rule, if followed, would prevent this class of defect regardless of the specific tool or scenario? The principle is the Level 5 answer stated as a positive action ("Verify generated output by running it") rather than a negative observation ("The generated start.sh had escaping bugs").

### Positive Amplification Analysis (5 Wins)

For each positive outcome, trace through 5 levels to identify what enabled it and how to reproduce it:

1. **Positive outcome** — What specific result exceeded expectations? (e.g., "Found the root cause in 5 minutes instead of an hour")
2. **Direct enabler** — What specific action, tool, or piece of information directly produced this outcome? (e.g., "Querying the database directly confirmed zero null URLs")
3. **Practice/process enabler** — What habit, workflow step, or convention made that action natural to take? (e.g., "The investigation traces through all layers before reaching a conclusion")
4. **Preparation enabler** — What earlier investment made that practice possible? (e.g., "Direct psql access was set up and credentials documented")
5. **Mindset/principle enabler** — What underlying value or principle drove those investments? (e.g., "Empirical verification over assumption — trust data, not schema analysis alone")

The goal is not a single "root cause" but a chain of enablers at every layer that can be reinforced, documented, and repeated.

**After the 5 Wins, extract the underlying principle** — what practice or mindset, if maintained, would continue producing this kind of positive outcome regardless of the specific tool or scenario? State it as a positive rule to reinforce.

### What Went Well

Capture specific, concrete examples of successes identified through the Positive Amplification Analysis (or from direct observation):

- **Practices** that saved time or prevented errors (e.g., "Writing snapshot test before refactoring caught a margin bug")
- **Tooling** that worked effectively (e.g., "Birdie diff revealed the missing state transition")
- **Process** that flowed well (e.g., "User caught the scope creep before I implemented it")
- **Decisions** that proved correct (e.g., "Injecting the HTTP client made the pagination test trivial")

These entries go into `docs/incidents.md` with a `[Positive]` prefix to distinguish them from defect-driven entries.

### Speed Findings

Speed is a first-class finding, not a closing note:

- A gate or test phase that runs more than a handful of times in a session is a mechanism candidate (affected-only suites, caching, staging files before the gate, a helper that closes and commits in one run).
- A repeated failure whose cause is ordering — running coverage before staging, verifying visuals without a renderer, applying a migration before its readers deploy — becomes a checklist step or a script in the same sprint, never a prose reminder.
- A research cost that recurs (unreachable docs, reading dependency internals) earns a timebox and a fallback in the relevant skill.
- The retrospective must state whether the previous session's speed fixes landed. If a cost recurs after a recorded fix, the finding is that the fix failed, and it escalates to a mechanism.

### Backlog Generation

**Judge each item on cost/benefit before writing it down.** A mechanism proposal states its cost (files and
lines touched, what it adds to every commit or run) and the failure it has prevented or would prevent. A
proposal with no observed failure behind it, or whose cost exceeds the time it saves, is a MONITOR verdict,
not a task — capture it as an incident entry with its trigger instead. The objective is a clear
retrospective, not an empty backlog and not a productive-looking one: an item that is cheap and prevents a
failure that already happened gets built; an item that guards a failure nobody has seen gets watched.

For each finding from the Five Whys or Positive Amplification Analysis, decide whether it should become a backlog item:

**Good backlog items are:**

- **Concrete** — "Add NOT NULL constraint to products.url migration", not "Improve data quality"
- **Executable in one sprint** — small enough to complete, large enough to matter
- **Actionable by an agent or developer** — clear what needs to be done and how to verify it's done
- **Linked to the finding** — include the context so future work understands why it matters

**Sources of backlog items:**

- **Level 2 (Direct cause)** from Five Whys — fix the symptom (e.g., "Add NOT NULL to url column")
- **Level 4 (Process gap)** from Five Whys — fix the process (e.g., "Add schema review to precommit hooks")
- **Level 3 (Practice/process enabler)** from 5 Wins — reinforce the practice (e.g., "Document multi-layer investigation pattern")
- **Verified structural-debt candidates** from Step 2 — unify the missing abstraction (e.g., "Extract shared Fetcher type into repositories/types.ts") — and any rising-ratio finding
- **Any lesson that failed destination triage** but is still a concrete, doable task

**Before capturing, prove the work is not already done.** A backlog item is a
hypothesis that work remains, so verify it before recording it — the same coverage
check Step 5 applies to incident entries. Check, in order:

1. **Already implemented** — grep the source or skill for the behaviour; the lesson
   may already be codified. On 2026-09-18 a retro recorded B109 ("add the non-vacuity
   proof step to the testing standard") when `skills/testing-standards/SKILL.md` had
   carried that section for 82 minutes.
2. **Already an entry** — run Step 5's coverage check against `docs/incidents.md`, the
   contract, and the relevant skill.
3. **Already in the tracker** — grep the backlog and queue (or the project's issue list) for the same principle before capturing it.
4. **Already a mechanism** — a finding that proposes a hook, guard, plugin, lint rule or helper
   must first grep the config (`plugins/`, `shell/`, `scripts/`, `skills/`) and the project for one
   that already covers the concept; a second mechanism for an existing concept is a defect, not
   defence in depth. On 2026-11-23 a second shell-edit guard was drafted beside a working one whose
   refusal had merely been filtered out of the output.
   If any holds, do not create the item: refine the existing artefact, or close the
   finding with no action.

**Verify the mechanism, not just the artefacts.** A finding that asserts A causes B
(an exclusion hides a group, a fixture masks a path, a config disables a gate) must
cite the code path that applies A and confirm it reaches B; the existence of A and
B separately is not evidence. On 2026-11-03 a retrospective captured a backlog item
claiming declaration-level exclusions were hiding 30 structural groups; the
declaration scan never read `sample_pattern`, so the item was pivoted at
implementation (pivoted at implementation time; the tracker item was rewritten). The finding's own diagnosis is a hypothesis
too: verify the cited cause against the code before capturing it (a retrospective
blamed a reused widget key for an ambiguous finder; the key was unique and the real
cause was a horizontal order assertion invalidated by wrapping — B455 pivoted).

**Use the project's tracker** — `pcp_capture` where PCP is available, the project's issue list or TODO file otherwise — with a descriptive title. For example:

> `pcp_capture("Add NOT NULL constraint to products.url column")`
> `pcp_capture("Document multi-layer investigation pattern in AGENTS.md")`

### Destination Decision

- **docs/incidents.md** — the default. Framework-specific lessons, tool gotchas, dated observations. Not loaded into the prompt; retrieved by grep when a class of problem recurs.
- **Contract (global AGENTS.md)** — only rules that must hold every turn, cannot be enforced mechanically, and are non-obvious. Budget: 200 lines, checked every retrospective.
- **Skills** — standards and playbooks that apply when a situation arises (testing, stack-specific, debugging, review).
- **Mechanisms** — anything a hook, lint rule, CI gate, or script can enforce. The preferred destination for any recurring failure class; prose is the last resort.
- **Local AGENTS.md** — project-specific conventions, domain terms, project infrastructure, repository layout.
- **Edge cases:**
  - _Cross-project but not universal:_ Record it in the relevant skill with a qualifying phrase ("In Gleam projects using Lustre...") rather than duplicating across local files.
  - _Meta-lessons about the retrospective skill itself:_ Patch `skills/retrospective/SKILL.md` directly, after showing the proposed edit.
  - _No local AGENTS.md exists:_ If the lesson applies locally but no file exists, mention it in the summary and ask the user if they want one created.
  - _Lesson applies to both:_ Write once and reference from the other (do not duplicate content).

### Lesson Significance Triage

Not every observation earns an entry. Apply these filters (and the destination test in Step 5 — mechanisms beat prose):

1. **Would this prevent a future defect?** If yes, keep.
2. **Is this a repeatable pattern or a one-off?** Only keep repeatable ones.
3. **Does this correct or clarify an existing entry?** If yes, update the existing entry rather than adding.
4. **Is this a positive practice worth institutionalising?** If yes, keep with `[Positive]` prefix.
5. **Would a new developer benefit from reading this?** If no, discard.

### Revision and Compaction

- **Updating:** When a lesson supersedes an existing entry, replace the old text in-place rather than appending. This keeps `docs/incidents.md` accurate rather than accumulating corrections.
- **Removing:** When an entry is no longer relevant (fixed tool bug, outdated practice), delete it. Mention the removal in the retrospective summary.
- **Archiving:** Moved entries are placed under the archive heading at the bottom of `docs/incidents.md` so the history is preserved without cluttering active guidance.
- **Threshold:** Propose compaction whenever `docs/incidents.md` has accumulated 5 retrospectives' worth of new entries since the last compaction. The contract (`AGENTS.md`) is instead checked against its 200-line budget every retrospective.

### Cross-Skill Feedback

If a lesson reveals a gap or improvement opportunity in another skill file:

- The retrospective summary must include a `Cross-Skill Impact` section identifying which skills need updates.
- Apply the same Red-Green-Refactor protocol to skill file edits: propose the change, wait for confirmation, then write — unless the edit is itself a task inside an authorised sprint, in which case the sprint confirmation covers it.
- Do not edit skill files silently — the user must approve changes to their tooling configuration.
- The **structural-debt-auditor** skill runs as part of this skill (Step 2) on software projects. If the scan produces a pattern that repeats across retrospectives (the same class of missing abstraction reappearing), that is a signal the structural-debt-auditor skill itself needs improvement (new extraction pattern, new exclusion, better signature), not just another backlog item.

## Format for Incident Entries (docs/incidents.md)

### Principle-First Structure

Every entry must express a general principle, not a specific observation. The title should state the principle itself, not which tool or scenario triggered it. Entries live in `docs/incidents.md`; contract lines in `AGENTS.md` are phrased as standing rules, without dates.

```
- **[YYYY-MM-DD] [Category] Principle Title** — Principle statement (one sentence). Example of the principle in action (one sentence).
```

**Rules:**

- `[YYYY-MM-DD]` is the date of the retrospective, not the date the bug was introduced.
- `[Category]` is one of: `Gleam`, `Lustre`, `Electron`, `Testing`, `Coverage`, `Process`, `Tooling`, `Architecture`, `Security`, `Positive`, `Skill`.
- "Title" states the principle (e.g., `Generated Output Must Be Run`, `Infrastructure Config Is Discovery`), not the specific tool or scenario (not `SST StaticSite Setup`, `Start.sh Escaping`).
- The body is exactly two sentences: one stating the principle, one giving an illustrative example.
- If multiple findings from different sessions map to the same principle, write one entry covering them all.
- Do not use emoji.
- Do not wrap in backticks — the entry is plain markdown list item.

**Status tags — required for any entry that asserts a rule to follow:**

- `[ENFORCED]` — a gate covers it. Name the covering artefact (hook, lint rule, CI job, test) so the next audit can verify it still exists and still gates.
- `[EXPIRED]` — retired: no recurrence observed and no mechanism warranted. Keep it for one more retrospective before archiving.
- `[KNOWLEDGE]` — a gotcha, design principle, or advice with no enforceable mechanism by design. Use the explicit tag (the checker accepts it) so the entry is not re-reported as a leak; state the illustrative example in the body. If a mechanism IS identified but not yet built, do not park it here as prose — capture it in the project's tracker and describe the outstanding work in the body; tracker ids are per-project while this store is shared, so the tracker stays the single place open work lives.
- A pure knowledge entry (a gotcha with no rule to enforce) must carry `[KNOWLEDGE]` rather than no tag, so the Effectiveness Audit and `check-contract.sh` can distinguish it from an unresolved leak. An entry that asserts a rule and carries neither tag nor mechanism is a leak.

Example: `- **[2026-09-09] [Process] [ENFORCED] Hooks Must Resolve the Repo Root via Git** — ...`

**Before (narrow, tool-specific):**

```
- **[2026-05-28] [Gleam] Coverage Isolation** — c8 measures coverage on compiled JS, not original Gleam. Use `.c8rc.json` to exclude dependency output and enforce 95% on statements/lines/branches only.
```

**After (principle, generalisable):**
_(In practice the "Before" would be refined to this rather than archived — the principle was correct, the title was too narrow.)_

```
- **[2026-05-28] [Coverage] Target Language Coverage Measurement** — Coverage tools measure the compiled output, not the source language. Configure the coverage tool (c8, kover, etc.) to exclude dependency output and enforce thresholds on the compiled artifact, not the original source.
```

### Local Entry Format

Same structure, but categories may be project-specific (e.g., `[Domain]`, `[Deployment]`). Keep the `[YYYY-MM-DD]` and two-sentence body rule.

### Positive Entry Prefix

Positive entries use the `[Positive]` category and follow the same principle-first format:

```
- **[2026-05-28] [Positive] Snapshot Before Structural Change** — Render the full output of a function before modifying its internal structure. A snapshot test caught a missing state transition that unit tests missed, because it tested the entire output surface rather than isolated conditions.
```
