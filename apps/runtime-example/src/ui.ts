/**
 * Vanilla-DOM UI for the runtime example.
 *
 * The UI is only a transport for the public `window.bigRig` API: buttons,
 * sliders, and numeric inputs all call the same `RuntimeRig` methods a page
 * script would call. No deformation logic lives here. The artwork is mounted
 * once through `@big-rig/view` and patched in place on pose changes, while the
 * download still comes from the core exporter.
 */

import { mountRig, type RigView } from '@big-rig/view';

import { deformedSvgFileName, downloadSvgText, formatBytes } from './dom';
import {
  describeRuntimeFailure,
  type RuntimeFailure,
  type RuntimePinMetadata,
  type RuntimeRig,
  type RuntimeSnapshot,
} from './runtimeApi';

const SHELL = `
  <header class="runtime__header">
    <h1 class="runtime__title" data-testid="runtime-title">big_rig runtime example</h1>
    <p class="runtime__subtitle" data-testid="runtime-subtitle">Portable fixture rig · vanilla TypeScript + Vite</p>
  </header>
  <section class="runtime__banner runtime__banner--error" data-testid="runtime-error" role="alert" hidden>
    <h2 class="runtime__banner-title">Runtime example unavailable</h2>
    <p data-testid="runtime-error-message"></p>
    <p class="runtime__hint">Failure code: <code data-testid="runtime-error-code"></code></p>
    <p class="runtime__hint">
      Test-only failure injection: <code>?rig=missing</code> or <code>?rig=mismatch</code>.
      Production URLs always load the repository fixtures.
    </p>
  </section>
  <p class="runtime__banner" data-testid="runtime-loading">Loading repository fixtures…</p>
  <div class="runtime__layout" data-testid="runtime-layout" hidden>
    <section class="runtime__stage-panel">
      <div class="runtime__stage" data-testid="runtime-stage"></div>
      <div class="runtime__actions">
        <button type="button" class="runtime__button" data-testid="runtime-reset">Reset pose</button>
        <button type="button" class="runtime__button" data-testid="runtime-export">Export SVG</button>
        <span class="runtime__status" data-testid="runtime-status" role="status"></span>
      </div>
    </section>
    <aside class="runtime__sidebar">
      <section class="runtime__panel">
        <h2 class="runtime__panel-title">Source &amp; rig identity</h2>
        <dl class="runtime__facts">
          <dt>Source</dt><dd data-testid="runtime-source-name"></dd>
          <dt>SHA-256</dt><dd data-testid="runtime-source-hash"></dd>
          <dt>ViewBox</dt><dd data-testid="runtime-viewbox"></dd>
          <dt>Rig</dt><dd data-testid="runtime-rig-name"></dd>
          <dt>Rig identity</dt><dd data-testid="runtime-rig-identity"></dd>
          <dt>Solver</dt><dd data-testid="runtime-solver"></dd>
          <dt>Mesh</dt><dd data-testid="runtime-mesh"></dd>
          <dt>Pins</dt><dd data-testid="runtime-pin-count"></dd>
          <dt>Pose</dt><dd data-testid="runtime-posed"></dd>
        </dl>
      </section>
      <section class="runtime__panel">
        <h2 class="runtime__panel-title">Warnings</h2>
        <p class="runtime__warning-count" data-testid="runtime-warning-count"></p>
        <ul class="runtime__warnings" data-testid="runtime-warning-list"></ul>
      </section>
      <section class="runtime__panel">
        <h2 class="runtime__panel-title">Movable pins</h2>
        <div class="runtime__controls" data-testid="runtime-controls"></div>
      </section>
      <p class="runtime__note">
        Programmatic API: <code>window.bigRig.setPin(id, x, y)</code>,
        <code>setPins(record)</code>, <code>reset()</code>, <code>exportSVG()</code>.
        Coordinates are source viewBox user units. See
        <code>apps/runtime-example/README.md</code>.
      </p>
    </aside>
  </div>
`;

function requireElement<T extends Element>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (element === null) throw new Error(`Runtime shell is missing "${selector}".`);
  return element;
}

/** Cached DOM nodes for the static shell. */
export interface RuntimeShell {
  readonly error: HTMLElement;
  readonly errorMessage: HTMLElement;
  readonly errorCode: HTMLElement;
  readonly loading: HTMLElement;
  readonly layout: HTMLElement;
  readonly stage: HTMLElement;
  readonly controls: HTMLElement;
  readonly status: HTMLElement;
  readonly resetButton: HTMLButtonElement;
  readonly exportButton: HTMLButtonElement;
  readonly subtitle: HTMLElement;
  readonly sourceName: HTMLElement;
  readonly sourceHash: HTMLElement;
  readonly viewBox: HTMLElement;
  readonly rigName: HTMLElement;
  readonly rigIdentity: HTMLElement;
  readonly solver: HTMLElement;
  readonly mesh: HTMLElement;
  readonly pinCount: HTMLElement;
  readonly posed: HTMLElement;
  readonly warningCount: HTMLElement;
  readonly warningList: HTMLElement;
  showError(failure: RuntimeFailure): void;
  showReady(): void;
}

/** Build the static page shell before (or instead of) loading the rig. */
export function createShell(root: HTMLElement): RuntimeShell {
  root.innerHTML = SHELL;

  const shell: RuntimeShell = {
    error: requireElement(root, '[data-testid="runtime-error"]'),
    errorMessage: requireElement(root, '[data-testid="runtime-error-message"]'),
    errorCode: requireElement(root, '[data-testid="runtime-error-code"]'),
    loading: requireElement(root, '[data-testid="runtime-loading"]'),
    layout: requireElement(root, '[data-testid="runtime-layout"]'),
    stage: requireElement(root, '[data-testid="runtime-stage"]'),
    controls: requireElement(root, '[data-testid="runtime-controls"]'),
    status: requireElement(root, '[data-testid="runtime-status"]'),
    resetButton: requireElement(root, '[data-testid="runtime-reset"]'),
    exportButton: requireElement(root, '[data-testid="runtime-export"]'),
    subtitle: requireElement(root, '[data-testid="runtime-subtitle"]'),
    sourceName: requireElement(root, '[data-testid="runtime-source-name"]'),
    sourceHash: requireElement(root, '[data-testid="runtime-source-hash"]'),
    viewBox: requireElement(root, '[data-testid="runtime-viewbox"]'),
    rigName: requireElement(root, '[data-testid="runtime-rig-name"]'),
    rigIdentity: requireElement(root, '[data-testid="runtime-rig-identity"]'),
    solver: requireElement(root, '[data-testid="runtime-solver"]'),
    mesh: requireElement(root, '[data-testid="runtime-mesh"]'),
    pinCount: requireElement(root, '[data-testid="runtime-pin-count"]'),
    posed: requireElement(root, '[data-testid="runtime-posed"]'),
    warningCount: requireElement(root, '[data-testid="runtime-warning-count"]'),
    warningList: requireElement(root, '[data-testid="runtime-warning-list"]'),

    showError(failure: RuntimeFailure): void {
      shell.loading.hidden = true;
      shell.layout.hidden = true;
      shell.error.hidden = false;
      shell.error.dataset['errorCode'] = failure.code ?? 'unknown';
      shell.errorMessage.textContent = failure.message;
      shell.errorCode.textContent = failure.code ?? 'unknown';
    },

    showReady(): void {
      shell.loading.hidden = true;
      shell.error.hidden = true;
      shell.layout.hidden = false;
    },
  };

  return shell;
}

interface AxisControl {
  readonly row: HTMLElement;
  readonly range: HTMLInputElement;
  readonly number: HTMLInputElement;
}

interface PinControl {
  readonly id: string;
  readonly x: AxisControl;
  readonly y: AxisControl;
  readonly readout: HTMLOutputElement;
}

type PinControls = Map<string, PinControl>;

function formatNumber(value: number): string {
  return Number(value.toFixed(3)).toString();
}

function formatCount(value: number): string {
  return value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function formatViewBox(
  viewBox: readonly [number, number, number, number] | null,
): string {
  if (viewBox === null) return 'none';
  return viewBox.map((value) => formatNumber(value)).join(' ');
}

function shortHash(hash: string): string {
  return hash.length > 16 ? `${hash.slice(0, 8)}…${hash.slice(-6)}` : hash;
}

function readNumber(input: HTMLInputElement): number | null {
  if (input.value.trim() === '') return null;
  const value = Number(input.value);
  return Number.isFinite(value) ? value : null;
}

function axisRange(
  viewBox: readonly [number, number, number, number] | null,
  axis: 'x' | 'y',
): { min: number; max: number } {
  if (viewBox === null) return { min: -1000, max: 1000 };
  const origin = axis === 'x' ? viewBox[0] : viewBox[1];
  const size = axis === 'x' ? viewBox[2] : viewBox[3];
  return {
    min: Number((origin - size * 0.25).toFixed(3)),
    max: Number((origin + size * 1.25).toFixed(3)),
  };
}

function createAxisControl(
  pin: RuntimePinMetadata,
  axis: 'x' | 'y',
  viewBox: readonly [number, number, number, number] | null,
  onInput: (axis: 'x' | 'y', value: number) => void,
): AxisControl {
  const bounds = axisRange(viewBox, axis);
  const row = document.createElement('div');
  row.className = 'runtime__axis';

  const label = document.createElement('span');
  label.className = 'runtime__axis-label';
  label.textContent = axis.toUpperCase();

  const range = document.createElement('input');
  range.type = 'range';
  range.dataset['testid'] = `control-${pin.id}-${axis}-range`;
  range.min = String(bounds.min);
  range.max = String(bounds.max);
  range.step = 'any';
  range.value = formatNumber(axis === 'x' ? pin.position.x : pin.position.y);
  range.setAttribute('aria-label', `${pin.name} ${axis.toUpperCase()} slider`);

  const number = document.createElement('input');
  number.type = 'number';
  number.inputMode = 'decimal';
  number.dataset['testid'] = `control-${pin.id}-${axis}-number`;
  number.min = String(bounds.min);
  number.max = String(bounds.max);
  number.step = '0.001';
  number.value = formatNumber(axis === 'x' ? pin.position.x : pin.position.y);
  number.setAttribute('aria-label', `${pin.name} ${axis.toUpperCase()} value`);

  range.addEventListener('input', () => {
    const value = readNumber(range);
    if (value !== null) onInput(axis, value);
  });
  number.addEventListener('input', () => {
    const value = readNumber(number);
    if (value !== null) onInput(axis, value);
  });

  row.append(label, range, number);
  return { row, range, number };
}

function buildControls(
  container: HTMLElement,
  runtime: RuntimeRig,
  snapshot: RuntimeSnapshot,
): PinControls {
  container.replaceChildren();
  const controls: PinControls = new Map();

  for (const pin of snapshot.pins) {
    if (pin.fixed) continue;

    const fieldset = document.createElement('fieldset');
    fieldset.className = 'runtime__control';
    fieldset.dataset['testid'] = `control-${pin.id}`;
    fieldset.dataset['pinId'] = pin.id;

    const legend = document.createElement('legend');
    legend.className = 'runtime__control-title';
    legend.textContent = `${pin.name} · ${pin.id}`;

    const applyAxis = (axis: 'x' | 'y', value: number): void => {
      const current = runtime.pins.find((item) => item.id === pin.id);
      if (current === undefined) return;
      const x = axis === 'x' ? value : current.position.x;
      const y = axis === 'y' ? value : current.position.y;
      runtime.setPin(pin.id, x, y);
    };

    const xControl = createAxisControl(pin, 'x', snapshot.source.viewBox, applyAxis);
    const yControl = createAxisControl(pin, 'y', snapshot.source.viewBox, applyAxis);

    const readout = document.createElement('output');
    readout.className = 'runtime__readout';
    readout.dataset['testid'] = `control-${pin.id}-position`;
    readout.value = `(${formatNumber(pin.position.x)}, ${formatNumber(pin.position.y)})`;

    const rows = document.createElement('div');
    rows.className = 'runtime__axis-rows';
    rows.append(xControl.row, yControl.row, readout);

    fieldset.append(legend, rows);
    container.append(fieldset);
    controls.set(pin.id, { id: pin.id, x: xControl, y: yControl, readout });
  }

  return controls;
}

function setInputValue(input: HTMLInputElement, value: number): void {
  const next = formatNumber(value);
  if (input.value !== next) input.value = next;
}

function syncControls(controls: PinControls, pins: readonly RuntimePinMetadata[]): void {
  for (const [id, control] of controls) {
    const pin = pins.find((item) => item.id === id);
    if (pin === undefined) continue;
    setInputValue(control.x.range, pin.position.x);
    setInputValue(control.x.number, pin.position.x);
    setInputValue(control.y.range, pin.position.y);
    setInputValue(control.y.number, pin.position.y);
    control.readout.value = `(${formatNumber(pin.position.x)}, ${formatNumber(pin.position.y)})`;
  }
}

function updateIdentity(shell: RuntimeShell, snapshot: RuntimeSnapshot): void {
  shell.sourceName.textContent = snapshot.source.fileName ?? 'unknown';
  shell.sourceHash.textContent = shortHash(snapshot.source.sha256);
  shell.sourceHash.dataset['fullHash'] = snapshot.source.sha256;
  shell.sourceHash.setAttribute('title', snapshot.source.sha256);
  shell.viewBox.textContent = formatViewBox(snapshot.source.viewBox);

  shell.rigName.textContent = snapshot.rig.fileName;
  shell.rigIdentity.textContent =
    `${snapshot.rig.format} v${snapshot.rig.version} · ${snapshot.rig.mode} · ` +
    `SHA-256 ${snapshot.rig.sourceHashStatus}`;
  shell.solver.textContent = `${snapshot.solver.type.toUpperCase()} · max ${snapshot.solver.maxIterations} iterations`;
  shell.mesh.textContent =
    `${formatCount(snapshot.mesh.vertexCount)} vertices · ` +
    `${formatCount(snapshot.mesh.triangleCount)} triangles · ` +
    `${snapshot.mesh.componentCount} component${snapshot.mesh.componentCount === 1 ? '' : 's'}`;

  const movable = snapshot.pins.filter((pin) => !pin.fixed).length;
  shell.pinCount.textContent = `${snapshot.pins.length} pins · ${movable} movable`;
  shell.posed.textContent = snapshot.posed ? 'posed' : 'rest';
  shell.posed.dataset['posed'] = String(snapshot.posed);

  const warnings = snapshot.warnings;
  shell.warningCount.textContent = `${warnings.length} warning${warnings.length === 1 ? '' : 's'}`;
  shell.warningList.replaceChildren(
    ...warnings.map((warning) => {
      const item = document.createElement('li');
      item.dataset['code'] = warning.code;
      item.textContent = `[${warning.code}] ${warning.message}`;
      return item;
    }),
  );
}

function renderArtwork(shell: RuntimeShell, view: RigView): void {
  try {
    view.render({ mode: 'full' });
    shell.stage.dataset['pathCount'] = String(view.pathCount);
  } catch (error) {
    shell.status.textContent = `Render failed: ${describeRuntimeFailure(error).message}`;
  }
}

/** Attach UI behavior for a successfully loaded runtime and render it once. */
export function createRuntimeUi(
  shell: RuntimeShell,
  runtime: RuntimeRig,
): { render(): void } {
  const initial = runtime.snapshot;

  shell.subtitle.textContent =
    `Portable fixture rig · vanilla TypeScript + Vite · core ${initial.version}`;

  const controls = buildControls(shell.controls, runtime, initial);

  const view = mountRig({ session: runtime.session, container: shell.stage });
  view.root.setAttribute('data-testid', 'runtime-artwork');
  view.root.setAttribute('role', 'img');
  view.root.setAttribute('aria-label', 'Ink gesture artwork');

  const render = (): void => {
    const snapshot = runtime.snapshot;
    updateIdentity(shell, snapshot);
    syncControls(controls, snapshot.pins);
    renderArtwork(shell, view);
  };

  runtime.subscribe(render);

  shell.resetButton.addEventListener('click', () => {
    runtime.reset();
    shell.status.textContent = 'Reset: every pin restored to its immutable rest position.';
  });

  shell.exportButton.addEventListener('click', () => {
    const fileName = deformedSvgFileName(runtime.source.fileName);
    try {
      const bytes = downloadSvgText(fileName, runtime.exportSVG());
      shell.status.textContent = `Exported ${fileName} (${formatBytes(bytes)}).`;
    } catch (error) {
      shell.status.textContent = `Export failed: ${describeRuntimeFailure(error).message}`;
    }
  });

  shell.showReady();
  shell.status.textContent = 'Ready — saved rig pose loaded.';
  render();

  return { render };
}
