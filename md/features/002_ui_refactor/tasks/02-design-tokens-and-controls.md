# 02 — Design tokens and base control styles

Batch A (Foundations) · Depends on: 01 · Blocks: 03–16.

## Goal

Replace the classic-Mac token layer and bevel control styling with the approved contemporary
utility system. This is a visual foundation task: **no DOM structure, layout, or behaviour
changes**. The old shell must keep working until task 04 replaces it.

## Read first

- [entry.md](entry.md) — global contracts and decisions.
- [plan.md](../plan.md) §3.7 (visual system), §3.9 (accessibility contract), §3.2–3.6 for
  control names/states.
- `apps/editor/src/styles/tokens.css` and `apps/editor/src/styles/app.css` (all of it).
- `apps/editor/src/components/Toolbar.tsx`, `ToolPalette.tsx`, `StatusBar.tsx`, `Inspector.tsx`,
  `Dialog.tsx` — only to confirm which classes/controls consume the tokens.

## Confirmed context

- `tokens.css` defines Geneva-first typography, 10–12px sizes, a `--chrome-*` ramp, bevel
  light/dark/face tokens, and a 4/8/12/16 spacing scale.
- `app.css` uses the bevel tokens for `.ui-button`, has no hover state, 18–21px control heights,
  19px inputs, and a 2px accent focus outline with 1px offset.
- The title bar, toolbar, three-pane grid, status bar, inspector, pin rows, mesh controls, dialog,
  drop overlay, and reduced-motion rule are all in `app.css`.
- Existing tests do not assert CSS values, so this task should not change test results.

## Contract

1. **Replace `tokens.css`** with the approved tokens from plan §3.7:
   - `--font-ui`, `--font-size-body: 13px`, `--font-size-secondary: 12px`,
     `--font-size-meta: 11px`;
   - `--text-1/2/3`, `--surface-0/1/2/3`, `--border-1/2/strong`;
   - `--accent`, `--accent-soft`, `--warning-ink`, `--warning-bg`, `--danger-ink`,
     `--danger-bg`;
   - `--radius-sm: 3px`, `--radius-md: 4px`, spacing `--space-1: 4px`, `--space-2: 8px`,
     `--space-3: 12px`, `--space-4: 16px`, `--space-5: 24px`;
   - control heights `--control-h: 28px`, `--control-h-compact: 24px`,
     `--input-h: 26px` (names may differ, but expose these values).
   Do not keep unused `--chrome-*` or `--bevel-*` tokens in the final file. If a temporary alias
   is unavoidable while updating `app.css`, remove it before finishing.
2. **Update all `app.css` token references** so the app uses only the new tokens. Remove the
   bevel border-color technique; buttons use a 1px `--border-1` border, neutral face, 3px radius.
3. **Base controls:**
   - buttons: 28px standard, 24px compact, 1px border, 3px radius; hover darkens the neutral
     surface; pressed uses a darker neutral (`--surface-3`) with no border-colour inversion;
     disabled keeps its layout and uses muted text/background; primary is filled accent with
     white text and used sparingly; `cursor: pointer` for enabled buttons.
   - inputs/selects: 26px high, 1px border, white (`--surface-2`), 3px radius, clear focus.
   - range: accent track/thumb; `accent-color: var(--accent)` is acceptable.
   - focus: 2px accent outline with 2px offset via `:focus-visible`; never remove it.
   - links/buttons in dialogs use the same control classes.
4. **Surfaces and rules:** 1px rules, no gradients, no textures, no decorative shadows. Keep a
   single restrained shadow only for the modal (and later popover) separation. Artboard page
   stays white with a 1px border.
5. **Typography:** body 13px system font; secondary 12px; 11px only for non-essential meta labels.
   Do not leave 10px body text.
6. **Motion:** keep transitions to 120ms background/border/focus only, and keep the existing
   `prefers-reduced-motion: reduce` rule. No layout animation.
7. **Do not change layout dimensions or class names yet.** The 152px/232px three-pane grid,
   title bar, toolbar, and status bar stay in place until tasks 04–05. You may restyle them with
   the new tokens, but do not remove `.title-bar`, `.toolbar`, or `.panel--tools`.
8. Delete obsolete bevel-specific CSS rules rather than leaving dead selectors. Keep
   `.visually-hidden`.

## Validation

```bash
npm run typecheck
npm test
npm run test:e2e:editor
npm run build
```

Manual check (headless or dev server):

- Import the fixture, add a pin, open the dirty dialog, and confirm buttons/inputs show hover,
  pressed, focus, and disabled states.
- Confirm no `--chrome-` or `--bevel-` references remain: `grep -R "--chrome-\|--bevel-" apps/editor/src`.
- Confirm no gradients/textures were introduced: `grep -R "gradient\|texture" apps/editor/src/styles`.

## Acceptance criteria

- The approved token names/values are in `tokens.css`; no legacy chrome/bevel tokens remain.
- Base controls meet the size, hover, pressed, focus, and disabled requirements.
- The old shell still works and all 33 editor tests pass unchanged.
- No structural/layout changes and no test selector changes.

## Out of scope / do not change

- Do not build the new header/tool rail/status bar/tabs yet.
- Do not add iconography, popovers, toasts, or focus-trap code (task 03).
- Do not change `packages/core`, fixtures, docs, or the runtime example.
- Do not add fonts or dependencies.

## Stop conditions

- A token change requires a DOM/layout change to stay usable → stop and report; layout work
  belongs to tasks 04/05.
- A control cannot meet the 24px target without breaking the old layout → report the conflict;
  do not ship a smaller target silently.
- Existing tests fail for a reason other than CSS → stop and report.

## Handoff

Return only: **Summary**, **Relevant files**, **Changes**, **Validation**,
**Risks / uncertainties**. Include the final token names and any temporary aliases that remain
(there should be none).
