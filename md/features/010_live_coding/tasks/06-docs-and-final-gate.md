# 06 — Docs and final gate

Batch E · Depends on: 01–05 · Blocks: —.

**Status:** Not started.
**Files expected to change:** `apps/live-coding/README.md`, `README.md`.

## Goal

Document the live-coding app and run the final whole-repository gate, confirming the feature is
done per Plan §9. No source or test changes; if a defect surfaces, report it for a follow-up task
rather than fixing it here.

---

## Read first

- [../plan.md](../plan.md) §6–§9.
- [../investigation.md](../investigation.md) §5–§8.
- [entry.md](entry.md) decisions D1–D11; amendments A-1–A-4.
- The current `README.md` §Commands, §Remote control, §Repository layout; `apps/simple-animation/README.md`
  (style reference for an app README).

---

## Contract

### 1. `apps/live-coding/README.md`

Document, matching the actual implementation (not the plan's intent):

- How to run it (`npm run dev:live-coding`, `http://localhost:4784`) together with the bridge and
  the editor (`npm run dev:bridge`; open `http://localhost:24780/?bridge=http://127.0.0.1:4789`).
- The sketch API: `draw(t)` (must be a `function` declaration — A-2), the four builders
  (`move`/`nudge`/`reset`/`select`) with their emitted ops and coordinate semantics (`move` is
  rest-relative, `nudge` is current-relative), and the accessors (`layers`, `layer`, `pin`, `group`,
  `activeLayer`, `frameCount`, `millis()`, `time`, `delta`).
- Run/Stop/Reset controls, the auto-run toggle (debounced ~500 ms), and Cmd/Ctrl+Enter.
- The status pane behavior (bridge state, eval errors, batch errors, dropped/warned targets).
- Explicitly: the app is a pure HTTP client (no SSE), only the four ops are emitted, `draw` is
  optional, and a snippet runs unsandboxed (local, self-authored code).

### 2. Root `README.md`

- Add `npm run dev:live-coding` to the §Commands table and note port **4784** in the strict-ports
  note.
- Add `apps/live-coding/` to the §Repository layout tree and the package-boundaries list.
- Add a short sentence under §Remote control pointing at the live-coding app as the browser-based
  way to drive the editor (with `?bridge=`).

### 3. Final gate

Run exactly the plan §6 commands and record results:

```bash
npm run typecheck
npm test
npm run build
```

- All green; `npm test` includes the three new `apps/live-coding` test files (bridge, resolve,
  sketch).
- Optionally, `node scripts/remote-demo.mjs --frames 20` against a running bridge+editor to confirm
  the underlying path is unaffected (manual; record “not performed” if not run).
- Manual integration check from Plan §6: a sketch like
  `function draw(t) { move("Right Hand", Math.sin(t)*10, Math.cos(t)*10) }` animates the pin in the
  editor, re-running swaps the loop without snapping pose, and an unknown name warns without
  crashing. Record whether this was performed; do not add automated E2E (out of scope).

---

## Validation

```bash
rg -n "live-coding|dev:live-coding|4784" README.md apps/live-coding/README.md
```

- The README rows/notes match the shipped script name (`dev:live-coding`) and port (4784).
- `rg -n "@big-rig/(core|view)|from ['\"]../../(packages|apps/editor)" apps/live-coding/src` finds
  no matches (boundary check D1).

---

## Stop conditions

- A root gate is red and cannot be attributed to a task already logged (report the failing
  file/test; do not fix it here).
- The manual integration check fails in a way that contradicts the contract (report; this is a
  defect, not a doc fix).

## Do not

- Change source, tests, `vite.config.ts`, `tsconfig.json`, or `package.json` files.
- Add a Playwright spec or claim E2E coverage that does not exist.
- Rewrite historical feature docs (`md/features/001`–`009`).

---

## Handoff

Append one progress line to [entry.md](entry.md#progress-log). This is the final task; report the
feature as complete for independent review.
