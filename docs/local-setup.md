# Local Setup — OpenCode Server, Machine Notes

Relocated and corrected from `AGENTS.md` (branch `refactor/agent-layers`, 2026-09-09).
This is a human-facing machine document, not agent instructions.

## Current state (verified 2026-12-03): Obsidian panels run OpenCode 2

### Three vaults, one V2 server each

- Plugin: **opencode-obsidian 0.3.0** — the fork release `romor001/opencode-obsidian` v0.3.0
  (prebuilt main.js / manifest.json / styles.css). It is upstream 0.2.1 with the unmerged
  PR #75 folded in: 2.x route scheme, HTTP Basic on `/api/*`, `<webview>` + localStorage
  credential seeding, and `node:http` calls to dodge renderer CORS.
- Installed in CthulhuVault, ForgottenRealmsVault, HorrorOnTheOrientExpressVault. The other
  vaults (ObsidianBase, Terminus, TheGifted) have no plugin.
- Settings per vault (`<vault>/.obsidian/plugins/opencode-obsidian/data.json`):
  `serverMode: "own"`, ports **14098 / 14099 / 14100**, `hostname: 127.0.0.1`,
  `autoStart: true`, `opencodePath: /opt/homebrew/bin/opencode`, `vaultFocus: true`,
  `injectWorkspaceContext: false`.
- `autoStart: true` is now correct — the plugin derives the server password itself and hands
  it to the process. The old "autoStart must stay off" rule belonged to the V1 login-item
  arrangement and no longer applies.
- Password: derived deterministically from the hostname and port, and exported to the spawned
  server as `OPENCODE_SERVER_PASSWORD`. A server left over from a previous session is adopted
  when it carries the same value, so a stale process does not cause a 401/port clash.
- Health check: `curl -s -u opencode:<pw> http://127.0.0.1:14098/api/info` → JSON with
  `version: 2.3.2`. Without auth it answers **401**. `/global/health` does not exist in 2.x
  (it falls through to the SPA as `200 text/html`), so never judge liveness by a 200 there.
- Sessions: `POST /api/session {"title":…, "location":{"directory":"<vault>"}}`; the web app
  route is `/server/<base64url(serverURL)>/session/<id>`. `GET /session/<id>` on a 2.x server
  returns raw JSON, not the app.
- The servers are children of Obsidian: they start when the vault loads and exit with
  Obsidian. No daily restart job exists any more; if a panel misbehaves, press Cmd-R in that
  vault window (that reloads the vault and re-spawns the server).
- Rollback per vault: `~/opencode-obsidian-backup/<vault>-0.2.1-<date>/` holds the four 0.2.1
  files (`main.js`, `manifest.json`, `styles.css`, `data.json`). Restore them and reload the
  vault to return that one vault to V1 — but the V1 binary is no longer on disk, so a rollback
  also needs `opencode-v1` reinstated (GitHub release 1.19.6, `opencode-darwin-arm64.zip`).
- Keys: the macOS Keychain entries (service `opencode-server`, accounts `deepseek` and `mimo`)
  stay — `~/.zshrc` still reads the DeepSeek key from there for the provider config.

### Retired 2026-12-03: the 1.19.6 server on port 14096

- Why V1 existed: plugin 0.2.1 spoke only the V1 API (`POST /session`,
  `/session/:id/message`); a 2.x server answers 405 to all of it (upstream issue #74, fix in
  unmerged PR #75).
- Why it was retired: its per-directory instance cache could end up permanently dead —
  `/agent`, `/provider`, `/command`, `/skill` returned `499` with an empty body in ~2 ms while
  `/config` and `/session` still answered 200. Only a process restart cleared it, and the
  plugin re-created it at Obsidian start, so the panel failed at random. Fresh instances of
  the same directory on a clean server were fine, which ruled out the vault, the paths and
  the keys.
- Removed: the `OpenCodeServer` login item (System Settings entry deleted),
  `~/Applications/OpenCodeServer.app`, `~/opencode-v1/` (binary + XDG config mirror + sync
  script), the `com.steve.opencode.daily-restart` LaunchAgent,
  `~/.hermes/scripts/opencode_server_daily_restart.sh`, and the port-14096 listener.
- Kept deliberately: `~/.opencode/bin/opencode` (the 1.x curl install, still first on PATH
  behind the `opencode` alias in `.zshrc`) — that is the CLI rollback, not part of the
  Obsidian stack.

### Historical: the V1 pin (2026-11-20 → 2026-12-03, removed)

The panel was pinned to OpenCode 1.19.6 for two weeks because `opencode-obsidian` 0.2.1 spoke
only the V1 HTTP API while OpenCode 2 serves `/api/*` behind Basic auth and answers 405 to
every V1 call. V1 would not start on the shared config (the V2-only `permissions` key is a hard
error), so it ran from `~/opencode-v1/` with `XDG_CONFIG_HOME=~/opencode-v1/xdg` and a
`sync-config.sh` that rebuilt the mirror at each launch. All of that was deleted on 2026-12-03
when the fork build made V2 viable; the reasoning is preserved above and in the
`obsidian` skill's `references/opencode-server-troubleshooting.md`.

### Local models — ABANDONED (decision, 2026-10-05)
- **Decision:** local inference is abandoned on this machine. User's words: "Local does not
  work on this machine, I have given up."
- **Consequence — do not do this again:** do not propose, configure, benchmark, or
  troubleshoot a local model provider. Use a hosted model instead; the cheap hosted options
  are materially better than anything that ran locally.
- **Removed 2026-10-05:** the `qwen36` and `local-model` provider blocks in
  `~/.config/opencode/opencode.json` (both pointed at `http://localhost:1234/v1`).
- **Left in place, unreferenced:** Homebrew `llama.cpp` (`/opt/homebrew`), the GGUF files
  under `~/models/` (`qwen3.6-35b-a3b`, `minicpm5-2b`, `qwen3.5-9b`), and
  `~/models/qwen3.6-35b-a3b/serve.sh`. Nothing in the config points at them any more.
- **Why it failed (for the record):** OpenCode's global rules file makes every request
  ~30k tokens, so a local model needs `-c 65536` or it rejects the request outright; on a
  32GB M1 Pro that context is wired memory and cannot page, which left no headroom.
  Measured decode was also unusably slow at long context.

### Hermes — what actually gates a command (verified 2026-10-05)

Context: on 2026-10-05 an agent session ran `uv pip install` into the Hermes venv without
asking. The rule that covers it ("System changes need permission") was scoped to OpenCode
sessions and had no enforcement in Hermes, so this records what Hermes can actually enforce.

- **`approvals.mode` (manual/smart/off) does NOT gate package installs.** An approval prompt
  only happens for commands matching the ~107 patterns in `tools/approval_detection.py`
  (`rm -rf`, pipe-remote-to-shell, …). `tools/approval.py` returns early on anything
  unflagged — `if not is_dangerous: return _approved()` — so `pip install`, `brew install`
  and `npm install` were auto-approved with no prompt in **every** mode, including manual.
  Adding `approvals.smart_policy` text would not help either: the smart reviewer only ever
  sees already-flagged commands. **There is no native "ask before this command" gate for
  unflagged commands.**
- **The only unconditional, user-editable lever is `approvals.deny`**
  (`tools/approval_floors.py`): a list of fnmatch globs, case-insensitive, matched against
  the same normalised/deobfuscated command variants the danger detector uses, and it fires
  *before* yolo / `mode: off`. Semantics are **BLOCK, not ask** — it can never be approved
  through the agent.
- **Set 2026-10-05** so Hermes cannot change the environment without the user doing it:
  globs for `brew install|upgrade|uninstall`, `pip|pip3 install`,
  `uv pip|tool|python install`, `npm install`, `npm i -g`, `yarn global add`,
  `pnpm add -g`, `gem|cargo|go install`, and the apt/dnf/pacman/apk forms.
  Scope: the Hermes terminal tool only — OpenCode sessions are unaffected.
  Inspect with `hermes config get approvals.deny`; lift or narrow with
  `hermes config set approvals.deny '[...]'`.
- **Expected consequence:** a legitimate project-local install now fails with
  "BLOCKED: this command matches the user-defined deny rule …". The user runs it themselves,
  or the pattern is narrowed. That trade is intended — under-blocking is what failed.
- **Verified the gate fires** (both paths): `echo "pip install nothing-here"` and the
  compound `cd /tmp && echo "uv pip install probe"` both BLOCK; `echo gate-control-ok` runs.
  Probes that are harmless if the gate *doesn't* fire are deliberate — never probe a
  deny rule with a command that would actually install something.
- **Not yet filed upstream:** user-configurable *require-approval* globs (the ask-counterpart
  of `approvals.deny`) would replace the blunt block. `approvals.deny` is the workaround.

### Hermes — web search backend health check (2026-10-05)

For 13 days the configured search backend was missing from the runtime venv. Every
`web_search` call failed, was silently served by the keyless rescue ring, and returned an
empty list that read as "no results" — see the search-rescue response issue filed upstream
(`NousResearch/hermes-agent#133473`) and the root cause (`#125556`).

- Script: `~/.hermes/scripts/search_backend_health.sh` — asserts `ddgs` imports in the
  runtime venv and that a live control query returns ≥1 result.
- Cron: **Web search backend health check** (`bccf672a2731`), daily 08:00, `no_agent`,
  delivers to WhatsApp. Watchdog pattern: silent stdout sends nothing, so it speaks only
  when broken.
- **Delivery leg verified end-to-end, 2026-10-05** — not assumed from the weekly liveness
  job. A throwaway `no_agent` probe job printed one labelled line, fired manually, and the
  send was confirmed both in the scheduler log
  (`cron.scheduler: Job '<id>': delivered to whatsapp:447799188238@s.whatsapp.net`) and by
  the message appearing on the user's phone. The probe job and script were then deleted.
  A watchdog whose alert cannot reach the user is worse than none, so re-run this probe if
  the WhatsApp bridge is ever re-paired.
- Test the alert path without breaking anything:
  `HERMES_HEALTH_PY=/opt/homebrew/bin/python3.11 bash ~/.hermes/scripts/search_backend_health.sh`

---

## Legacy documentation (launchd era — superseded, kept for the diagnosis notes)

The section below is the original AGENTS.md text describing the launchd-based setup. The
launchd agent no longer exists; the API-key-inheritance problem it documents is still the
reason the login-item architecture exists.

This configuration lives outside any project — it's a macOS launchd agent that keeps the opencode server permanently running for the Obsidian plugin (`opencode-obsidian`).

### The Problem

The Obsidian plugin spawns opencode as a child process, inheriting Obsidian's environment. Obsidian is a macOS GUI app and **does not** inherit shell environment variables from `.zshrc`/`.bashrc`. This means:

- `OPENCODE_DEEPSEEK_API_KEY` set in `.zshrc` is invisible to the server
- Every reboot or plugin restart requires re-entering or re-setting the API key
- The vault-level `opencode.json` (at `ForgottenRealmsVault/opencode.json`) can specify a mismatched model that overrides the global config

### The Fix: Launchd Agent

The server is managed by `~/Library/LaunchAgents/com.opencode.server.plist`:

```xml
<key>Label</key>
<string>com.opencode.server</string>
<key>ProgramArguments</key>
<array>
    <string>/opt/homebrew/bin/opencode</string>
    <string>serve</string>
    <string>--port</string>
    <string>14096</string>
    <string>--hostname</string>
    <string>127.0.0.1</string>
    <string>--cors</string>
    <string>app://obsidian.md</string>
</array>
<key>EnvironmentVariables</key>
<dict>
    <key>OPENCODE_DEEPSEEK_API_KEY</key>
    <string><API_KEY_HERE></string>
</dict>
<key>RunAtLoad</key>
    <true/>
<key>KeepAlive</key>
    <true/>
```

Key properties:
- **`RunAtLoad: true`** — starts at user login (launchd loads all `~/Library/LaunchAgents/` plists at login)
- **`KeepAlive: true`** — auto-restarts if it crashes
- **`EnvironmentVariables`** — the API key lives **inside the plist**, not in a shell config file, so it survives reboots
- **Port 14096** — matches the Obsidian plugin's configured port

### Obsidian Plugin Settings

The plugin should NOT manage its own server since launchd handles it:

```json
{
  "port": 14096,
  "hostname": "127.0.0.1",
  "autoStart": false,
  "useCustomCommand": false,
  "opencodePath": "/opt/homebrew/bin/opencode",
  "projectDirectory": ""
}
```

Set in the plugin settings panel:
- **Auto-start server**: OFF
- **Use custom command**: OFF
- **OpenCode executable path**: `/opt/homebrew/bin/opencode`

### Verification Commands

```bash
# Check server is running
lsof -i :14096 | grep LISTEN

# Verify the API key is in the server's environment
ps eww -p $(pgrep -f "opencode.*14096.*obsidian" | head -1) | tr ' ' '\n' | grep DEEPSEEK

# Check launchd registration
launchctl list | grep opencode

# View server logs
cat /tmp/opencode.out.log
cat /tmp/opencode.err.log

# Manually load/unload
launchctl load ~/Library/LaunchAgents/com.opencode.server.plist
launchctl unload ~/Library/LaunchAgents/com.opencode.server.plist
```

### Vault-Level opencode.json

The file at `ForgottenRealmsVault/opencode.json` should only override model if intentional. The global config at `~/.config/opencode/opencode.json` is the source of truth for provider/model setup.

### When It Breaks

If the connection is lost after a reboot:
1. Verify the launchd agent is loaded: `launchctl list | grep opencode`
2. Verify the server is listening: `lsof -i :14096`
3. Verify the API key is present: `ps eww -p <PID> | grep OPENCODE`
4. If missing, recreate the plist with a fresh API key and `launchctl load`

