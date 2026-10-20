interface ToolbarProps {
  loading: boolean;
  canResetPose: boolean;
  canExport: boolean;
  canSaveRig: boolean;
  embedSource: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onImportClick: () => void;
  onSaveRig: () => void;
  onLoadRigClick: () => void;
  onEmbedSourceChange: (embed: boolean) => void;
  onResetPose: () => void;
  onExport: () => void;
  onUndo: () => void;
  onRedo: () => void;
}

export function Toolbar({
  loading,
  canResetPose,
  canExport,
  canSaveRig,
  embedSource,
  canUndo,
  canRedo,
  onImportClick,
  onSaveRig,
  onLoadRigClick,
  onEmbedSourceChange,
  onResetPose,
  onExport,
  onUndo,
  onRedo,
}: ToolbarProps) {
  return (
    <div className="toolbar" role="toolbar" aria-label="Main toolbar">
      <button
        type="button"
        className="ui-button ui-button--primary"
        onClick={onImportClick}
        disabled={loading}
        data-testid="import-button"
        title="Import an SVG file (file picker or drag and drop)"
      >
        Import…
      </button>

      <span className="toolbar__separator" aria-hidden="true" />

      <button
        type="button"
        className="ui-button"
        onClick={onSaveRig}
        disabled={!canSaveRig || loading}
        data-testid="save-rig"
        title="Download the rig as <source-base>.rig.json. Paired source by default; enable Embed source to store the sanitized SVG inside the file."
      >
        Save Rig
      </button>
      <button
        type="button"
        className="ui-button"
        onClick={onLoadRigClick}
        disabled={loading}
        data-testid="load-rig"
        title="Load a .rig.json file (plus its .svg source unless the rig embeds it)"
      >
        Load Rig…
      </button>
      <label className="checkbox-row toolbar__toggle">
        <input
          type="checkbox"
          checked={embedSource}
          onChange={(event) => onEmbedSourceChange(event.currentTarget.checked)}
          data-testid="embed-source"
        />
        Embed source
      </label>
      <button
        type="button"
        className="ui-button"
        onClick={onExport}
        disabled={!canExport}
        data-testid="export-svg"
        title="Download the current pose as vector SVG; groups, transforms, styles, unsupported content, and the source viewBox are preserved"
      >
        Export SVG
      </button>

      <span className="toolbar__separator" aria-hidden="true" />

      <button
        type="button"
        className="ui-button"
        onClick={onUndo}
        disabled={!canUndo}
        data-testid="undo-button"
        aria-label="Undo last rig edit (Cmd/Ctrl+Z)"
        title="Undo (Cmd/Ctrl+Z)"
      >
        Undo
      </button>
      <button
        type="button"
        className="ui-button"
        onClick={onRedo}
        disabled={!canRedo}
        data-testid="redo-button"
        aria-label="Redo last reverted rig edit (Cmd/Ctrl+Shift+Z)"
        title="Redo (Cmd/Ctrl+Shift+Z)"
      >
        Redo
      </button>
      <button
        type="button"
        className="ui-button"
        onClick={onResetPose}
        disabled={!canResetPose}
        data-testid="reset-pose"
        title="Reset pose: return every pin to rest and restore the original artwork (Cmd/Ctrl+Shift+R)"
      >
        Reset Pose
      </button>

      <span className="toolbar__note">
        Save Rig stores the mesh, pins, pose, and solver settings. Load restores them exactly;
        unsaved edits are never discarded without asking.
      </span>
    </div>
  );
}
