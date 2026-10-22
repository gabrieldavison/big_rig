/**
 * Static DOM shell for the animation demo.
 *
 * The shell only renders controls and readouts. Animation, solving, and path
 * patching live in `demo.ts`.
 */

import type { Clip } from './animation';

export interface DemoStats {
  readonly fps: number;
  readonly solveMs: number;
  readonly patchMs: number;
  readonly totalMs: number;
}

export interface DemoBadges {
  readonly solver: string;
  readonly mesh: string;
  readonly paths: string;
}

export interface DemoShell {
  readonly stage: HTMLElement;
  readonly timeline: HTMLInputElement;
  readonly playButton: HTMLButtonElement;
  readonly restartButton: HTMLButtonElement;
  readonly speed: HTMLSelectElement;
  readonly loop: HTMLInputElement;
  readonly pinToggle: HTMLInputElement;
  readonly exportButton: HTMLButtonElement;
  readonly clipDescription: HTMLElement;
  readonly error: HTMLElement;
  readonly errorMessage: HTMLElement;
  readonly loading: HTMLElement;
  readonly workspace: HTMLElement;

  renderClips(clips: readonly Clip[], onSelect: (clipId: string) => void): void;
  setActiveClip(clip: Clip): void;
  setPlaying(playing: boolean): void;
  setTime(timeMs: number, duration: number): void;
  setStats(stats: DemoStats): void;
  setBadges(badges: DemoBadges): void;
  setIdentity(identity: boolean): void;
  showReady(): void;
  showError(message: string): void;
}

function formatSeconds(milliseconds: number): string {
  return `${(milliseconds / 1000).toFixed(2)}s`;
}

const SHELL = `
  <div class="demo">
    <header class="hero">
      <div class="hero__copy">
        <p class="eyebrow">big_rig · animation demo</p>
        <h1>Pose the rig.<br /><em>Then move the pins.</em></h1>
        <p class="lede">
          The core engine has no timeline. This page supplies one: keyframes move
          the rig's pins, <code>RigSession</code> solves the deformation, and only
          path <code>d</code> data is patched each frame.
        </p>
      </div>
      <div class="hero__meta">
        <span class="badge" data-testid="animation-identity">Rest pose</span>
        <span class="badge" data-testid="animation-solver"></span>
        <span class="badge" data-testid="animation-mesh"></span>
        <span class="badge" data-testid="animation-paths"></span>
      </div>
    </header>

    <p class="loading" data-testid="animation-loading">Loading the saved rig…</p>

    <section class="error" data-testid="animation-error" role="alert" hidden>
      <strong>Could not start the demo.</strong>
      <span data-testid="animation-error-message"></span>
    </section>

    <main class="workspace" data-testid="animation-workspace" hidden>
      <section class="stage-column">
        <div class="stage" data-testid="animation-stage"></div>

        <div class="timeline">
          <input
            class="timeline__range"
            type="range"
            min="0"
            max="1000"
            step="1"
            value="0"
            aria-label="Animation timeline"
            data-testid="animation-timeline"
          />
          <output class="timeline__time" data-testid="animation-time">0.00s / 0.00s</output>
        </div>

        <div class="transport">
          <button class="button button--primary" type="button" data-testid="animation-play">
            Pause
          </button>
          <button class="button" type="button" data-testid="animation-restart">Restart</button>

          <label class="field">
            Speed
            <select data-testid="animation-speed">
              <option value="0.5">0.5×</option>
              <option value="1" selected>1×</option>
              <option value="1.5">1.5×</option>
              <option value="2">2×</option>
            </select>
          </label>

          <label class="check">
            <input type="checkbox" data-testid="animation-loop" checked />
            Loop
          </label>
          <label class="check">
            <input type="checkbox" data-testid="animation-pins" checked />
            Show pins
          </label>

          <button class="button button--ghost" type="button" data-testid="animation-export">
            Export frame
          </button>
        </div>
      </section>

      <aside class="sidebar">
        <section class="panel">
          <h2>Clips</h2>
          <div class="clips" data-testid="animation-clips"></div>
          <p class="clip-description" data-testid="animation-clip-description"></p>
        </section>

        <section class="panel">
          <h2>What is happening</h2>
          <ol class="steps">
            <li>The demo clock interpolates pin offsets from the active clip.</li>
            <li><code>session.setPins()</code> moves the movable pins.</li>
            <li><code>session.solve()</code> returns a deformation field.</li>
            <li><code>view.paint(field)</code> rewrites only changed path <code>d</code> values.</li>
            <li><code>requestAnimationFrame</code> repeats with the next time.</li>
          </ol>
          <p class="note">
            The export button calls <code>session.exportSVG()</code>, the same
            full-document exporter the editor uses. The engine itself is unchanged.
          </p>
        </section>

        <section class="panel">
          <h2>Frame budget</h2>
          <dl class="stats">
            <div><dt>FPS</dt><dd data-testid="animation-fps">—</dd></div>
            <div><dt>Solve</dt><dd><span data-testid="animation-solve">—</span> ms</dd></div>
            <div><dt>Path patch</dt><dd><span data-testid="animation-patch">—</span> ms</dd></div>
            <div><dt>Frame</dt><dd><span data-testid="animation-total">—</span> ms</dd></div>
          </dl>
          <p class="note">
            Timings are measured in this browser. A full solve runs each frame;
            production playback could precompute frames or cache more aggressively.
          </p>
        </section>

        <p class="footnote">
          Built on <code>@big-rig/core</code> · no React · no editor state
        </p>
      </aside>
    </main>
  </div>
`;

function requireElement<T extends Element>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (element === null) throw new Error(`Animation demo shell is missing "${selector}".`);
  return element;
}

function setText(element: Element, value: string): void {
  element.textContent = value;
}

/** Create the demo shell and return typed handles plus UI update helpers. */
export function createShell(root: HTMLElement): DemoShell {
  root.innerHTML = SHELL;

  const clipButtons = new Map<string, HTMLButtonElement>();
  const identityBadge = requireElement<HTMLElement>(root, '[data-testid="animation-identity"]');
  const solverBadge = requireElement<HTMLElement>(root, '[data-testid="animation-solver"]');
  const meshBadge = requireElement<HTMLElement>(root, '[data-testid="animation-mesh"]');
  const pathsBadge = requireElement<HTMLElement>(root, '[data-testid="animation-paths"]');
  const fps = requireElement<HTMLElement>(root, '[data-testid="animation-fps"]');
  const solve = requireElement<HTMLElement>(root, '[data-testid="animation-solve"]');
  const patch = requireElement<HTMLElement>(root, '[data-testid="animation-patch"]');
  const total = requireElement<HTMLElement>(root, '[data-testid="animation-total"]');
  const timeline = requireElement<HTMLInputElement>(root, '[data-testid="animation-timeline"]');
  const timeOutput = requireElement<HTMLOutputElement>(root, '[data-testid="animation-time"]');
  const playButton = requireElement<HTMLButtonElement>(root, '[data-testid="animation-play"]');
  const restartButton = requireElement<HTMLButtonElement>(
    root,
    '[data-testid="animation-restart"]',
  );
  const speed = requireElement<HTMLSelectElement>(root, '[data-testid="animation-speed"]');
  const loop = requireElement<HTMLInputElement>(root, '[data-testid="animation-loop"]');
  const pinToggle = requireElement<HTMLInputElement>(root, '[data-testid="animation-pins"]');
  const exportButton = requireElement<HTMLButtonElement>(
    root,
    '[data-testid="animation-export"]',
  );
  const clipsElement = requireElement<HTMLElement>(root, '[data-testid="animation-clips"]');
  const clipDescription = requireElement<HTMLElement>(
    root,
    '[data-testid="animation-clip-description"]',
  );
  const error = requireElement<HTMLElement>(root, '[data-testid="animation-error"]');
  const errorMessage = requireElement<HTMLElement>(
    root,
    '[data-testid="animation-error-message"]',
  );
  const loading = requireElement<HTMLElement>(root, '[data-testid="animation-loading"]');
  const workspace = requireElement<HTMLElement>(root, '[data-testid="animation-workspace"]');

  const shell: DemoShell = {
    stage: requireElement<HTMLElement>(root, '[data-testid="animation-stage"]'),
    timeline,
    playButton,
    restartButton,
    speed,
    loop,
    pinToggle,
    exportButton,
    clipDescription,
    error,
    errorMessage,
    loading,
    workspace,

    renderClips(clips: readonly Clip[], onSelect: (clipId: string) => void): void {
      clipsElement.replaceChildren();
      clipButtons.clear();

      for (const clip of clips) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'clip';
        button.setAttribute('aria-pressed', 'false');

        const name = document.createElement('span');
        name.className = 'clip__name';
        name.textContent = clip.name;

        const duration = document.createElement('span');
        duration.className = 'clip__duration';
        duration.textContent = formatSeconds(clip.duration);

        button.append(name, duration);
        button.title = clip.description;
        button.addEventListener('click', () => onSelect(clip.id));

        clipsElement.append(button);
        clipButtons.set(clip.id, button);
      }
    },

    setActiveClip(clip: Clip): void {
      for (const [id, button] of clipButtons) {
        button.setAttribute('aria-pressed', id === clip.id ? 'true' : 'false');
      }
      clipDescription.textContent = clip.description;
    },

    setPlaying(playing: boolean): void {
      playButton.textContent = playing ? 'Pause' : 'Play';
      playButton.setAttribute('aria-pressed', playing ? 'true' : 'false');
    },

    setTime(timeMs: number, duration: number): void {
      const clamped = Math.max(0, Math.min(timeMs, duration));
      timeline.value = String(
        Math.round(duration <= 0 ? 0 : (clamped / duration) * 1000),
      );
      timeOutput.textContent = `${formatSeconds(clamped)} / ${formatSeconds(duration)}`;
    },

    setStats(stats: DemoStats): void {
      fps.textContent = stats.fps > 0 ? stats.fps.toFixed(1) : '—';
      solve.textContent = stats.solveMs.toFixed(2);
      patch.textContent = stats.patchMs.toFixed(2);
      total.textContent = stats.totalMs.toFixed(2);
    },

    setBadges(badges: DemoBadges): void {
      solverBadge.textContent = badges.solver;
      meshBadge.textContent = badges.mesh;
      pathsBadge.textContent = badges.paths;
    },

    setIdentity(identity: boolean): void {
      identityBadge.textContent = identity ? 'Rest pose' : 'Posed';
      identityBadge.dataset['state'] = identity ? 'rest' : 'posed';
    },

    showReady(): void {
      loading.hidden = true;
      error.hidden = true;
      workspace.hidden = false;
    },

    showError(message: string): void {
      loading.hidden = true;
      workspace.hidden = true;
      error.hidden = false;
      setText(errorMessage, message);
    },
  };

  // The mesh/path counts are populated after the rig loads.
  setText(solverBadge, 'loading rig');
  setText(meshBadge, 'mesh');
  setText(pathsBadge, 'paths');
  setText(fps, '—');
  setText(solve, '—');
  setText(patch, '—');
  setText(total, '—');
  setText(identityBadge, 'Rest pose');

  return shell;
}
