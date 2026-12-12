// Which repo a git commit lands in (B042).
//
// The hook sees a bash command string, not a working directory. A commit in another repo
// (`git -C ~/.config/opencode commit`) used to release the session project's closing task,
// because the hook only ever read the session directory's stack. These pure decisions name the
// target repo so the hook can compare it with the repo that owns the state, and leave the task
// closing when they differ.
//
// `import type` only; node loads this module without the plugin runtime.

import { existsSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";

/** Split a shell command into segments on `&&`, `||`, `;` and newlines, ignoring quoted separators. */
function segments(command: string): string[] {
  const out: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    if (quote !== null) {
      current += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === "\n" || ch === ";") {
      out.push(current);
      current = "";
      continue;
    }
    if ((ch === "&" || ch === "|") && command[i + 1] === ch) {
      out.push(current);
      current = "";
      i += 1;
      continue;
    }
    current += ch;
  }
  out.push(current);
  return out.map((segment) => segment.trim()).filter((segment) => segment !== "");
}

/** The unquoted argument of the first `flag <value>` in a segment, when present. */
function flagValue(segment: string, flag: string): string | null {
  const pattern = new RegExp(`(?:^|\\s)${flag}\\s+(?:"([^"]*)"|'([^']*)'|(\\S+))`);
  const match = pattern.exec(segment);
  if (match === null) return null;
  return match[1] ?? match[2] ?? match[3] ?? null;
}

/** Whether a segment runs `git … commit` (not e.g. `git commit-tree`). */
function isCommitSegment(segment: string): boolean {
  if (!/^git(?:\s|$)/.test(segment)) return false;
  return /(?:^|\s)commit(?:\s|$)/.test(segment);
}

/**
 * The directory whose repo the command's commit targets: `git -C <dir>`, else the last `cd` in
 * the chain before it, else the session directory. Relative paths resolve against the current
 * directory at that point.
 */
export function commitTargetDir(command: string, sessionDir: string): string {
  let cwd = sessionDir;

  for (const segment of segments(command)) {
    const cdTarget = /^cd\s+(?:"([^"]*)"|'([^']*)'|(\S+))(?:\s|$)/.exec(segment);
    if (cdTarget !== null) {
      const target = cdTarget[1] ?? cdTarget[2] ?? cdTarget[3] ?? "";
      cwd = resolve(cwd, target);
      continue;
    }

    if (!isCommitSegment(segment)) continue;

    const at = flagValue(segment, "-C");
    return at === null ? cwd : resolve(cwd, at);
  }

  return cwd;
}

/**
 * The repo root containing `dir`: the nearest ancestor holding a `.git` entry (a directory, or
 * the file a worktree uses), else `dir` itself so a non-git project compares by path.
 */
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
