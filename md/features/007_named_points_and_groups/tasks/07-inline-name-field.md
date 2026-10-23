# 07 — Reusable inline name field and pin collision feedback

Batch C · Depends on: 06 · Blocks: 08, 09.

## Goal

Extract the pin inline rename field into a reusable controlled component that accepts
a `NameMutationResult`, renders inline errors, and stays open on conflict/invalid
input. Wire it into `PinEditor` for pins. Group UI is added in task 08.

After this task a duplicate pin name or blank name shows an inline error, keeps the
draft, and adds no history entry; Escape cancels and exits.

---

## Read first

- [../plan.md](../plan.md) §3.5 (pin rename), §3.6 (pin name collision feedback),
  §3.8, §5.5.
- [entry.md](entry.md) decisions D3, D4, assumptions A2.
- `apps/editor/src/components/PinEditor.tsx` (`PinNameInput`, `PinEditorProps`,
  single-pin name/rename markup).
- `apps/editor/src/components/PinsPanel.tsx` (prop pass-through).
- `apps/editor/src/components/Inspector.tsx` (prop pass-through).
- `apps/editor/src/App.tsx` (`beginPinRename`, `commitActiveRename`,
  `editingPinId`, `renameRequest`, Inspector props).
- `apps/editor/src/state/editorState.ts` (`NameMutationResult`, `renamePin` from
  task 06).
- `apps/editor/test/inspector-tabs.spec.ts` (old blank/duplicate assertions; do not
  edit the spec in this task).

---

## Confirmed context

- `PinNameInput` is a private component inside `PinEditor.tsx`; it commits on Enter or
  blur, reverts on Escape, rejects blank by simply not calling `onCommit`, and always
  exits. It has test id `pin-name-input-${pinId}` and label `Pin name`.
- `PinEditor` shows the input when `editingPinId === pin.id`; the display name is
  `selected-pin-name`; double-click and the `pin-rename` button call
  `onBeginPinRename`.
- `App.beginPinRename` selects the pin, activates the Pins tab, expands the inspector,
  sets `editingPinId`, and bumps `renameRequest`.
- `commitActiveRename` blurs an active `[data-testid^="pin-name-input-"]` before any
  selection change.
- `store.renamePin` returns `NameMutationResult` after task 06.
- Existing Playwright tests expect blank Enter to close the field. That assertion is
  intentionally updated in task 09 because the new contract keeps the field open with
  an inline error (plan §3.6: exit only on success/cancel).

---

## Contract

### 1. New `InlineNameInput` component

Create `apps/editor/src/components/InlineNameInput.tsx` (name it consistently; import
it from `PinEditor`):

```ts
interface InlineNameInputProps {
  /** Stable input test id, e.g. `pin-name-input-pin-1`. */
  testId: string;
  /** Accessible label, e.g. `Pin name`. */
  label: string;
  /** Initial draft; the component mounts per edit session. */
  initialValue: string;
  /** Monotonic token: bumping it re-focuses/selects the draft. */
  request: number;
  /** Store command; returns ok/conflict/invalid. */
  onCommit: (value: string) => NameMutationResult;
  /** Exit the edit session without committing (Escape or success). */
  onExit: () => void;
  /** Stable test id for the inline error, e.g. `pin-name-error-pin-1`. */
  errorTestId: string;
  /** Optional input class name; defaults to `text-input pin-editor__input`. */
  className?: string;
}
```

Behavior:

- Focus and select the draft on mount and whenever `request` changes.
- Maintain `draft` and `error: string | null`.
- **Enter**: commit. If the result is `ok`, call `onExit`; otherwise set `error` from
  the result message and keep the field mounted/focused with the draft intact.
- **Blur**: commit once. On `ok`, `onExit`. On failure, keep the field mounted with
  the error. Do not forcibly steal focus back on blur (the user may be moving to
  another control); on Enter, failure keeps focus in the field.
- **Escape**: clear the error, call `onExit`, and never call `onCommit`.
- On a failed commit, do not mark the session finished; a later Enter/blur may retry
  with edited text. On success/Escape, prevent a follow-up blur from committing again.
- Render the input with `aria-invalid={error !== null}` and
  `aria-describedby={error !== null ? errorTestId : undefined}`.
- Render the error as a sibling with `role="alert"`, `data-testid={errorTestId}`,
  and the existing inline-error class (see §4).
- Keep `autoComplete="off"` and `spellCheck={false}`.
- The component must not know whether it is renaming a pin or a group; wording comes
  from the store/error message.

### 2. PinEditor integration

- Delete the private `PinNameInput` from `PinEditor.tsx`; use `InlineNameInput`.
- Pass:
  - `testId={\`pin-name-input-${pin.id}\`}`
  - `label="Pin name"`
  - `initialValue={pin.name}`
  - `request={renameRequest}`
  - `onCommit={(name) => onRenamePin(pin.id, name)}`
  - `onExit={onEndPinRename}`
  - `errorTestId={\`pin-name-error-${pin.id}\`}`
- Change `PinEditorProps.onRenamePin` and `PinsPanelProps.onRenamePin` to return
  `NameMutationResult`.
- Render the inline error directly below the name input using the shared class.
- Preserve all existing pin editor test ids and labels: `selected-pin-name`,
  `pin-rename`, `pin-name-input-${id}`, `aria-label="Pin name"`.
- Valid rename behavior stays: Enter/blur commits, Escape reverts, one history entry.
- Blank/conflict behavior changes deliberately: field stays open with an error and the
  stored name is untouched.

### 3. App wiring

- Keep `App`'s `onRenamePin` callback returning `store.renamePin(id, name)`; update
  the type through `Inspector`/`PinsPanel`.
- Keep `commitActiveRename` prefix `[data-testid^="pin-name-input-"]` for this task.
  Task 08 extends it for groups.
- Do not add a group field or group prefix yet.

### 4. Styles (`apps/editor/src/styles/app.css`)

Add one reusable class near the pin editor styles, for example:

```css
.inline-name-error {
  color: var(--danger-text, var(--danger-600));
  font-size: 0.75rem;
  line-height: 1.3;
  margin-top: var(--space-1);
}
```

Use existing tokens; do not introduce new color values if an existing danger text
token exists. Keep the input layout unchanged.

---

## Tests

This task does not add a React component test harness. Validate through typecheck and
the existing store tests; the browser assertions are updated in task 09.

Add or extend store test coverage only if it is missing after task 06:

- `renamePin` returns `{ status: 'ok' }` for a valid/unchanged name.
- Returns `{ status: 'conflict' }` for another pin's name and `{ status: 'invalid' }`
  for blank.
- Failed renames do not add history or change dirty state.

Do not edit `apps/editor/test/inspector-tabs.spec.ts` in this task.

---

## Validation

```bash
npm run typecheck
npx vitest run apps/editor/test/editorState.test.ts
npm test
npm run build
```

Checks:

- Root typecheck passes, including the new component props and return types.
- Store tests pass.
- `npm test` has no new failures.
- Editor build passes.
- Do **not** run e2e; the old duplicate/blank assertions are expected to fail until
  task 09 updates them.

---

## Acceptance criteria

- A reusable `InlineNameInput` exists and is used by `PinEditor`.
- Duplicate/blank pin names render inline errors, keep the draft, and add no history.
- Escape cancels without committing; valid Enter/blur still commits exactly once.
- Existing pin editor test ids and display behavior are preserved.
- No group UI, group rename wiring, or spec edits yet.

---

## Out of scope / do not change

- Do not add the Groups section, group rows, create/delete dialogs, or group rename.
- Do not extend `commitActiveRename` to group fields; task 08.
- Do not change store group commands or session semantics.
- Do not update Playwright specs; task 09.
- Do not change the pin display heading, F2 behavior, or selection logic.
- Do not introduce a form library or new dependency.

---

## Stop conditions

- The shared component cannot preserve the existing focus/select-on-mount behavior →
  stop and report the failing interaction.
- Blur handling causes a double history entry on valid rename → stop and report.
- Type changes ripple into unrelated components beyond `PinsPanel`/`Inspector`/`App`
  → report the list before widening.
- The old spec fails for a reason beyond the intentional blank/duplicate behavior →
  stop and report.

---

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. State the intentional Playwright behavioral change and the
component's Enter/blur/Escape semantics.
