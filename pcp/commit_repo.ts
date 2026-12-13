// The repo a directory belongs to (B042).
//
// The commit hook must not release a project's closing task on a commit in another repo. These
// decisions compare repo roots: the nearest ancestor holding a `.git` entry — a directory, or the
// file a worktree uses — and the directory itself when there is no repo, so a non-git project
// compares by path.

import { execFileSync } from "node:child_process";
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

/**
 * The commit `dir` currently has checked out, or null where there is no repo.
 *
 * `pcp_done` records this with the closing marker, and the next close compares it
 * with the repo it finds: a HEAD that moved is the marker's commit, so the call
 * closes the next task instead of only clearing the marker (see lifecycle.ts).
 */
export function headCommit(dir: string): string | null {
  try {
    const head = execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return head === "" ? null : head;
  } catch {
    return null;
  }
}
