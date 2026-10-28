interface AppHeaderProps {
  documentName: string;
  layerCount: number;
  dirty: boolean;
  working: boolean;
  canSaveRig: boolean;
  canExport: boolean;
  errorMessage: string | null;
  onImportClick: () => void;
  onLoadRigClick: () => void;
  onSaveRig: () => void;
  onExport: () => void;
  onDismissError: () => void;
}

export function AppHeader({
  documentName,
  layerCount,
  dirty,
  working,
  canSaveRig,
  canExport,
  errorMessage,
  onImportClick,
  onLoadRigClick,
  onSaveRig,
  onExport,
  onDismissError,
}: AppHeaderProps) {
  return (
    <>
      <header className="app-header">
        <div className="app-header__identity">
          <h1 className="app-title" data-testid="app-title">
            big_rig
          </h1>
          <span className="app-header__document">
            <span
              className="header-document-name"
              data-testid="header-document-name"
              title={documentName}
            >
              {documentName}
            </span>
            {layerCount > 0 && (
              <span
                className="header-layer-count"
                data-testid="header-layer-count"
                title={`${layerCount} ${layerCount === 1 ? 'layer' : 'layers'}`}
              >
                {layerCount} {layerCount === 1 ? 'layer' : 'layers'}
              </span>
            )}
            <span
              className="header-dirty"
              data-testid="header-dirty"
              data-dirty={dirty}
            >
              {dirty ? 'Unsaved' : 'Clean'}
            </span>
          </span>
        </div>

        <div className="app-header__commands" role="group" aria-label="File commands">
          <button
            type="button"
            className="ui-button ui-button--primary"
            onClick={onImportClick}
            disabled={working}
            data-testid="import-button"
            title="Add a layer from an SVG file (file picker or drag and drop)"
          >
            Add layer…
          </button>
          <button
            type="button"
            className="ui-button"
            onClick={onLoadRigClick}
            disabled={working}
            data-testid="load-rig"
            title="Load a big-rig v3 project JSON file"
          >
            Load Project…
          </button>
          <button
            type="button"
            className="ui-button"
            onClick={onSaveRig}
            disabled={!canSaveRig || working}
            data-testid="save-rig"
            title="Download the whole project as a v3 big-rig JSON with every source embedded."
          >
            Save Project
          </button>
          <button
            type="button"
            className="ui-button"
            onClick={onExport}
            disabled={!canExport || working}
            data-testid="export-svg"
            title="Download the current pose as vector SVG; groups, transforms, styles, and unsupported content are preserved, and the viewport expands if the pose would otherwise be cropped"
          >
            Export SVG
          </button>
        </div>
      </header>

      {errorMessage !== null && (
        <div className="error-banner" role="alert" data-testid="error-banner">
          <span className="error-banner__message">{errorMessage}</span>
          <button
            type="button"
            className="ui-button ui-button--small"
            onClick={onDismissError}
            data-testid="dismiss-error"
          >
            Dismiss
          </button>
        </div>
      )}
    </>
  );
}
