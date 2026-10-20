# 23 — README and technical documentation

Batch E (M5) · Depends on: 18, 21, 22 · Blocks: 24.

## Goal

Document the finished tool honestly and usefully: installation, development, testing, usage,
architecture, rig format, UI/HIG decisions, measured performance, known limitations, and
future improvements. The docs must match the implemented behavior, not the aspiration.

## Read first

- [../plan.md](../plan.md) §1 (outcome), §3 (constraints), §5–6 (engine/rig), §7 (editor),
  §12 (targets), §13 (risks), §15 (definition of done).
- [../investigation.md](../investigation.md) §3–5 (evidence/trade-offs), §8 (risks).
- The M2/M3/M4 review artifacts and the actual implementation.
- `fixtures/README.md` from task 21.

## Contract

Create/update:

1. Root `README.md`:
   - what `big_rig` is and is not (static pose editor, not animation);
   - prerequisites and install;
   - commands: dev editor, dev runtime, build, typecheck, unit tests, E2E, benchmark;
   - quick start with `fixtures/ink-gesture.svg`;
   - editor workflow (import → pins → pose → reset → export/save/load);
   - repository layout and package boundaries;
   - links to the deeper docs and the planning artifacts.
2. `docs/technical-approach.md`:
   - mesh pipeline: rasterization, dilation, contours, CDT, refinement, determinism;
   - ARAP primary and MLS fallback, pin constraints, barycentric field;
   - adaptive Bézier reconstruction and identity fast path;
   - coordinate/transform conventions;
   - measured performance and mesh statistics from the reviews;
   - technical compromises and limitations (thin bridges, Bézier growth, unsupported content,
     transforms, outside-mesh fallback);
   - future improvements (radius influence, bridges/regions, rotation-around-pin, worker,
     animation runtime).
3. `docs/rig-format.md`:
   - v1 schema with a field table and example;
   - coordinate space, source hash, paired vs embedded source;
   - validation/migration behavior;
   - public API example for loading and setting pins;
   - versioning policy.
4. `docs/ui-guidelines.md`:
   - the HIG principles used and how they map to the editor;
   - classic-Mac-inspired visual tokens and restrained-ornamentation rule;
   - pin shapes/states, selection, feedback, undo/reset, progressive disclosure;
   - keyboard shortcuts and accessibility notes.
5. Include the review artifacts (`reviews/m2-review.md`, etc.) or link them, and state any
   unresolved uncertainty clearly.

## Validation

- Read the docs against the actual code and scripts; correct stale names/commands.
- Check every relative link resolves.
- Run the documented commands from a clean checkout (or report any environment limitation).
- Confirm no claim exceeds the implemented behavior; mark unverified items explicitly.
- Confirm no raster fallback, no animation, and no forbidden dependencies are implied.

## Acceptance criteria

- A new developer can install, run, test, and use the editor/runtime from the README.
- The technical document explains the actual algorithm and its limitations.
- The rig format document matches the implemented schema.
- The UI document explains the HIG/classic-Mac decisions without claiming literal 1995 fidelity.
- Performance/limitations are grounded in measured evidence or marked unverified.

## Out of scope / do not change

- Do not implement features while documenting them.
- Do not claim visual/manual verification that was not performed.
- Do not omit known limitations or unresolved decisions.
- Do not edit the source fixture or planning artifacts except to add links if needed.

## Stop conditions

- Documented commands do not work → stop and report; fix the docs or the integration, not by
  inventing a command.
- The implementation diverges materially from the plan → document the divergence and flag it
  for the final acceptance task; do not silently rewrite the contract.
- A limitation has no evidence → mark it unverified rather than asserting it.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include links checked, commands run, and any claims marked
unverified.
