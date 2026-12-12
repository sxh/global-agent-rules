// The task state machine: the done/advance rule and the closing phase (B009, B042).
//
// decideTaskDone was inline in pcp_done and duplicated in the autoDoneTask hook; it lives here
// once. The closing phase is the second half: pcp_done records the done event and the worklog,
// but it does not release the slot — it marks the task closing and keeps `active_task_id`.
// Releasing it at close time disarmed the write guard (B030) between the close and the commit,
// so the commit message, pcp_handoff and pcp_capture could not be written — the exact window
// every task has to cross. releaseTask is the one place that releases the slot, so the handlers
// and the commit hook cannot disagree about what "done" means.
//
// `import type` only, so node can load this module without the plugin runtime.

import type { Stack } from "./state.js";

export type TaskDoneDecision =
  | { kind: "no-task" }
  | { kind: "sub-return"; parentId: string }
  | { kind: "advance"; nextId: string; nextTitle: string; remaining: number }
  | { kind: "all-done" };

/**
 * Which task follows the active one when it is released: the parent (a subtask), the queued
 * head, or nothing. Pure — the caller owns the mutation and the events.
 */
export function decideTaskDone(
  stack: Pick<Stack, "active_stack" | "active_task_id" | "ready_tasks">,
): TaskDoneDecision {
  if (!stack.active_task_id) return { kind: "no-task" };

  const parentId =
    stack.active_stack.length >= 2
      ? stack.active_stack[stack.active_stack.length - 2]
      : null;
  if (parentId) return { kind: "sub-return", parentId };

  if (stack.ready_tasks.length > 0) {
    const [next, ...rest] = stack.ready_tasks;
    return { kind: "advance", nextId: next.id, nextTitle: next.title, remaining: rest.length };
  }

  return { kind: "all-done" };
}

export type ClosingStack = Pick<
  Stack,
  "active_task_id" | "active_stack" | "ready_tasks" | "closing_task_id"
>;/**
 * True while a task is closed but its commit has not been seen. A stale closing flag with no
 * active task is not a closing task: the slot is what the rest of the system keys on.
 */
export function isClosing(stack: ClosingStack): boolean {
  return stack.active_task_id !== null && (stack.closing_task_id ?? null) === stack.active_task_id;
}

/**
 * Mark the active task closed-but-uncommitted. Returns false when nothing is active, so a caller
 * cannot invent a closing task.
 */
export function markClosing(stack: Stack): boolean {
  if (stack.active_task_id === null) return false;
  stack.closing_task_id = stack.active_task_id;
  return true;
}

/**
 * Release the slot: return to the parent (a closing subtask), advance to the queued head, or
 * empty it and record when. Mutates the stack; the caller writes it.
 */
export function releaseTask(stack: Stack, now: number): TaskDoneDecision {
  const decision = decideTaskDone(stack);
  stack.closing_task_id = null;

  if (decision.kind === "sub-return") {
    stack.active_stack.pop();
    stack.active_task_id = decision.parentId;
    return decision;
  }

  if (decision.kind === "advance") {
    const next = stack.ready_tasks.shift()!;
    stack.active_stack = [next.id];
    stack.active_task_id = next.id;
    return decision;
  }

  if (decision.kind === "all-done") {
    stack.active_stack.pop();
    stack.active_task_id = null;
    stack.last_done_ts = now;
  }

  return decision;
}

/** What the caller tells the user after a release. One wording, so no handler invents another. */
export function releaseNotice(decision: TaskDoneDecision): string {
  switch (decision.kind) {
    case "sub-return":
      return `Returned to the parent task [${decision.parentId}].`;
    case "advance":
      return decision.remaining > 0
        ? `Now active: [${decision.nextId}] ${decision.nextTitle} (${decision.remaining} more task(s) queued)`
        : `Now active: [${decision.nextId}] ${decision.nextTitle} (last planned task)`;
    case "all-done":
      return "No task is active; the sprint is complete.";
    case "no-task":
      return "No task was active.";
  }
}
