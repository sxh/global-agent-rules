// Reading a shell command for the PCP guards (B040, B042).
//
// The hooks see a command string, not a working directory or a repo. These pure decisions answer
// the two questions they ask: where does this command's commit land, and is this `git add -A`
// about to stage files the task did not write. `import type` only; node loads this module without
// the plugin runtime.

import { isAbsolute, resolve } from "node:path";

/** Split a shell command into segments on `&&`, `||`, `;` and newlines, ignoring quoted separators. */
export function shellSegments(command: string): string[] {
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

/** The words of a segment, with quotes removed, so flags and pathspecs can be told apart. */
function words(segment: string): string[] {
  return segment.match(/"[^"]*"|'[^']*'|\S+/g)?.map((word) => word.replace(/^["']|["']$/g, "")) ?? [];
}

/**
 * The directory whose repo the command's commit targets: `git -C <dir>`, else the last `cd` in
 * the chain before it, else the base directory (the tool's working directory). Relative paths
 * resolve against the current directory at that point.
 */
export function commitTargetDir(command: string, baseDir: string): string {
  let cwd = baseDir;

  for (const segment of shellSegments(command)) {
    const tokens = words(segment);
    if (tokens[0] === "cd" && tokens[1] !== undefined) {
      cwd = resolve(cwd, tokens[1]);
      continue;
    }

    if (tokens[0] !== "git" || !tokens.includes("commit")) continue;

    const at = flagValue(segment, "-C");
    return at === null ? cwd : resolve(cwd, at);
  }

  return cwd;
}

/**
 * Whether the command stages the whole tree (`git add -A`, `--all`, or `git add .`). A pathspec
 * makes the add explicit and is left alone: `git add -A docs/plan.md` is not a sweep.
 */
export function isAddAll(command: string): boolean {
  const WHOLE_TREE = new Set(["-A", "--all", "-a", "-u", "--update", "."]);

  return shellSegments(command).some((segment) => {
    const tokens = words(segment);
    if (tokens[0] !== "git") return false;
    const add = tokens.indexOf("add");
    if (add === -1) return false;

    // `--` merely ends option parsing: `git add -- .` is still a whole-tree add.
    const rest = tokens.slice(add + 1).filter((token) => token !== "--");
    if (rest.length !== 1) return false;
    return WHOLE_TREE.has(rest[0] ?? "");
  });
}

export interface AddAllInput {
  readonly command: string;
  /** Repo-relative paths `git status --porcelain` reports, with PCP state already dropped. */
  readonly dirty: readonly string[];
  /** Paths this task wrote, as the tools named them (absolute or relative to `cwd`). */
  readonly edited: readonly string[];
  readonly cwd: string;
  readonly activeTaskId: string | null;
  readonly pcpManaged: boolean;
}

/**
 * B040: refuse a whole-tree add that would stage tracked files this task did not write. The
 * refusal names them, so the way past is explicit staging (`git add <path>`) or a separate
 * commit — never a blind sweep of dirt an earlier task left behind.
 */
export function addAllRefusal(input: AddAllInput): string | null {
  if (!input.pcpManaged) return null;
  if (input.activeTaskId === null) return null;
  if (!isAddAll(input.command)) return null;

  const written = new Set(input.edited.map((path) => resolve(input.cwd, path)));
  const foreign = input.dirty.filter((path) => !written.has(resolve(input.cwd, path)));
  if (foreign.length === 0) return null;

  return [
    `PCP: \`git add -A\` would stage tracked file(s) this task did not write:`,
    ...foreign.map((path) => `  ${path}`),
    `Stage what this task changed explicitly (\`git add <path>\`), or commit these separately.`,
  ].join("\n");
}
