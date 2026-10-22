# 04 — Rig options and format: drop `type`, `fallback`, `inversionPolicy`

Batch A · Depends on: 03 · Blocks: 05, 06, 07, 08.

## Goal

Make `SolverOptions` contain only settings that change behaviour, and remove the three legacy
fields from the schema, serialization, cloning, and option resolution. Legacy rigs must keep
loading: Zod strips unknown keys, so no migration and no version bump.

---

## Read first

- [../plan.md](../plan.md) §3.1 (types), §3.2 (format), §5.2 check 1 (legacy tolerance).
- [../investigation.md](../investigation.md) §3.5 (schema/serialization facts).
- `packages/core/src/rig/types.ts:70-210` (`SolverOptions`, `ResolvedSolverOptions`,
  `DEFAULT_SOLVER_OPTIONS`, `resolveSolverOptions`).
- `packages/core/src/rig/schema.ts:80-120` (`rigSolverSchema`, surrounding doc comments).
- `packages/core/src/rig/serialize.ts:190-220` (solver block).
- `packages/core/src/rig/load.ts:230-260` (solver restore object).
- `packages/core/src/session/immutable.ts:75-100` (`cloneSolverOptions`).
- `packages/core/test/rig/roundtrip.test.ts:15-40,60-80`, `packages/core/test/rig/validation.test.ts:110-190`,
  `packages/core/test/session/pins.test.ts:300-350,455-500`,
  `packages/core/test/session/rebuild.test.ts:150-180`,
  `packages/core/test/rig/example-fixtures.test.ts:69-97`.

## Confirmed context

- `SolverOptions` is the single option shape (the file header says other modules must not redefine
  it); it is re-exported publicly through `rig/index.ts` and `core/src/index.ts`.
- `rigSolverSchema` is a plain `z.object`; Zod strips unknown keys by default, so removing `type`,
  `fallback`, and `inversionPolicy` makes legacy documents load with those keys dropped rather than
  rejected. `options` keys are stripped the same way.
- `serializeRig` self-checks its output against the schema before returning; removing the fields from
  both sides keeps that check meaningful.
- `cloneSolverOptions` is used by `snapshot()`/`restore()` and must produce the reduced shape.
- `load.ts` currently rebuilds the options as `{ type: document.solver.type, ...options }`.
- `packages/core/test/rig/example-fixtures.test.ts:78` passes `{ type: 'mls', maxIterations: 10,
  influence: 'local' }`; it must compile after this task even though the bytes are regenerated in
  task 05.
- `packages/core/bench/m2.bench.ts` still passes removed fields; the bench is fixed in task 06, so the
  full core typecheck is not green until then.

## Contract

### `packages/core/src/rig/types.ts`

```ts
export interface SolverOptions {
  /** Local/global iterations for the ARAP solve. Default 64. */
  maxIterations?: number;
  /** Position convergence tolerance in viewBox units. Default 1e-6. */
  tolerance?: number;
  /** Only `'uniform'` is supported. */
  weights?: 'uniform';
  /** `'auto'` derives the radius from rest-mesh cage density. */
  influenceRadius?: 'auto' | number;
  /** `'layer'` solves the whole mesh; `'local'` restricts to the posed region. */
  influence?: 'local' | 'layer';
}

export interface ResolvedSolverOptions {
  // same five fields, required
}

export const DEFAULT_SOLVER_OPTIONS: Readonly<ResolvedSolverOptions> = Object.freeze({
  maxIterations: 64,
  tolerance: 1e-6,
  weights: 'uniform',
  influenceRadius: 'auto',
  influence: 'layer',
});
```

- `resolveSolverOptions(options: Partial<SolverOptions> = {}): ResolvedSolverOptions` keeps the
  existing `RangeError` messages for `maxIterations`, `tolerance`, `weights`, `influenceRadius`,
  and `influence`, and returns only the five fields.
- Delete the `type`, `fallback`, and `inversionPolicy` validations and the prose that documents the
  fallback policy. Keep the prose explaining `influenceRadius: 'auto'` and `influence: 'layer'`.

### `packages/core/src/rig/schema.ts`

```ts
export const rigSolverSchema = z.object({
  options: z.object({
    maxIterations: positiveInteger,
    tolerance: positiveFiniteNumber,
    weights: z.literal('uniform'),
    influenceRadius: z.union([z.literal('auto'), positiveFiniteNumber]).optional(),
    influence: z.enum(['local', 'layer']).optional(),
  }),
});
```

- No `type`, `fallback`, or `inversionPolicy`.
- Add a short comment: documents written before this format change may contain
  `solver.type`, `solver.options.fallback`, and `solver.options.inversionPolicy`; the non-strict
  object strips them, which is the supported migration for those files.

### `packages/core/src/rig/serialize.ts`

`solver: { options: { maxIterations, tolerance, weights, influenceRadius, influence } }` — no
`type`, no policy fields.

### `packages/core/src/rig/load.ts`

`solver: { ...document.solver.options }` (drop the `type` key).

### `packages/core/src/session/immutable.ts`

`cloneSolverOptions` copies the five fields only.

### `docs/rig-format.md` is **not** edited here (task 10).

## Tests

### New `packages/core/test/rig/solver-options.test.ts`

- `resolveSolverOptions({})` deep-equals `DEFAULT_SOLVER_OPTIONS` and has no
  `type`/`fallback`/`inversionPolicy` keys.
- Partial overrides merge; `influenceRadius: 7.5` stays a number; `influence: 'local'` stays.
- Each invalid value throws `RangeError` with the field name in the message
  (`maxIterations: 0`, `tolerance: 0`, `weights: 'distance'`, `influenceRadius: 0`,
  `influence: 'global'`). This replaces the coverage lost with `registry.test.ts`.

### New `packages/core/test/rig/legacy-solver.test.ts`

Build a valid document (reuse the roundtrip helper style or serialize a small session), then inject
the legacy keys:

```ts
const legacy = {
  ...document,
  solver: {
    type: 'mls',
    options: {
      ...document.solver.options,
      fallback: 'mls',
      inversionPolicy: 'warn',
    },
  },
};
```

Assert: `loadRig` succeeds; `session.solver` deep-equals `DEFAULT_SOLVER_OPTIONS`; the re-serialized
document has no `type`/`fallback`/`inversionPolicy` at any level; loading emits no warning about
them; the loaded session's pose equals an ARAP solve of the same pins.

### Existing tests to update

| File | Change |
| --- | --- |
| `test/session/pins.test.ts:309-345` | Default option shape and `resolveSolverOptions` assertions drop `type`/`fallback`/`inversionPolicy`; `{ type: 'mls' }` cases become `{ influence: 'local' }` or are deleted |
| `test/session/pins.test.ts:466,491` | Snapshot solver block: remove `type`; keep a non-default option (for example `maxIterations: 4`) so the restore assertion still proves values round-trip |
| `test/session/rebuild.test.ts:154-174` | `setSolverOptions({ type: 'mls' })` becomes `setSolverOptions({ influence: 'local' })`; assert `session.solver.influence` and that the field changed |
| `test/rig/roundtrip.test.ts:23-31,71-72` | Helper drops `type`/`fallback`/`inversionPolicy`; assertions drop the `fallback`/`inversionPolicy` reads |
| `test/rig/validation.test.ts:120-141` | Delete the invalid-`fallback` case (the invalid-`influence`/`influenceRadius` coverage already exists at `:143-188`) |
| `test/rig/example-fixtures.test.ts:69-97` | `createSession` no longer passes `type: 'mls'`; use plain defaults so the file compiles. The byte comparison with the committed fixture is expected to fail until task 05 regenerates it |

## Validation

```bash
npx vitest run packages/core/test/rig packages/core/test/session/pins.test.ts packages/core/test/session/rebuild.test.ts
rg -n "fallback|inversionPolicy" packages/core/src/rig packages/core/src/session/immutable.ts
```

Expected: the new and updated tests pass; the example-fixture byte test is the only expected failure
(task 05); the grep matches nothing in the touched sources. Full
`npm run typecheck --workspace @big-rig/core` is not expected to pass until task 06 fixes the bench.

## Acceptance criteria

- `SolverOptions`/`ResolvedSolverOptions`/`DEFAULT_SOLVER_OPTIONS`/`resolveSolverOptions` contain the
  five fields only.
- Schema, serializer, loader, and snapshot clone agree on the reduced solver block.
- A legacy document with `type: "mls"`, `fallback`, and `inversionPolicy` loads, resolves defaults,
  and re-serializes without those keys.
- Invalid values still throw `RangeError` naming the field.

## Out of scope / do not change

- Do not change validation bounds, influence-radius resolution, or default values.
- Do not add a migration step, version bump, deprecation warning, or legacy-key warning.
- Do not edit `docs/`, fixtures, bench, apps, or the editor (later tasks).
- Do not delete the `weights` field even though only one value is legal.

## Stop conditions

- Zod does not strip the legacy keys (a strict object or `passthrough` is in effect) → stop and
  report; a migration decision is then needed.
- A consumer outside the listed tests needs `solver.type` to select behaviour → stop and report.
- Removing the fields changes a resolved value for an existing valid document → stop and report the
  document.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**, **Risks / uncertainties**.
Include the exact remaining failures after the change and the result of the legacy-document load.
