import { test } from 'node:test';
import assert from 'node:assert/strict';

import { EditLedger } from '../../pcp/edit_ledger.ts';

// B040: the task's change set is the files this task wrote through the edit/write tools.
// `git add -A` must not sweep in tracked files that were already dirty, so the guard compares
// the dirty set against this ledger. It is session-scoped and resets when a new task begins.

test('records and returns the files a session wrote', () => {
  const ledger = new EditLedger();
  ledger.record('s1', '/p/a.ts');
  ledger.record('s1', '/p/b.ts');

  assert.deepEqual([...ledger.edited('s1')].sort(), ['/p/a.ts', '/p/b.ts']);
  assert.deepEqual([...ledger.edited('s2')], []);
});

test('ignores an empty or missing path', () => {
  const ledger = new EditLedger();
  ledger.record('s1', '');
  ledger.record('s1', null);

  assert.deepEqual([...ledger.edited('s1')], []);
});

test('resets one session without touching another', () => {
  const ledger = new EditLedger();
  ledger.record('s1', '/p/a.ts');
  ledger.record('s2', '/q/c.ts');

  ledger.reset('s1');

  assert.deepEqual([...ledger.edited('s1')], []);
  assert.deepEqual([...ledger.edited('s2')], ['/q/c.ts']);
});
