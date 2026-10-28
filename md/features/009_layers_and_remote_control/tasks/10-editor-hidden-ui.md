# 10 — Hidden-UI mode

Batch D · Depends on: 09 · Blocks: 11.

**Status:** Not started.

## Goal

Add a local “presentation” mode that hides every editor surface — header, inspector, status bar,
canvas toolbar, pins, and mesh — leaving only the artwork, with a small floating restore button and
the `H` shortcut to return. This is the view an external app drives through the bridge.

---

## Read first

- [../plan.md](../plan.md) §3.5, §4 (invariants 6).
- [../investigation.md](../investigation.md) §3.1.
- [entry.md](entry.md) decisions D13, D16.
- `apps/editor/src/App.tsx` (keyboard handler, layout JSX, inspector collapse).
- `apps/editor/src/components/ArtboardPane.tsx`, `Artboard.tsx`, `CanvasToolbar.tsx`,
  `PinLayer.tsx`.
- `apps/editor/src/styles/app.css` (`.app`, `.app-header`, `.workspace`, `.artboard-pane`,
  `.status-bar`, `.panel--inspector`, `.canvas-toolbar`, `.inspector-open`).

---

## Confirmed context

- The shell is `.app` → `.app-header`, `.workspace` (artboard pane + inspector), `.status-bar`.
- `ArtboardPane` renders the toolbar, artboard, and the floating `inspector-open` button when
  collapsed.
- `Artboard` owns pan/zoom, pin drag, marquee, and double-click add-pin; the mesh overlay and
  `PinLayer` are rendered from the active layer (task 08).
- Global shortcuts live in `App.tsx` after guards for typing fields and open dialogs; used keys
  include `?`, `l`, `m`, `0`, `+`, `-`, arrows, `Delete`, `Escape`, `Space`.
- `H` is unused.

---

## Contract

### 1. State

Add to `EditorState` (and `initialEditorState`):

```ts
readonly uiHidden: boolean;   // default false
```

Store actions:

```ts
setUiHidden(hidden: boolean): void;
toggleUiHidden(): void;
```

Rules: editor-only UI state; never serialized, never part of history, never sets `dirty`, does not
change the viewport, selection, or active layer. Toggling is allowed with an empty project.

### 2. `App`

- Add `.app--ui-hidden` and `data-ui-hidden="true"` to the `.app` element when `state.uiHidden`.
- When hidden, do not render `AppHeader`, `StatusBar`, the `Inspector`, the `CanvasToolbar`, or the
  floating `inspector-open` button. Keep the artboard pane (and its overlays/toasts only if they
  are already open; see “edge cases”).
- Keyboard: in the existing window `keydown` handler, after the typing/dialog/modifier guards,
  `h` (no modifier, not while a dialog/popover is open) toggles. `Escape` must not restore; `H`
  works both to hide and to restore.
- Focus: when hiding, move focus to the artboard surface if the previously focused element is
  removed; when restoring, focus the toolbar `hide-ui` button if it still exists, otherwise the
  artboard surface. Do not trap focus.

### 3. `ArtboardPane` / `Artboard`

- Add an `uiHidden` prop.
- When hidden: render no `CanvasToolbar`, no `PinLayer`, no mesh overlay/wireframe, and no
  `inspector-open` button.
- Disable pointer editing while hidden: double-click add-pin, pin drag, marquee selection, and pin
  keyboard handling are inert. Pan (Space/middle/right drag), wheel zoom, Fit via `0` (still
  active), and `Escape` cancel behave normally otherwise.
- Render the restore control inside the artboard pane:
  ```xml
  <button type="button" class="ui-button ui-button--small ui-restore"
          data-testid="ui-restore" title="Show editor UI (H)"
          aria-label="Show editor UI (H)">…</button>
  ```
  It is visible only when `uiHidden`, floats bottom-right, is reachable by Tab, and is not
  obscured by the canvas.
- Existing empty/loading/error states remain visible when there is no artwork (hidden mode is not a
  blank screen with no explanation).

### 4. `CanvasToolbar`

- Add a `hide-ui` button (`data-testid="hide-ui"`, icon + accessible name `Hide editor UI (H)`,
  title `Hide editor UI (H)`), disabled while `busy !== null` or a modal is open (`helpOpen`).
- Keep the current toolbar order; place it after the Help button with a separator.

### 5. CSS

- `.app--ui-hidden` collapses the workspace grid to one column, removes panel gaps/borders, and
  hides the header/status bar/panel/toolbar (belt and braces with the conditional rendering).
- `.ui-restore` is `position: fixed; right: 12px; bottom: 12px; z-index` above the artboard;
  it uses existing tokens and has a visible focus ring.
- The artboard surface keeps its existing background; no new theme.
- Reduced-motion and responsive rules must not reintroduce hidden chrome.

### 6. Edge cases

- If a dialog is open (dirty prompt, help, delete layer), `H` does nothing; the toolbar button is
  disabled while `helpOpen`.
- Toasts and the error banner: the error banner lives in the header; when hidden, errors still
  reach the status message store but are not visible. Acceptable for this feature; document it in
  task 15. Do not add a hidden-mode error overlay.
- Hidden mode is not restored on reload and is not written to the project.
- Remote control must not toggle it (out of scope).

---

## Acceptance criteria

- `H` toggles the mode; with the header, inspector, status bar, toolbar, pins, and mesh hidden,
  only the artwork (and, if applicable, the empty/loading/error state) is visible.
- The floating restore button restores the UI and is keyboard reachable.
- The `hide-ui` toolbar button does the same.
- While hidden, pan and zoom still work; double-click does not add pins; no pin/marquee events fire.
- `uiHidden` does not change `dirty`, history, selection, or the active layer; saving/loading a
  project never persists it.
- No console errors/warnings from missing handlers.

---

## Validation

```bash
npx tsc --project apps/editor/tsconfig.json --noEmit 2>&1 | grep -v -E '^apps/editor/(test|e2e)/'
rg -n "uiHidden|ui-restore|hide-ui|app--ui-hidden" apps/editor/src
```

Manual (record whether performed): with a two-layer project, press `H`; confirm only artwork is
visible, pan/zoom still work, and both the floating button and `H` restore the full UI with the
same inspector tab, selection, and viewport as before.

---

## Stop conditions

- Hiding the chrome cannot preserve artboard size/fit without recomputing the viewport in a way
  that changes the stored `viewport` state. Report the behaviour; do not silently refit.
- The `H` shortcut conflicts with an existing binding or an input/contenteditable guard. Report
  the collision.
- A test-id collision with task 09’s layer controls is discovered.

## Do not

- Add a remote UI-toggle command.
- Persist `uiHidden` or add a URL flag for it.
- Hide artwork, or hide the empty/loading/error state when there is nothing to show.
- Change canvas background, theme tokens, or toolbar ordering beyond adding the button.

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log), then continue with
[11](11-editor-test-migration.md).
