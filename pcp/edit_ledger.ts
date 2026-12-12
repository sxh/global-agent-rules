// The files each session has written through an edit/write tool (B040).
//
// `git add -A` stages every tracked change, so a file left dirty before this task — or by an
// earlier task in the same session — rides into this task's commit. The ledger is the task's
// change set: the plugin records every path a write tool named, and the add-all guard compares
// the dirty set against it. It is keyed by session, so two sessions in different projects never
// see each other's edits, and it resets when a new task begins.

export class EditLedger {
  private readonly bySession = new Map<string, Set<string>>();

  /** Record a path a write tool named. An empty path is ignored (a tool that names none). */
  record(sessionID: string, path: string | null | undefined): void {
    if (typeof path !== "string" || path.trim() === "") return;
    const set = this.bySession.get(sessionID) ?? new Set<string>();
    set.add(path.trim());
    this.bySession.set(sessionID, set);
  }

  /** The paths this session has written, in no particular order. */
  edited(sessionID: string): ReadonlySet<string> {
    return this.bySession.get(sessionID) ?? new Set<string>();
  }

  /** Forget one session's edits, when a new task begins. */
  reset(sessionID: string): void {
    this.bySession.delete(sessionID);
  }
}
