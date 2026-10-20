import type { EditorState } from '../state/editorState';

interface StatusBarProps {
  state: EditorState;
}

function formatDuration(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${value.toFixed(value < 10 ? 1 : 0)} ms`;
}

export function StatusBar({ state }: StatusBarProps) {
  const artwork = state.artwork;
  const rig = state.rig;
  const displayMesh = rig?.session.mesh ?? artwork?.mesh ?? null;
  const options = displayMesh?.generator.options ?? null;
  const pinCount = rig?.session.pins.length ?? 0;
  const selectedPin = rig?.session.pins.find((pin) => pin.id === rig.selectedPinId) ?? null;
  const solverType = rig?.session.solver.type ?? null;
  const sourceHash = artwork?.sourceHash ?? null;
  const rigFile = state.rigFile;

  return (
    <footer className="status-bar" aria-label="Status">
      <span className="status-bar__message" data-testid="status-message">
        {state.statusMessage}
      </span>

      <span className="status-bar__group">
        <span className="status-bar__item" title="Source SVG file name">
          Source{' '}
          <strong data-testid="status-source-name">{artwork === null ? '—' : artwork.fileName}</strong>
        </span>
        <span
          className="status-bar__item"
          title="SHA-256 of the canonical sanitized source (the rig source-identity hash)"
        >
          Hash{' '}
          <strong data-testid="status-source-hash">
            {sourceHash === null ? '—' : `${sourceHash.slice(0, 8)}…`}
          </strong>
        </span>
        <span className="status-bar__item" title="Most recently loaded or saved rig file">
          Rig{' '}
          <strong
            data-testid="status-rig-file"
            data-hash-status={rigFile?.hashStatus ?? 'none'}
          >
            {rigFile === null
              ? '—'
              : `${rigFile.fileName} (${rigFile.mode} · hash ${rigFile.hashStatus})`}
          </strong>
        </span>
        <span className="status-bar__item">
          Zoom{' '}
          <strong data-testid="status-zoom">
            {artwork === null ? '—' : `${Math.round(state.viewport.zoom * 100)}%`}
          </strong>
        </span>
        <span className="status-bar__item">
          Vertices{' '}
          <strong data-testid="status-vertices">
            {displayMesh === null ? '0' : displayMesh.stats.vertexCount.toLocaleString()}
          </strong>
        </span>
        <span className="status-bar__item">
          Triangles{' '}
          <strong data-testid="status-triangles">
            {displayMesh === null ? '0' : displayMesh.stats.triangleCount.toLocaleString()}
          </strong>
        </span>
        <span className="status-bar__item">
          Dilation{' '}
          <strong data-testid="status-dilation">
            {options === null ? '—' : `${options.dilation} u`}
          </strong>
        </span>
        <span className="status-bar__item">
          Warnings <strong data-testid="status-warnings">{state.warnings.length}</strong>
        </span>
        <span className="status-bar__item">
          Pins <strong data-testid="status-pins">{pinCount}</strong>
        </span>
        <span className="status-bar__item">
          Selected{' '}
          <strong data-testid="status-selected-pin">
            {selectedPin === null ? '—' : selectedPin.name}
          </strong>
        </span>
        <span className="status-bar__item">
          Solver{' '}
          <strong data-testid="status-solver-type">
            {solverType === null ? '—' : solverType.toUpperCase()}
          </strong>
        </span>
        <span className="status-bar__item" title="Last solve duration (session.solve)">
          Solve{' '}
          <strong data-testid="status-solve">{formatDuration(rig?.solveMs ?? null)}</strong>
        </span>
        <span className="status-bar__item" title="Last mesh rebuild duration">
          Mesh{' '}
          <strong data-testid="status-mesh-time">
            {formatDuration(rig?.meshBuildMs ?? null)}
          </strong>
        </span>
        <span className="status-bar__item" title="Last preview path regeneration duration">
          Preview{' '}
          <strong data-testid="status-preview">{formatDuration(rig?.previewMs ?? null)}</strong>
        </span>
        <span className="status-bar__item" title="Unsaved changes are cleared by saving or loading a rig">
          History{' '}
          <strong data-testid="status-dirty" data-dirty={state.dirty}>
            {state.dirty ? 'Unsaved' : 'Clean'}
          </strong>
        </span>
      </span>
    </footer>
  );
}
