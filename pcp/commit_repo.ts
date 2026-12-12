// The repo a directory belongs to (B042).
//
// The commit hook must not release a project's closing task on a commit in another repo. These
// decisions compare repo roots: the nearest ancestor holding a `.git` entry — a directory, or the
// file a worktree uses — and the directory itself when there is no repo, so a non-git project
// compares by path.

import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

/** The repo root containing `dir`, or `dir` itself when no ancestor holds a `.git` entry. */
export function repoRoot(dir: string): string {
  const start = resolve(dir);
  let current = start;
  for (;;) {
    if (existsSync(join(current, ".git"))) return current;
    const parent = resolve(current, "..");
    if (parent === current) return start;
    current = parent;
  }
}

/** Whether two paths belong to the same repository. */
export function sameRepo(a: string, b: string): boolean {
  return repoRoot(a) === repoRoot(b);
}
