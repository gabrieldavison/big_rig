# 03 — Session, persistence, and compatibility verification

Batch B · Depends on: 02 · Blocks: 05, 06.

## Goal

Prove that calibration reaches every fresh-session path, and nothing else. A fresh session must
calibrate; a prebuilt mesh must bypass generation; a saved rig must keep its stored mesh and
concrete options verbatim; `rebuildMesh` must merge concrete options and must not re-calibrate
or run the guard. This task adds tests and, only if a test exposes a real defect, the smallest
session fix. Task 02 already owns the generator behaviour.

---

## Read first

- [../plan.md](../plan.md) §3.2, §3.4, §6.2, §9 amendments A–C.
- [../investigation.md](../investigation.md) §3.7–§3.8.
- [02-generate-mesh-calibration-and-guard.md](02-generate-mesh-calibration-and-guard.md).
- [entry.md](entry.md) decisions D1, D3, D5, D7 and assumptions A4, A8.
- `packages/core/src/session/session.ts`:
  - `SessionInitOptions` (~279), `CreateSessionOptions` (~325), `RigSessionImpl` constructor,
  - `rebuildMesh` (~842), `createSessionFromParsed` (~1267), `createSession` (~1297).
- `packages/core/src/rig/serialize.ts` (`serializeRig`, `generator.options` ~160).
- `packages/core/src/rig/load.ts` (`loadRig`, stored-mesh reuse, ~259).
- `docs/rig-format.md` ("stored mesh is authoritative", generator options provenance).
- `packages/core/test/rig/helpers.ts`, `packages/core/test/rig/roundtrip.test.ts`,
  `packages/core/test/session/rebuild.test.ts`, `packages/core/test/rig/example-fixtures.test.ts`.
- `packages/core/test/mesh/meshTestDocuments.ts` (created by task 02).

---

## Confirmed context

- `createSessionFromParsed` uses `options.mesh ?? generateMesh(parsed, options.meshOptions)`, so a
  supplied mesh already bypasses generation. This task locks that with a test.
- `createSession` forwards `meshOptions: options.mesh` (the public field is named `mesh`, typed
  `MeshOptions`).
- `RigSessionImpl.rebuildMesh` resolves `{ ...this._mesh.generator.options, ...options }` with
  `resolveMeshOptions` and calls `generateMesh` with a fully populated object. Consequently:
  - calibration never runs there (all fields explicit),
  - the guard never runs there (no auto fields),
  - the stored concrete values carry forward except for the patched field.
- `loadRig` builds a session with the stored mesh; it never calls `generateMesh`.
- `fixtures/ink-gesture.rig.json` and `fixtures/simple/*.rig.json` contain stored meshes and
  must not be regenerated.

---

## Contract

### 1. Fresh-session calibration

No production change is expected. Verify:

- `createSession({ svg: LARGE_VIEWBOX_SVG })` produces the calibrated options
  (`10.257 / 3.419 / 40.45`) and a mesh at or below 12,000 vertices.
- `createSessionFromParsed(parseSvg(LARGE_VIEWBOX_SVG))` produces the same options and mesh
  arrays as `generateMesh` on the same parsed document.
- `createSessionFromParsed(parsed, { meshOptions: { cage: 'ink' } })` calibrates the omitted
  density fields and uses the ink target-edge floor.

### 2. Prebuilt mesh bypass

- `createSessionFromParsed(parsed, { mesh: prebuilt })` returns the supplied mesh verbatim
  (same vertices, triangles, stats, and `generator.options`), even when
  `meshOptions` would otherwise calibrate. Use the task-02 over-budget document or a synthetic
  mesh whose options differ from the calibrated values, so a regenerate would be obvious.
- `createSessionFromParsed(parsed, { mesh: prebuilt, meshOptions: { dilation: 99 } })` does not
  touch the prebuilt mesh.

### 3. Rig round-trip

- Serialize a session built from `LARGE_VIEWBOX_SVG` with `serializeRig(session,
  { fileName: 'large.svg', createdAt: FIXED_TIME })`, then `loadRig({ svg, rig })`.
- The loaded session must carry identical vertices/triangles (JSON string comparison), the same
  `generator.options`, the same `stats`, and the same pin/group data if any were added. This is
  stored-mesh fidelity, not a fixture-byte freeze.
- Loading must not regenerate: use a rig whose stored `generator.options` differ from what
  calibration would derive (for example the committed ink rig or a hand-adjusted options block
  from a serialized session) and assert the stored values survive.
- The rig `generator.version` stays `2`; no new field appears.

### 4. `rebuildMesh` merge

- Build a calibrated session, then `rebuildMesh({ targetEdgeLength: <coarser explicit value> })`.
  The resulting `generator.options` must keep the session's calibrated dilation and simplify and
  apply the explicit target edge. The mesh must be regenerated with those explicit values.
- `rebuildMesh({})` keeps every stored option and produces the same mesh arrays as a fully
  explicit `generateMesh` call with those options.
- `rebuildMesh` never emits `mesh-auto-coarsened`, including when the explicit patch creates a
  mesh above 12,000 vertices. Do not add a guard to `rebuildMesh`.
- Failure-path semantics (invalid option, pin reinsertion failure) are unchanged.

### 5. Existing fixture and simple-rig compatibility

- `fixtures/ink-gesture.rig.json` loads with its stored ink cage and `targetEdgeLength 1.0`.
- `fixtures/simple/first.rig.json` and `tree.rig.json` load with their stored meshes unchanged
  (compare vertex/triangle counts against the committed rig JSON if useful).
- `node scripts/generate-example-fixtures.mjs` is **not** run in this task; the script's
  `mesh: { cage: 'ink' }` path is covered by `example-fixtures.test.ts` in the final gate.

---

## Tests

Add `packages/core/test/session/scale-defaults.test.ts`:

1. Fresh `createSession` on the large document calibrates and stays within budget.
2. `createSessionFromParsed` matches `generateMesh` options and arrays.
3. `meshOptions` calibration through `createSessionFromParsed` (including `cage: 'ink'` floor).
4. Prebuilt mesh bypass (with and without conflicting `meshOptions`).
5. Serialize → load round-trip preserves mesh and options; loading a rig with non-calibrated
   stored options keeps them.
6. `rebuildMesh` merges concrete options and does not re-calibrate.
7. `rebuildMesh({})` equals a fully explicit generation.
8. `rebuildMesh` on an over-budget explicit target edge emits no `mesh-auto-coarsened` warning
   (or is skipped if that mesh cannot be built cheaply; state why in the test comment).
9. Committed ink rig still loads with ink/1.0 (may already be covered elsewhere; add only what
   is not).

Do not duplicate generator/guard tests from task 02.

---

## Validation

```bash
npm run typecheck --workspace @big-rig/core
npx vitest run packages/core/test/session/scale-defaults.test.ts
npx vitest run packages/core/test/session packages/core/test/rig
npx vitest run packages/core/test
npm run typecheck
npm test
```

Checks:

- All new tests pass.
- The full core and root unit suites pass.
- No fixture file was regenerated or hand-edited (`git status --short fixtures/` is empty).
- No editor or doc change.

---

## Acceptance criteria

- Fresh `createSession`/`createSessionFromParsed` calls calibrate.
- Prebuilt meshes bypass generation entirely.
- Saved rigs keep stored meshes and options; no calibration on load; version stays 2.
- `rebuildMesh` merges concrete options, does not re-calibrate, and does not apply the guard.
- Committed rigs still load unchanged.
- No production code change unless a test exposes a real defect; any such change is minimal and
  reported explicitly.

---

## Out of scope / do not change

- Do not change the rig schema, migration, serializer, `loadRig`, or version.
- Do not add an auto flag or recalculation on load.
- Do not change `rebuildMesh` semantics, pin reinsertion, or error handling.
- Do not regenerate fixtures or run the fixture generator.
- Do not change editor code or Playwright specs.

---

## Stop conditions

- A fresh session does **not** calibrate → report the exact call path; do not patch the session to
  force it if the generator wiring is wrong (return to task 02).
- A loaded rig regenerates or re-calibrates → stop and report; do not "fix" it by rewriting stored
  options.
- `rebuildMesh` emits `mesh-auto-coarsened` or changes unpatched options → stop and report; the
  issue is in task 02's auto-field detection, not in the session.
- The round-trip differs from the **stored mesh data** → stop; do not update the fixture in this
  task. Committed fixture bytes are only compared as diagnostics.

---

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the new test count, the loaded rig vertex/triangle counts, and
any production change with its justification.
