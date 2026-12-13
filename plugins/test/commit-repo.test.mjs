import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { headCommit, repoRoot, sameRepo } from '../../pcp/commit_repo.ts';
import { commitTargetDir } from '../../pcp/shell_command.ts';

// B042: the release trigger must match the repo that owns the state. The hook used to release
// the session project's closing task on ANY git commit, including `git -C other-repo commit`,
// because it only ever looked at the session directory. These decisions tell the hook which
// repo the commit landed in.

const SESSION = '/projects/rpg_prep_tool';

test('a bare git commit targets the session directory', () => {
  assert.equal(commitTargetDir('git add -A && git commit -F msg.txt', SESSION), SESSION);
  assert.equal(commitTargetDir('git commit -m "x"', SESSION), SESSION);
});

test('git -C names the repo the commit runs in', () => {
  assert.equal(commitTargetDir('git -C /projects/other commit -m x', SESSION), '/projects/other');
  assert.equal(
    commitTargetDir('cd /tmp && git -C "/a b/plugin" commit -m x', SESSION),
    '/a b/plugin',
  );
});

test('a cd before the commit moves the target and a relative -C resolves against it', () => {
  assert.equal(commitTargetDir('cd /projects/other && git commit -m x', SESSION), '/projects/other');
  assert.equal(
    commitTargetDir('cd /projects/other && git -C sub commit -m x', SESSION),
    '/projects/other/sub',
  );
  assert.equal(commitTargetDir('cd sub && git commit', SESSION), '/projects/rpg_prep_tool/sub');
});

test('a commit segment without -C or cd keeps the session directory', () => {
  assert.equal(commitTargetDir('git add -A && git -C /x commit && git commit', SESSION), '/x');
  assert.equal(commitTargetDir('ls && git commit --amend', SESSION), SESSION);
});

test('repoRoot walks to the nearest .git and stops there', () => {
  const root = mkdtempSync(join(tmpdir(), 'pcp-repo-'));
  const nested = join(root, 'packages', 'worker');
  mkdirSync(join(root, '.git'), { recursive: true });
  mkdirSync(nested, { recursive: true });

  assert.equal(repoRoot(nested), root);
  assert.equal(repoRoot(root), root);
});

test('a worktree .git file marks its own root', () => {
  const tree = mkdtempSync(join(tmpdir(), 'pcp-wt-'));
  writeFileSync(join(tree, '.git'), 'gitdir: /elsewhere/.git/worktrees/wt\n');
  const sub = join(tree, 'src');
  mkdirSync(sub, { recursive: true });

  assert.equal(repoRoot(sub), tree);
});

test('sameRepo compares roots, and a plain directory is its own root', () => {
  const a = mkdtempSync(join(tmpdir(), 'pcp-a-'));
  const b = mkdtempSync(join(tmpdir(), 'pcp-b-'));
  mkdirSync(join(a, '.git'), { recursive: true });
  mkdirSync(join(b, '.git'), { recursive: true });
  const aSub = join(a, 'nested');
  mkdirSync(aSub, { recursive: true });

  assert.equal(sameRepo(aSub, a), true);
  assert.equal(sameRepo(a, b), false);
});

test('separators inside quotes do not split the command, and a newline does', () => {
  assert.equal(commitTargetDir('git commit -m "a && b; c"', SESSION), SESSION);
  assert.equal(commitTargetDir('cd /projects/other\ngit commit -m x', SESSION), '/projects/other');
  assert.equal(commitTargetDir('git status || git commit -m x', SESSION), SESSION);
});

test('a command with no commit reports the session directory', () => {
  assert.equal(commitTargetDir('git status', SESSION), SESSION);
  assert.equal(commitTargetDir('', SESSION), SESSION);
});

test('headCommit reads the HEAD of the repo it is given', () => {
  // The stack records this at close time; a later read that differs is the commit.
  const here = fileURLToPath(new URL('../..', import.meta.url));
  assert.match(headCommit(here) ?? '', /^[0-9a-f]{40}$/);
});

test('headCommit reports null outside a repo rather than throwing', () => {
  assert.equal(headCommit(mkdtempSync(join(tmpdir(), 'pcp-nogit-'))), null);
});
