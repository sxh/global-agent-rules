import { test } from 'node:test';
import assert from 'node:assert/strict';

import { addAllRefusal, commitTargetDir, isAddAll } from '../../pcp/shell_command.ts';

// B040: `git add -A` stages every tracked change, including files that were dirty before this
// task and that the task never wrote. The commit path refuses it when the dirty set holds a
// file outside the task's change set, names them, and leaves explicit staging as the way past.

const CWD = '/projects/app';

test('isAddAll recognises whole-tree staging only', () => {
  assert.equal(isAddAll('git add -A'), true);
  assert.equal(isAddAll('git add .'), true);
  assert.equal(isAddAll('git add --all'), true);
  assert.equal(isAddAll('git -C /x add -A'), true);
  assert.equal(isAddAll('git add -A && git commit -F msg'), true);
  assert.equal(isAddAll('npm run build && git add -A'), true);
  assert.equal(isAddAll('git add -u'), true);
  assert.equal(isAddAll('git add -- .'), true);

  // A pathspec makes the add explicit; anything else is not a whole-tree add.
  assert.equal(isAddAll('git add -A docs/plan.md'), false);
  assert.equal(isAddAll('git add docs/plan.md'), false);
  assert.equal(isAddAll('git add -p'), false);
  assert.equal(isAddAll('git commit -A -m x'), false);
  assert.equal(isAddAll('git add-any-tool -A'), false);
});

test('addAllRefusal names the dirty tracked files the task did not write', () => {
  const refusal = addAllRefusal({
    command: 'git add -A',
    dirty: ['src/a.ts', 'src/b.ts', 'docs/old.md'],
    edited: ['/projects/app/src/a.ts', '/projects/app/src/b.ts'],
    cwd: CWD,
    activeTaskId: 'T170',
    pcpManaged: true,
  });

  assert.notEqual(refusal, null);
  assert.match(refusal, /docs\/old\.md/);
  assert.doesNotMatch(refusal, /src\/a\.ts/);
  assert.match(refusal, /git add /);
});

test('addAllRefusal passes when the task wrote everything that is dirty', () => {
  assert.equal(
    addAllRefusal({
      command: 'git add -A',
      dirty: ['src/a.ts'],
      edited: [CWD + '/src/a.ts'],
      cwd: CWD,
      activeTaskId: 'T170',
      pcpManaged: true,
    }),
    null,
  );
});

test('addAllRefusal passes when it is not a whole-tree add, no task is active, or unmanaged', () => {
  const base = {
    dirty: ['docs/old.md'],
    edited: [],
    cwd: CWD,
    activeTaskId: 'T170',
    pcpManaged: true,
  };
  assert.equal(addAllRefusal({ ...base, command: 'git add docs/old.md' }), null);
  assert.equal(addAllRefusal({ ...base, command: 'git add -A', activeTaskId: null }), null);
  assert.equal(addAllRefusal({ ...base, command: 'git add -A', pcpManaged: false }), null);
});

test('an edited path outside the project does not cover a dirty path inside it', () => {
  const refusal = addAllRefusal({
    command: 'git add -A',
    dirty: ['src/a.ts'],
    edited: ['/elsewhere/src/a.ts'],
    cwd: CWD,
    activeTaskId: 'T170',
    pcpManaged: true,
  });
  assert.notEqual(refusal, null);
});

test('normalises ./ and relative edited paths against the project', () => {
  const refusal = addAllRefusal({
    command: 'git add -A',
    dirty: ['src/a.ts'],
    edited: ['./src/a.ts', 'src/a.ts'],
    cwd: CWD,
    activeTaskId: 'T170',
    pcpManaged: true,
  });
  assert.equal(refusal, null);
});

test('commitTargetDir still resolves the commit repo from the command', () => {
  assert.equal(commitTargetDir('git commit -m x', CWD), CWD);
  assert.equal(commitTargetDir('git -C /other commit', CWD), '/other');
});
