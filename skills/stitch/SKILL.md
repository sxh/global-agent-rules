---
name: stitch
description: >-
  Use when the user invokes /stitch, turns an existing app or codebase into
  Stitch designs, captures or uploads screens, generates screens or variants,
  edits screens, extracts or uploads DESIGN.md, manages design systems, reviews
  a running app against DESIGN.md, or runs stitch CLI commands.
---

# Stitch

Route the user's request to the matching workflow or reference below, and run the `stitch` CLI directly for every action. Run `stitch status --flow=design --json` first when repository, dev server, or project state matters.

## Route by intent

- Turn an existing app or codebase into a Stitch project with captured screens and `DESIGN.md`: [references/code-to-design.md](references/code-to-design.md)
- Discover routes or capture HTML snapshots from a dev server, browser, or built file: [references/capture-screens.md](references/capture-screens.md)
- Upload captured HTML, images, or `DESIGN.md` to a Stitch project: [references/upload.md](references/upload.md)
- Extract a `DESIGN.md` specification from existing frontend code: [references/design-md.md](references/design-md.md)
- Author, validate, or sync `DESIGN.md` with the design flow state machine: [flows/design.md](flows/design.md)
- List, inspect, create, update, or apply Stitch design systems: [references/design-system.md](references/design-system.md)
- Generate new screens, explore variants, or edit existing screens on Stitch Canvas: [references/generate-screens.md](references/generate-screens.md)
- Enhance a rough UI prompt with design vocabulary and style terms: [references/prompt-keywords.md](references/prompt-keywords.md)
- Map product types, component patterns, and layouts before generating screens: [references/design-mappings.md](references/design-mappings.md)
- Review a running local app against `DESIGN.md` using a captured snapshot: [flows/review.md](flows/review.md)
- Run a specific command or inspect flags and input schemas: `stitch --help`, `stitch <command> --help`, `stitch <command> <resource> --schema`

## Operational rules

- **Check flow state first**: `stitch status --flow=design --json` evaluates the design state machine (`data.state`, `data.nextAction`, `data.facets.capture.devServerUrl`, `data.facets.design`). Bare `stitch status --json` checks sign-in and `canvas.present` only and returns no flow state.
- **Capture rather than generate when importing code**: When turning an existing app into Stitch designs, capture real views with `stitch capture` and upload them with `stitch upload screen`. Never call `stitch generate screen` during code import.
- **Keep the repository clean during capture**: Never edit files in `src/` to bypass login screens or write capture scripts into the repo. `stitch capture browser --url="http://localhost:PORT/ROUTE" -o .stitch/captured-dom.html --json` also writes `.stitch/verify-capture.png` and never uploads automatically. If an auth gate or modal blocks the view, drive the live tab with `chrome-devtools` (`take_snapshot`, `click`, `fill`, `navigate`) and re-run `stitch capture browser --page 1 -o .stitch/captured-dom.html --json` to capture without reloading.
- **Pause before binding or batch uploads**: Confirm with the user before binding a project (`stitch config set project <project-id>`) or uploading a batch of screens.
- **Resolve and link Canvas URLs**: Resolve links with `stitch url project <project-id>` or `stitch url screen <screen-id> --project <project-id>` rather than constructing Canvas URLs by hand, and present them to the user as clickable Markdown links (for example `[Open in Stitch Canvas](<url>)`) instead of inline bare URLs wrapped mid-sentence.

## Known issues (local notes)

- **`edit screen` fails on screens created in an earlier session.** On CLI 0.13.0 a screen created in a previous session returns `success:false` with `error.code: EDIT_NOT_SAVED`, "Stitch replied that it changed screen … but the HTML is unchanged, so the edit wasn't saved", even though `agentText` claims the change was applied. It reproduces with a single-attribute prompt, with `--no-cache`, with `--model GEMINI_3_5_FLASH_LITE`, and on every old screen in the project, while `get screen`, `download screen`, `generate screen` and `generate variants` all work, and `edit screen` succeeds on every screen created in the current session (generated or variant). A second project failed differently, with `API_ERROR: Tool Call Failed [edit_screens]: Precondition check failed.`
  **Do not retry the same edit more than twice; switch to this instead:** `stitch generate variants --project <project> --screen <old-screen-id> --prompt "<the change you wanted>" --count 1 --creativeRange REFINE --aspects LAYOUT --json`, then iterate with `stitch edit screen` on the returned variant screen id. Reproduced and worked around on 2026-12-07; report upstream with `stitch feedback` if still present after a CLI upgrade.
- **`find screens` can omit screens created in the current session.** After `generate screen`/`generate variants`, `stitch find screens --project <id>` may keep listing only the older screens while `stitch get screen <new-id>` resolves the new one by id. Take ids from the generate/edit response (`data.id`, `data.resultScreenId`, `variants[].id`, or `canvasUrl`'s `node-id`) rather than from the listing.
- **Applying a design system creates a successor screen.** `stitch edit screen <id> --design-system <ds-id>` succeeds on screens created in the current session and returns `resultScreenId`; the pre-edit id can still resolve, so generated/styled pairs accumulate on the Canvas. Use the `resultScreenId` for links and plan for the extra node when gauging project size.
- **Individual screens cannot be deleted; projects can.** `stitch delete screen` is not a supported resource. When a prototype project grows too large to browse or view, rebuild a clean project: `stitch create project --title "<name>"`, `stitch upload design DESIGN.md --project <new>`, `stitch upload screen <captured.html|png> --project <new> --title "<title>"` for the screens worth keeping, point tracked project config (for example `.stitch.json`) and any docs that name the project at the new id, then `stitch delete project --id <old> --yes`. Uploaded HTML snapshots render their external assets and links to the deleted project's ids go dead.
