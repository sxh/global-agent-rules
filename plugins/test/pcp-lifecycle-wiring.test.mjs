import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// Wiring contract for the closing phase (B042).
//
// The handlers live in pcp/tools.ts and pcp/hooks.ts, which node --test cannot import (they
// pull in the plugin runtime), so the wiring is pinned by reading the source — the same
// technique pcp-rule.test.mjs and plan-sprint-terminology.test.mjs use for prose and ids.
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => readFileSync(join(repoRoot, rel), 'utf8');

const tools = () => read('pcp/tools.ts');
const hooks = () => read('pcp/hooks.ts');

test('pcp_plan does not ask for a confirmation it cannot receive', () => {
  // The tool activates the first task on the call; the confirmation happens in conversation
  // before the call. A "reply confirm" prompt asked for a state the plugin does not have.
  assert.doesNotMatch(tools(), /awaiting confirmation/i);
  assert.doesNotMatch(tools(), /reply "confirm"/i);
});

test('pcp_done advances the queue and leaves a closing marker, not a post-commit write', () => {
  assert.match(tools(), /stack\.closing_task_id = doneId/);
  assert.match(tools(), /releaseTask\(stack, Date\.now\(\)\)/);
});

test('the commit hook writes no state after the commit (B047)', () => {
  // The release moved to pcp_done; a post-commit write left the tree dirty and forced a
  // second "record the release" commit after every task.
  assert.doesNotMatch(hooks(), /Commit released/);
  assert.match(tools(), /stack\.closing_task_id = doneId/);
});

test('the commit hook only releases on a commit in the state’s own repo', () => {
  // B042: `git -C other-repo commit` must not touch this project's state.
  assert.match(hooks(), /commitTargetDir\(/);
  assert.match(hooks(), /sameRepo\(/);
  // The tool's own working directory is not in the command string, so a commit run with a
  // different `workdir` would otherwise be read as the session directory.
  assert.match(hooks(), /workdir/);
});

test('the write path records the task’s change set and refuses a whole-tree add (B040)', () => {
  assert.match(hooks(), /ledger\.record\(/);
  assert.match(hooks(), /ledger\.reset\(/);
  assert.match(hooks(), /addAllRefusal\(/);
});
