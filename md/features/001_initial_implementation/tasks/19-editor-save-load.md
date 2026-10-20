# 19 — Editor save/load and history completeness

Batch D (M4) · Depends on: 13, 18 · Blocks: 20, 22.

## Goal

Wire the versioned rig format into the editor: save/download a rig, optionally embed the
source, load a rig plus its SVG (or embedded source), validate/hash it, restore the exact
pose, and warn before discarding unsaved work. Confirm undo/redo covers all rig edits.

## Read first

- [../plan.md](../plan.md) §7.5–7.6 (state/history, save/load), §6 (rig), §10 Milestone 4.
- [../investigation.md](../investigation.md) §7 (assumptions), §8 (portability risk).
- Tasks 13 (history/inspector), 18 (schema/serialize/load).

## Contract

1. Save:
   - toolbar action downloads `<source-base>.rig.json`;
   - default paired mode (`embeddedSvg: null`);
   - an “Embed source” checkbox/toggle stores the sanitized SVG in the rig;
   - show success/error feedback and clear the dirty flag on success;
   - saving does not add an undo entry.
2. Load:
   - accept a rig JSON file plus an SVG file, or a rig with embedded source;
   - validate the schema, hash, and mesh/pin references through task 18;
   - on success, replace the session, restore mesh/pins/pose/solver settings, reset history,
     clear warnings/selection appropriately, re-render, and mark clean;
   - on failure, keep the current document untouched and show an actionable error;
   - source mismatch warns and requires explicit confirmation unless the rig is embedded.
3. Unsaved changes:
   - track dirty state from all rig edits;
   - importing a new SVG or loading a rig while dirty prompts Save / Discard / Cancel;
   - do not silently discard work.
4. History completeness:
   - verify undo/redo after save/load does not resurrect a stale document unexpectedly;
   - loading resets the undo stack (document this behavior);
   - all pin/mesh/solver edits remain undoable as defined in task 13.
5. Named poses (open decision A6):
   - the v1 rig schema supports named poses, but do not add named-pose UI unless the user
     explicitly requests it;
   - record the decision and leave the schema-only default documented.
6. File UX:
   - use standard download/upload flows, no server persistence;
   - accept `.json`, `.svg`, and `application/json`/`image/svg+xml` as appropriate;
   - show the source filename/hash status in the UI or status bar.
7. Do not implement the runtime example or final docs.

## Validation

Add Playwright tests under `apps/editor/test/`:

- save a rig, change pins, load the saved rig, and reproduce the pose;
- save with embedded source and load without a separate SVG;
- load a rig against a mismatched SVG and confirm the warning/confirmation;
- load an invalid rig and confirm the current document is unchanged;
- dirty state prompts before importing/loading;
- undo/redo still works after a save/load cycle;
- no console errors.

Manual check: save the fixture rig, reload it, and verify mesh/pins/pose/settings match.

## Acceptance criteria

- Save/load round-trips the exact pose and settings.
- Paired and embedded modes work.
- Source mismatch and invalid rigs are handled safely.
- Unsaved work is never silently discarded.
- History state is consistent after load.
- The runtime example remains unimplemented.

## Out of scope / do not change

- Do not implement the example rig fixtures (task 21) or runtime example (task 22).
- Do not change the rig schema to make the UI easier; report instead.
- Do not add cloud/account persistence.
- Do not implement named-pose UI unless explicitly approved.
- Do not edit the fixture or planning artifacts.

## Stop conditions

- Loading a valid rig changes the pose or mesh → stop; this is a portability failure.
- Dirty-state prompting cannot prevent data loss → stop and report.
- Undo/redo after load produces inconsistent state → stop; this is a data-loss risk.
- A required save/load behavior is not covered by the rig schema → report before extending it.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include save/load file formats, dirty-state behavior, and undo
behavior after load.
