# 05 — Example fixture, fixture test, and simple-animation group demo

Batch B · Depends on: 00, 03, 04 · Blocks: 09.

## Goal

Prove groups end to end through the real pipeline: regenerate the committed example
rig with `Hands` and `Lower Body` groups, keep the posed SVG byte-identical, update
the byte-comparison test, and replace the manual pin loop in `apps/simple-animation`
with rest-relative `translateGroup` calls.

After this task the fixture exercises group persistence and the demo exercises
name-based group movement. No editor work is required here.

---

## Read first

- [../plan.md](../plan.md) §3.7 (fixture groups and demo snippet), §5.6, §6.4, §7.
- [entry.md](entry.md) decisions D2, D5, D8, D11.
- `scripts/generate-example-fixtures.mjs`.
- `fixtures/ink-gesture.rig.json` (only to observe keys/pins; do not hand-edit).
- `fixtures/README.md`.
- `packages/core/test/rig/example-fixtures.test.ts`.
- `apps/simple-animation/src/main.ts`, `apps/simple-animation/README.md`.
- `packages/view/src/view.ts` (`RigView.render`, `setPins`, `session` getter,
  `RenderOptions.mode`).

---

## Confirmed context

- The generator creates six pins in `PINS` order, moves four movable pins, solves,
  asserts the warning list is exactly `['arap-inverted-triangles']`, then serializes
  with a fixed `createdAt` and writes two deterministic files.
- The fixture is paired (`source.embeddedSvg: null`) and currently has no `groups`.
- `example-fixtures.test.ts` replicates the pin creation in `buildPosedSession()`
  and compares `${JSON.stringify(document, null, 2)}\n` with the committed rig and
  `generated.exportSVG()` with the committed posed SVG.
- `serializeRig` writes groups after `solver` and before optional `poses`; task 03
  makes empty groups omitted.
- `session.createGroup(name, pinNames)` exists from task 04 and generates stable
  `group-N` IDs.
- `session.translateGroup(name, dx, dy)` is rest-relative and skips fixed pins.
- `RigView.render({ mode: 'interactive' })` is the existing one-step preview path;
  `view.setPins` is no longer needed by the demo.
- `playwright.config.ts` has no `simple-animation` project; this demo is validated by
  typecheck/build and, when available, a manual browser check.

---

## Contract

### 1. Generator (`scripts/generate-example-fixtures.mjs`)

After the pin loop (including all `setPinPosition` calls) and before `session.solve()`,
add:

```js
const hands = session.createGroup('Hands', ['Right Hand', 'Left Hand']);
const lowerBody = session.createGroup('Lower Body', ['Left Leg', 'Right Foot']);
assert.equal(hands.id, 'group-1', `Hands received ${hands.id}`);
assert.equal(lowerBody.id, 'group-2', `Lower Body received ${lowerBody.id}`);
assert.deepEqual(hands.pinIds, ['pin-3', 'pin-4']);
assert.deepEqual(lowerBody.pinIds, ['pin-5', 'pin-6']);
```

- Do not change pin order, positions, fixed flags, mesh options, solver options, or
  the `createdAt` constant.
- Include `groups` in the printed summary using the session's actual groups
  (`id`, `name`, `pinIds`).
- Update the stale header comment that calls the rig a v1 document; the current
  format is v2. Do not change the format/version fields.
- Do not hand-edit `fixtures/ink-gesture.rig.json`; regenerate it.

### 2. Regenerate

```bash
npm run build
node scripts/generate-example-fixtures.mjs
```

- The rig JSON now contains a `groups` array with `Hands` and `Lower Body`.
- `fixtures/ink-gesture.posed.svg` must be **byte-identical** to before. Groups are
  metadata and must not affect export geometry.
- Run the generator a second time and confirm both outputs are byte-identical between
  runs (fixture idempotence).

### 3. Fixture test (`packages/core/test/rig/example-fixtures.test.ts`)

- Add:

```ts
const GROUPS = [
  { id: 'group-1', name: 'Hands', pinIds: ['pin-3', 'pin-4'] },
  { id: 'group-2', name: 'Lower Body', pinIds: ['pin-5', 'pin-6'] },
] as const;
```

- In `buildPosedSession()`, after the pin loop and before `session.solve()`, create the
  same two groups by pin name in the same order.
- In the byte-comparison test, assert `document.groups` equals `GROUPS` (use plain
  objects/arrays as needed) and keep the existing rig/SVG byte assertions.
- In the load test, assert `loaded.groups` equals `GROUPS`, `loaded.getGroup('Hands')`
  resolves, and `loaded.pinsInGroup('Hands').map(pin => pin.name)` is
  `['Right Hand', 'Left Hand']`.
- Assert `loaded.warnings` remains `[]` (names are unique; no disambiguation).
- Do not change `POSED_VIEWBOX`, path counts, raster tolerance, or pin assertions.
- Update any test title that says "5–6 documented pins" only if the pin facts changed;
  pins do not change.

### 4. Simple animation (`apps/simple-animation/src/main.ts`)

Replace the per-pin offset loop with group translation:

```ts
function frame(now: number): void {
  const t = (now - startedAt) / 1000;
  session.translateGroup('Hands', Math.sin(t * 2) * 4, Math.cos(t * 2) * 4);
  session.translateGroup('Lower Body', Math.sin(t * 1.3) * 2, Math.cos(t * 1.3) * 2);
  // One warm-started solve step per frame; groups are ordinary pin movement.
  view.render({ mode: 'interactive' });
  requestAnimationFrame(frame);
}
```

Keep:

- `const startedAt = performance.now();` after the initial `session.resetPose();
  view.render();`.
- The existing stage lookup and error.
- The final `requestAnimationFrame(frame)` call.

Comments must state that translation is rest-relative, fixed pins are skipped, and if
a pin belongs to both animated groups the last group call wins for that frame.

### 5. Demo README (`apps/simple-animation/README.md`)

- Describe the two fixture groups and which pins they contain.
- Explain that each frame calls `translateGroup` for `Hands` and `Lower Body`,
  positions are rest-relative (no drift), fixed pins (`Torso`, `Chest`) are skipped,
  and overlapping membership is last-call-wins.
- Explain that `view.render({ mode: 'interactive' })` is the warm-started path;
  `view.render()` after `resetPose()` is the initial deterministic rest frame.
- Keep the port `4783` and the run command unchanged.

### 6. Fixtures README (`fixtures/README.md`)

- Update the byte-count table/statements for the regenerated rig. The posed SVG byte
  count must remain unchanged.
- Add the two groups to the pins/saved-pose section, including IDs, names, and member
  pin IDs.
- Keep the "generated through the public pipeline / no hand edits" explanation.
- Do not change unrelated artwork sections.

---

## Validation

```bash
npm run build
node scripts/generate-example-fixtures.mjs
node scripts/generate-example-fixtures.mjs
npx vitest run packages/core/test/rig/example-fixtures.test.ts
npm run typecheck
npm run build
```

Checks:

1. The two generator runs are byte-identical.
2. `git diff --exit-code fixtures/ink-gesture.posed.svg` succeeds (no posed geometry
   change).
3. `git diff fixtures/ink-gesture.rig.json` shows only the added `groups` block
   (plus any whitespace/key-order effect that is genuinely caused by serialization).
4. The fixture test passes with the new groups and unchanged posed SVG.
5. Root typecheck and build pass, including `apps/simple-animation`.
6. `git status --porcelain` lists this task's files plus the task-00 prerequisite
   cleanup, and no changes under `packages/` or `apps/editor/` source.

Manual check when a browser is available:

```bash
npm run dev:simple-animation
```

Open `http://localhost:4783`; confirm both groups animate from rest without drift and
`Torso`/`Chest` stay fixed. If no browser is available, say so in the handoff; do not
claim a visual check that was not performed.

---

## Acceptance criteria

- The committed rig contains `Hands` (`pin-3`, `pin-4`) and `Lower Body`
  (`pin-5`, `pin-6`) with stable `group-1`/`group-2` IDs.
- The posed SVG is byte-identical to the pre-task file.
- The fixture test builds and asserts the same groups; byte comparisons pass.
- `simple-animation` uses `session.translateGroup` plus
  `view.render({ mode: 'interactive' })`, not a manual pin-position map.
- The demo and fixture READMEs describe groups, rest-relative translation, fixed-pin
  skipping, and last-call-wins.
- No editor source changes.

---

## Out of scope / do not change

- Do not add a Playwright project or web server for `simple-animation`.
- Do not add new view APIs.
- Do not change pin coordinates, fixed flags, mesh/solver options, `createdAt`, or the
  posed SVG.
- Do not hand-edit generated JSON/SVG.
- Do not edit `README.md` top-level, `docs/`, or historical feature docs; task 10 owns
  the living docs.
- Do not create a group in the editor or add UI.

---

## Stop conditions

- The posed SVG changes after regeneration → stop; groups must not affect geometry.
- The fixture cannot be made byte-identical across two runs → stop and report the
  nondeterministic field.
- `translateGroup` changes the fixture pose or warnings → stop; group metadata must not
  be solver input.
- The fixture test requires changing pinned constants such as `SOURCE_VIEWBOX`,
  `POSED_VIEWBOX`, or path counts → stop and report the unexpected geometry change.
- The demo cannot be typechecked without adding a new API → stop and report.

---

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the new rig byte count, posed SVG byte count,
whether the posed SVG diff is empty, and whether the manual browser check was run.
