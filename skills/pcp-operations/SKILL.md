---
name: pcp-operations
description: "Day-to-day PCP hygiene — verify backlog items before starting work, keep .opencode/pcp/ state files tracked, and relay PCP tool output to the user. Load when starting a queued or backlog task, or before a commit that touches PCP state."
---

# PCP Operations

Day-to-day hygiene for the Progress Control Plane. Relocated from `AGENTS.md`
(branch `refactor/agent-layers`, 2026-09-09).

## Verify backlog items before starting

Before starting any task taken from the backlog or queue, check `git log --oneline -20` for
recent related work. A prior commit may have already completed the item, or changed the
premises it was written under. A stale item wastes a whole session. Also grep
`docs/incidents.md` for the item's domain — the same failure class may already be documented,
including the surface that is about to be missed.

Do this **at planning time, before `pcp_plan` loads the item**, and write the answer down: grep
the code paths the item names (route, widget, script) and say what already exists. Two items
loaded without that check cost a sprint their size — one was ~90 % built (server route, client
API and optimistic toggle all present; only the conflict message and the reload were missing),
and one turned out to be an investigation with no known cause rather than a fix. Naming the gap
before loading is what keeps a task's title honest; discovering it mid-task makes the plan
wrong rather than the item stale.

A **data dependency** is the same check one level deeper: when an item's acceptance needs a value
the surface does not hold — an edit control whose clamp needs a maximum only the sheet or the
bestiary supplies, a write that needs a resolved profile — name the resolving item and order it
first. A parity audit logs behaviour gaps from the *rendered* screens, so the missing plumbing
behind them stays invisible until the item is attempted: on 2026-12-08 an encounter HP/initiative
item needed stat-block resolution that was a separate backlog item, and the sprint was reordered
rather than approximating the clamp.

If the work appears done, verify it against the current code and dismiss or close the item
rather than redoing it. For user-visible behavior, "verify" means reproduce the outcome on
every named surface (screen, card, dialog), not just confirm the call exists and the unit
suite is green: a fixture that models the domain differently from production can make a
wrong closure look proven. When an item spans surfaces, name them in the closure note and
check each one.

Backlog state is what `pcp_backlog` / `pcp_status` return. An id seen in `events.jsonl` may
already be promoted or closed, so never cite the event log as a current backlog item; check the
status tool before naming one.

## A UI task names its sibling before it starts

Before proposing a task that changes a screen or widget, name the sibling surface that already
renders the same concept and say whether this task reuses it or extracts it first — the line the
commit trailer will repeat (`UI-Inventory: …`, format in `pcp-plan-sprint`). The trailer is the
fallback for a plan that skipped the question, not the plan itself: on 2026-12-01 the PF2e tab
strip was given its own drop highlight while the card panel already had `PlayerDropZone` with an
all-zones-lit drag state, and only the user's "reuse!" produced the extraction — after the
bespoke version had shipped and failed in use.

## Start the task before the first edit

A task must be active before the first code edit, not minted alongside the closing commit. If
work arrives without a plan, load it first with `pcp_plan` (or `pcp_start` for a single task);
an unplanned edit leaves the work outside the task history and forces retroactive state repair.
`pcp_start` for a single task is a **one-task sprint**: the task is the entire contents of a new
sprint and follows the same sprint-start question gate and execute-to-completion rule below.
A follow-up refinement is not exempt: the commit-time `check-pcp-task` gate only proves a task
existed by commit time, not during the work, so start the task before the first edit rather than
alongside the closing commit. The plugin's `tool.execute.before` hook auto-advances a **queued**
task on the first write when no task is active, but it cannot create one when the queue is empty,
so a brand-new refinement still needs an explicit `pcp_start`.

## PCP state files are part of the project

`.opencode/pcp/` files track task state across sessions — omitting them breaks continuity
between sessions, so they are project content, not scratch output.

- Default to committing them alongside the code change they describe.
- Any `pcp_*` call (including `pcp_capture`, which records a backlog item mid-task) leaves
  `.opencode/pcp/` dirty; restage the whole directory in the next commit, not only at task close.
- Batch them into the final commit at session end if the user prefers that cadence.
- Do not leave them unstaged at session end: state that is not committed does not exist for
  the next session.

## Relay PCP tool output in text

Tool results from `pcp_backlog`, `pcp_status`, `pcp_history`, etc. are returned to the agent
and may not be visible to the user. Always include the key information in your own text
response, translated into the user's process language rather than relaying the tool's generic
framing verbatim (do not echo "sprint" terminology to a user who does not use sprints).

Never call a PCP tool silently and assume the user saw the result.

## Commit reports carry task state

Every commit proposal (outside a sprint) or commit report (inside one) must reference the current
PCP task (run `pcp_status` before committing or proposing).
This keeps commits traceable to the work item that produced them. A commit auto-advances the
active task even when it is not that task's deliverable — after any commit, verify the queue
state and reconcile before continuing.

When promoted items nest (a subtask of a subtask), a commit auto-completes the *deepest* subtask,
so a multi-commit task can be closed before its work lands. On 2026-09-11 a nested B084 subtask
(`T274`) was completed by an unrelated commit; recovery is to reconcile immediately — finish the
prematurely-completed item with `pcp_done`, then `pcp_start` a fresh task for any remaining work.

## Build ordered queues with pcp_plan

To load a batch of work to execute **in order**, call `pcp_plan` with the ordered entries; it makes
the first task active and queues the rest FIFO, so each completion advances to the next in the
intended order. An entry may be a **backlog id** (`B002`) as well as a title — passing the id links
the created task to the item, so the item stops being pending (an id embedded inside a longer title
does **not** link; pass the id as its own entry). `pcp_promote` appends a single backlog item to an
existing sprint's queue (FIFO); it refuses when there is no active sprint (see below).

## Close a task before its commit (one commit per task)

Call `pcp_done` to close the active task, then stage the **whole `.opencode/pcp/`
directory** (`git add .opencode/pcp`) together with the code in that same commit. Inside an
authorised sprint this commit happens without a further permission prompt; the sprint
confirmation is the standing approval. `pcp_done` writes `WORKLOG.md`, `events.jsonl`, and
`stack.json` *together*, so staging them as
individual files can silently leave `WORKLOG.md` behind (it happened on 2026-09-24, commit
`64a60bc`). No separate bookkeeping commit is needed.

**The state is final before the commit; nothing is written after it.** `pcp_done` records the
close, advances the queue and leaves a marker (`closing_task_id`) in the same write, so the
commit contains the finished state and the working tree is clean the moment it lands — the
earlier design released the task in the commit hook, which dirtied `stack.json` after every
commit and cost a second "record the release" commit per task. The marker's only job is to keep
the write path open between the close and the commit (the commit message, `pcp_handoff` and
`pcp_capture` all work after `pcp_done`); the next task transition clears it, and `pcp_status`
reports it as 🔒. Because nothing is written after the commit, the marker also records the repo
HEAD, so the next `pcp_done` can tell whether its commit landed: a moved HEAD means it did, and
that call closes the next task — one `pcp_done` per task, not two. A HEAD that did not move
leaves the old behaviour: the call only clears a marker left by a task that changed no file. The
trailer fallback is still repo-scoped: a `git -C <other>` commit, or a `cd` into another repo,
leaves this project's state untouched. (Mechanism: `pcp/lifecycle.ts` `releaseTask` /
`clearClosing`, `pcp/tools.ts` pcp_done, `pcp/commit_repo.ts` `sameRepo`.)

**A whole-tree add is refused while a task is active.** `git add -A`, `git add -u` and
`git add .` stage mud from earlier tasks too, so the write hook compares the dirty tracked set
with the files this task's write tools named and names the difference instead of staging it.
The way past is explicit staging (`git add <path>`) or a separate commit — never a blind sweep.
(Mechanism: `pcp/shell_command.ts` `addAllRefusal`, `pcp/edit_ledger.ts`.)

As a fallback — when `pcp_done` was not called — a `git commit` auto-closes the active task
**only** when the commit message carries an explicit trailer naming it:

```
PCP-Task: T123
```

Without a matching trailer the queue is left unchanged (the plugin logs this); a commit that does
not implement the active task simply omits it and leaves the task open. (Mechanism:
`pcp/commit_ref.ts` `parsePcpTaskRef` + `pcp/hooks.ts` `autoDoneTask`, patch marker
`PCP_TASK_BINDING_FIX`.)

If a project provides a commit helper that closes the task itself (for example
`scripts/commit.sh`), use it instead of `pcp_done` — or make it accept a task that `pcp_done` has
already closed; do not run one and then expect the other to close the same task.

**Check which order the project actually supports before the first close.** A session banner that
says "close with `pcp_done` before its commit" and a skill that says "let the helper close it" can
both be half-right: on 2026-12-01 `pcp_done` cleared the stack and the helper's own close step then
refused with "No active PCP task to close", forcing the no-trailer commit path. Read the helper's
close step (`scripts/close-pcp-task.ts` or the configured `commit.taskClose.command`) and follow
the order it tolerates — or, when it is your project, make it idempotent so both orders succeed.

That helper closes the **active task**, so it is not a general-purpose commit: a docs, config or
state commit that does not deliver the task will close it anyway and advance the queue. Use plain
`git commit -F <file>` for those, with no `PCP-Task` trailer (2026-11-26: an ADR commit closed a
publish task that had not published, and the recovery was to start a fresh task for the remainder).

The fallback path writes `.opencode/pcp/` state *after* `git commit` returns, so a `git status`
run in the same command can still show a clean tree even though the task was auto-closed. Re-check
`git status` (and `pcp_status`) a moment later before concluding that no state change occurred.

**A helper's "Closed <task>" line is provisional until the gate passes.** When the commit tier
runs the close step before its suites and coverage, the engine prints the close and then restores
the state if the tier fails (2026-12-05: it printed `Closed T1236`, the tier refused, and
`stack.json` still held the task active; the next commit omitted `--task` on the strength of the
line, so the task stayed open until `pcp_done` and a state commit). After a failed tier, read
`stack.json` before deciding whether the task closed, and re-pass `--task` on the retry.

A **subtask** is subject to the same rule and pops back to its parent only when closed: call
`pcp_done` before its commit. A subtask commit carries no `PCP-Task` trailer, so nothing pops it and
it lingers on the stack as the current task (2026-10-16) — recover by calling `pcp_done`, which
pops it, then commit the state.

## When the commit gate fails after pcp_done

The close-then-commit order means the only full gate runs *after* the task is closed, so a red hook
leaves a completed task with uncommitted work. Do not reopen the task or mint a new one: fix the
failure, restore any files the failed hook mutated (for example a version bump) so the change lands
once, and commit the work with the closed task id in the subject but **no `PCP-Task` trailer** — the
next task is already active and a trailer would close it. Finish this delayed commit before starting
the next task (2026-10-29: T715 failed the lint ratchet and T717 the structural-debt scan after
close).

Before calling `pcp_done`, run the fast gates the hook will judge — format check, lint ratchet,
structural-debt scan, analyzer/type-check, **and the changed-lines coverage check**
(`scripts/check-changed-line-coverage.ts` where the project has one). They, not the full suite, are
what fail after close; the full suite, integration, e2e and build can stay with the commit. The
changed-lines check is the one that fails most often after close, because it judges new branches
that the happy-path test never reaches — error paths, cancel paths, and the second arm of a guard.

When the gate has a staged-tree receipt (`quality-checks receipt write|check`), record it after
staging so the commit hook reuses the pre-close run instead of rerunning the full tier: after
`pcp_done` and `git add` (including the whole `.opencode/pcp`), run the full gates once, then
`npx --no-install quality-checks receipt write`, then commit — the hook prints
`commit tier: this exact staged tree already passed` (rpg_prep_tool, 2026-12-24). Any further
staged edit changes the tree hash and invalidates the receipt.

## TDD RED receipt before an implementation-and-test commit

A test and the code it tests written in one turn has no observed RED. `scripts/tdd-red.sh <test
files>` runs the active task's new or changed test files and, when they fail, writes the output,
exit code and base commit to `.opencode/pcp/red/<task>.json`; a passing run is refused. The
commit-msg gate `scripts/check-red-receipt.sh` refuses a commit that changes implementation and
tests together unless a receipt for the current HEAD covers every staged test file. Copy both
from `scripts/` here into the project (they assume `.opencode/pcp/stack.json` and
`packages/|scripts/|hooks/` paths) and add `["bash", "scripts/check-red-receipt.sh"]` to the
message tier (rpg_prep_tool, 2026-12-24).

## Cross-repo work commits its state in the state's repo

The PCP state lives under the session directory's `.opencode/pcp/`, which may be a different git
repo from the one being edited. When the commit's repo is not the state's repo, the state cannot
be staged into that commit — leave it to ride into the next commit **in its own repo** (the
PCP-State rule) rather than making a dedicated bookkeeping commit.

## Task language and granularity

- Reply in the user's communication language (Chinese for Chinese, English for English).
- One Task = one concrete deliverable, doable in ≤2h, with a completion criterion. Never create
  project-goal / sprint-container mega-tasks.
- If a backlog id's title is an umbrella/project goal, do not load it as one task: rename the
  planned task to its first concrete slice and capture the remaining slices as backlog items
  before executing.
- Use `pcp_sub` only for a temporary detour that returns immediately; never use it to execute a
  queued Task.

## Sprint start and execution

When the user gives a todolist, a plan document, or starts a sprint:

1. Scan the existing code and outputs so no task is created for work already done.
2. Load the ordered plan with `pcp_plan(tasks)`, passing backlog ids as their own entries.
3. Ask every blocking question now — scope, acceptance criteria, irreversible choices, and
   conflicting items. Batch independent questions (two or three per message) so scoping does
   not cost a turn per question; keep backlog planning in the `pcp-plan-sprint` skill one item
   per message. Do not start executing until they are answered. If the backlog item already
   states its scope and acceptance criterion, do not re-ask them — those are not blocking
   questions; ask only about decisions the item leaves open (an irreversible choice, a
   conflicting item, or a gate threshold) *and* whose correct long-term answer is genuinely
   undetermined. Where one approach is the only defensible one, take it, record it in the plan,
   and do not offer a short-term compromise as a choice.
4. Show the plan and get one confirmation. That confirmation authorises the whole sprint.
   Size the sprint to the context budget as well as to the work: a nine-task phase that spans a
   modelling session, a storage migration and a UI build will exhaust one session mid-phase. Split
   it, and say at planning time which tasks are expected to run over — stopping between tasks is
   cheap, stopping inside one is not.
5. Execute every task in order to completion without further prompts: pre-RED, RED, GREEN,
   REFACTOR, gates, `pcp_done`, and the task's commit with `.opencode/pcp`. Advance to the next
   task automatically.
6. Stop and ask only if new scope or a decision appears, a gate cannot be made green without a
   choice, or a plan premise turns out wrong.

A task started with `pcp_start` outside a sprint is the entire contents of a new sprint: run the
same question gate, get the same single confirmation, then execute it to completion.

## Completion review

When a task finishes with output files, list them and (outside a sprint) ask "needs review?"; if
yes, present by type — `.md` → convert to PDF with pandoc and give the path; `.json` → format key
fields; `.txt` → paste short files or summarise long ones; code → `git diff` the key changes —
then call `pcp_done`. Inside an authorised sprint, include the same output list in the task
boundary report and continue; do not stop for a review prompt. If no review is needed, call
`pcp_done` directly.

**Essential proof is not backlog** — Before `pcp_done`, check whether a pending backlog item is
the only real-capture/wire test for the feature just finished. If it is, the feature is not
complete: fold that test into the feature and make it pass first. Backlog is for optional
hardening and extra variants, never the only verification of a shipped path.

## Capture and pivot triggers

- "later / by the way / note X" → `pcp_capture` (record it; do not execute it now).
- "originally / was going to … now / changed to / found something better" → confirm, then
  `pcp_pivot` with the reason.
- "decide whether X" with the evidence already in hand → **not a capture**: decide it, and do it
  in this change. A decision-shaped item makes the backlog look scheduled while the code stays as
  it was; the owner rejected two such items in one session (2026-12-12) and both shipped within
  the hour once decided. Capture only when the choice genuinely needs evidence you cannot get.

### A deferral needs a reason (enforced)

`pcp_capture` and `pcp_done` refuse in one case: **the item names a file the active task has
already changed.** A finding in code this task opened belongs to this task — the item would
leave the code as the task left it while looking scheduled, and the next session pays a whole
sprint cycle for a two-line change. Fix it now.

The only escape is a recorded reason, and it must name a blocker: pass `defer_reason` beginning
with one of `blocked-by:`, `no-access:`, `not-reproducible:`, `needs-decision:`, `depends-on:`.
Any other text is refused, because satisfying the guard with a sentence about tidiness is how a
five-line fix was scheduled instead of taken ("this would mix two repositories in one commit",
2026-11-24). A task whose deferrals all name a blocker closes normally; a reason recorded before
this rule that names none counts as unrecorded. Both guards read the working tree (`git status`),
so a repo the plugin cannot read refuses nothing.

What counts as naming a file: a repo-relative path anywhere in the title or detail, or a file's
name (its stem, at least six characters, and not a generic one like `index`/`types`/`state`).
Writing the note vaguely to dodge the guard is the same failure with more steps.

## No active task, and after a pivot

- No active task → guide the user to make a plan rather than inventing tasks.
- No active sprint → `pcp_promote` is refused by design. Begin one by loading the work with
  `pcp_plan`, passing backlog ids as entries (`pcp_plan(["B002", "B003"])`) so each task links its
  item and the item stops being pending; use `pcp_start` only for a single brand-new task.
  A promoted item leaves the pending backlog, so `pcp_backlog_done` reports "already promoted" —
  the task lifecycle records delivery; call it only for an item completed outside a promotion.
- After a pivot with no active task, use `pcp_start` to advance the queue head; never mint a
  duplicate task id.
- If `pcp_start` refuses because of an unrelated active task that is a session artifact
  (auto-created from an earlier message, e.g. "Reorder tasks: T157 before T156"), do not
  commit around it: `pcp_pivot` it with a reason and a `new_task` for the real work.

## Queue verbs

The ready queue is FIFO by default, but it can be adjusted:

- `pcp_plan` loads an ordered batch (first task active, rest queued); `pcp_promote` appends a
  single backlog item to the queue end.
- `pcp_reorder <id>` moves a **queued** task: `top`, `position` (1-based), `before <id>`, or
  `after <id>`.
- `pcp_swap <id>` pauses the active main task (it goes to the queue head) and promotes a queued
  task in its place; it is refused while a subtask is active.
- `pcp_demote <id>` removes a queued task and returns its originating backlog item to `pending`.

The **active** task cannot be reordered — use `pcp_swap`, `pcp_done`, or `pcp_pivot`.
