# 21 — Saved example rig and posed SVG fixtures

Batch E (M5) · Depends on: 19 · Blocks: 22, 23.

## Goal

Produce the deliverable example assets using the real editor/core: a saved rig for
`ink-gesture.svg` and a posed, exported SVG. These fixtures must load in the runtime example
and reproduce the same pose, proving persistence and portability end-to-end.

## Read first

- [../plan.md](../plan.md) §8 (runtime), §10 Milestone 5, §15 (definition of done), §1.
- [../investigation.md](../investigation.md) §3 (artwork), §9 (contract summary).
- Tasks 19 (save/load), 16 (export). Runtime verification is task 22.

## Contract

1. Using the editor (not hand-written geometry), create a default rig with 5–6 pins:
   - at least one fixed torso/body anchor;
   - at least two movable limb pins (wrists/feet or equivalent);
   - optionally one additional fixed or movable pin.
   Choose coordinates by inspecting the actual artwork. Record the pin names and coordinates.
2. Save:
   - `fixtures/ink-gesture.rig.json` in paired mode (`embeddedSvg: null`) with the source
     filename/hash/viewBox matching `fixtures/ink-gesture.svg`;
   - keep the rig human-readable and deterministic.
3. Create a posed export:
   - move the movable limb pins into a clearly different but recognizable pose;
   - export `fixtures/ink-gesture.posed.svg` through the normal export path;
   - verify it contains genuine path geometry, no raster fallback, and the expected subpath
     count.
4. Verify:
   - `loadRig({ svg, rig })` restores the saved pose;
   - the editor reproduces the saved pose after reload;
   - the posed export matches the editor preview within tolerance;
   - runtime reproduction is verified in task 22.
5. Add a short `fixtures/README.md` describing the source, rig pin names/coordinates, how the
   posed export was produced, and how to load it.
6. Do not hand-edit rig JSON or path data unless the change is validated by the core/tests.

## Validation

Run:

```bash
npm run typecheck
npm test
npm run test:e2e
```

Plus a core/Node check that loads the saved rig against the fixture SVG and exports the same
posed geometry. Confirm file sizes are reasonable and no external references exist. The
runtime example check belongs to task 22.

## Acceptance criteria

- The saved rig loads in the editor and core and reproduces the exact pose; runtime
  verification is task 22.
- The posed SVG is genuine vector artwork with no raster fallback.
- The rig source hash/viewBox match the fixture.
- Pin names/coordinates are documented.
- The fixtures are reproducible from the editor/core, not hand-authored geometry.

## Out of scope / do not change

- Do not change the editor/core to make the example look better; report instead.
- Do not add animation or a timeline to the fixture.
- Do not commit large generated artifacts that are not required by the deliverables.
- Do not edit the source artwork.

## Stop conditions

- The editor/core cannot load the saved rig → stop; this is a persistence regression.
- The posed export differs from the editor preview → stop and report the divergence.
- The required pin set cannot be placed on the artwork without leaving the mesh → report the
  coordinates/mesh coverage and wait; do not force pins outside the mesh.
- The rig requires hand-edited fields not produced by serialization → stop and fix the
  serialization path instead.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the exact pin names/coordinates, file paths/sizes, and
runtime reproduction evidence.
