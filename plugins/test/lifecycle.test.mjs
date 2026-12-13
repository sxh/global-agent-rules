import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  clearClosing,
  decideClosingDisposition,
  decideTaskDone,
  isClosing,
  markClosing,
  releaseTask,
  releaseNotice,
} from '../../pcp/lifecycle.ts';

// B042: the slot is not released when pcp_done lands — only when its commit does. Before this,
// pcp_done cleared active_task_id, so the write guard armed between the close and the commit and
// nothing (commit message, handoff, capture) could be written. The closing flag is what keeps the
// slot in place, and releaseTask is the single place that advances it.

const stackOf = (overrides = {}) => ({
  next_id: 10,
  backlog_next_id: 1,
  active_stack: [],
  active_task_id: null,
  ready_tasks: [],
  ...overrides,
});

test('isClosing reports the marker, independent of the slot', () => {
  // B047: pcp_done advances the queue before the commit, so the marker can name a task that
  // is no longer active — that is the point: it keeps the write path open until a transition.
  assert.equal(isClosing(stackOf()), false);
  assert.equal(isClosing(stackOf({ closing_task_id: 'T3' })), true);
  assert.equal(isClosing(stackOf({ active_task_id: 'T4', closing_task_id: 'T3' })), true);
});

test('clearClosing forgets the marker and names what it cleared', () => {
  const stack = stackOf({ closing_task_id: 'T3' });
  assert.equal(clearClosing(stack), 'T3');
  assert.equal(stack.closing_task_id, null);
  assert.equal(clearClosing(stack), null);
});

test('markClosing flags the active task and refuses when nothing is active', () => {
  const stack = stackOf({ active_task_id: 'T3', active_stack: ['T3'] });
  assert.equal(markClosing(stack), true);
  assert.equal(stack.closing_task_id, 'T3');
  assert.equal(isClosing(stack), true);

  const idle = stackOf();
  assert.equal(markClosing(idle), false);
  assert.equal(idle.closing_task_id, undefined);
});

test('releaseTask advances to the queued head and clears the closing flag', () => {
  const stack = stackOf({
    active_task_id: 'T2',
    active_stack: ['T2'],
    ready_tasks: [
      { id: 'T3', title: 'next' },
      { id: 'T4', title: 'later' },
    ],
    closing_task_id: 'T2',
  });

  const decision = releaseTask(stack, 99);

  assert.equal(decision.kind, 'advance');
  assert.equal(stack.active_task_id, 'T3');
  assert.deepEqual(stack.active_stack, ['T3']);
  assert.deepEqual(stack.ready_tasks, [{ id: 'T4', title: 'later' }]);
  assert.equal(stack.closing_task_id, null);
});

test('releaseTask returns to the parent when a subtask closes', () => {
  const stack = stackOf({
    active_task_id: 'T5',
    active_stack: ['T4', 'T5'],
    ready_tasks: [{ id: 'T6', title: 'queued' }],
    closing_task_id: 'T5',
  });

  const decision = releaseTask(stack, 99);

  assert.equal(decision.kind, 'sub-return');
  assert.equal(stack.active_task_id, 'T4');
  assert.deepEqual(stack.active_stack, ['T4']);
  // The queue is untouched: the parent resumes, it does not yield to the queue.
  assert.deepEqual(stack.ready_tasks, [{ id: 'T6', title: 'queued' }]);
  assert.equal(stack.closing_task_id, null);
});

test('releaseTask empties the slot after the last task, recording when', () => {
  const stack = stackOf({ active_task_id: 'T3', active_stack: ['T3'], closing_task_id: 'T3' });

  const decision = releaseTask(stack, 4242);

  assert.equal(decision.kind, 'all-done');
  assert.equal(stack.active_task_id, null);
  assert.deepEqual(stack.active_stack, []);
  assert.equal(stack.closing_task_id, null);
  assert.equal(stack.last_done_ts, 4242);
});

test('releaseTask leaves an idle stack alone', () => {
  const stack = stackOf();

  const decision = releaseTask(stack, 99);

  assert.equal(decision.kind, 'no-task');
  assert.equal(stack.active_task_id, null);
  assert.equal(stack.closing_task_id, null);
});

// --- releaseNotice: what the caller tells the user after a release ---

test('releaseNotice names the parent, the queued head, or the end of the sprint', () => {
  assert.match(
    releaseNotice({ kind: 'sub-return', parentId: 'T4' }),
    /T4/,
  );
  assert.equal(
    releaseNotice({ kind: 'advance', nextId: 'T5', nextTitle: 'Next', remaining: 0 }),
    'Now active: [T5] Next (last planned task)',
  );
  assert.equal(
    releaseNotice({ kind: 'advance', nextId: 'T5', nextTitle: 'Next', remaining: 2 }),
    'Now active: [T5] Next (2 more task(s) queued)',
  );
  assert.match(releaseNotice({ kind: 'all-done' }), /sprint is complete/i);
  assert.match(releaseNotice({ kind: 'no-task' }), /no task/i);
});

// --- decideTaskDone: the rule releaseTask applies ---
const info = (active_stack, ready = []) => ({
  active_stack,
  active_task_id: active_stack.length > 0 ? active_stack[active_stack.length - 1] : null,
  ready_tasks: ready,
});

test('reports no task when nothing is active', () => {
  assert.deepEqual(decideTaskDone(info([])), { kind: 'no-task' });
});

test('returns to the parent when a subtask completes', () => {
  assert.deepEqual(decideTaskDone(info(['T150', 'T151'])), { kind: 'sub-return', parentId: 'T150' });
});

test('returns to the immediate parent at deeper nesting', () => {
  assert.deepEqual(decideTaskDone(info(['T150', 'T151', 'T152'])), {
    kind: 'sub-return',
    parentId: 'T151',
  });
});

test('advances from the queue when a main task completes', () => {
  assert.deepEqual(
    decideTaskDone(
      info(['T150'], [
        { id: 'T151', title: 'Next' },
        { id: 'T152', title: 'Later' },
      ]),
    ),
    { kind: 'advance', nextId: 'T151', nextTitle: 'Next', remaining: 1 },
  );
});

test('reports remaining 0 when the advancing task is the last', () => {
  assert.deepEqual(decideTaskDone(info(['T150'], [{ id: 'T151', title: 'Last' }])), {
    kind: 'advance',
    nextId: 'T151',
    nextTitle: 'Last',
    remaining: 0,
  });
});

test('reports all-done when there is no parent and no queue', () => {
  assert.deepEqual(decideTaskDone(info(['T150'])), { kind: 'all-done' });
});

// The marker outlives the commit by design (B047: nothing is written after the commit), so the
// next pcp_done has to tell "the commit landed, close the next task in this same call" from "no
// commit has been made yet, only clear the marker". The stack records the repo HEAD at close
// time; a HEAD that has moved since is the commit. Without this, every task in a sprint cost a
// second pcp_done that only said "already closed".

test('the marker is pending while the repo HEAD has not moved since the close', () => {
  assert.equal(decideClosingDisposition('a'.repeat(40), 'a'.repeat(40)), 'pending');
});

test('the marker is committed once the repo HEAD has moved', () => {
  assert.equal(decideClosingDisposition('a'.repeat(40), 'b'.repeat(40)), 'committed');
});

test('an unrecorded or unreadable HEAD is pending, never a guess', () => {
  assert.equal(decideClosingDisposition(undefined, 'b'.repeat(40)), 'pending');
  assert.equal(decideClosingDisposition(null, 'b'.repeat(40)), 'pending');
  assert.equal(decideClosingDisposition('a'.repeat(40), null), 'pending');
});

test('does not mutate the stack it is given', () => {
  const s = info(['T150'], [{ id: 'T151', title: 'Next' }]);
  const snapshot = structuredClone(s);
  decideTaskDone(s);
  assert.deepEqual(s, snapshot);
});

test('B384: a sprint that advances to its last task leaves an active task', () => {
  // Reported twice (T799, T803): after pcp_done closed the second-to-last task, the next
  // call answered "No active task" while stack.json showed an empty stack. The rule cannot
  // produce that state: advancing names the next task, so a following done sees one and
  // ends the sprint instead. If this ever fails, the handler's mutation, not the rule, is
  // writing a stale stack — look for a second writer (the commit hook).
  const first = decideTaskDone(info(['T150'], [{ id: 'T151', title: 'Last' }]));
  assert.deepEqual(first, { kind: 'advance', nextId: 'T151', nextTitle: 'Last', remaining: 0 });

  const afterAdvance = info(['T151']);
  assert.deepEqual(decideTaskDone(afterAdvance), { kind: 'all-done' });
});
