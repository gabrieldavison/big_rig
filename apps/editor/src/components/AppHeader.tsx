import { useCallback, useRef, useState } from 'react';

import { SaveCaretIcon } from './icons';
import { SaveOptionsPopover } from './SaveOptionsPopover';

interface AppHeaderProps {
  documentName: string;
  dirty: boolean;
  working: boolean;
  canSaveRig: boolean;
  canExport: boolean;
  embedSource: boolean;
  errorMessage: string | null;
  onImportClick: () => void;
  onLoadRigClick: () => void;
  onSaveRig: () => void;
  onExport: () => void;
  onEmbedSourceChange: (embed: boolean) => void;
  onDismissError: () => void;
}

export function AppHeader({
  documentName,
  dirty,
  working,
  canSaveRig,
  canExport,
  embedSource,
  errorMessage,
  onImportClick,
  onLoadRigClick,
  onSaveRig,
  onExport,
  onEmbedSourceChange,
  onDismissError,
}: AppHeaderProps) {
  const [saveOptionsOpen, setSaveOptionsOpen] = useState(false);
  const saveOptionsButtonRef = useRef<HTMLButtonElement>(null);
  const closeSaveOptions = useCallback(() => {
    setSaveOptionsOpen(false);
  }, []);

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
            title="Import an SVG file (file picker or drag and drop)"
          >
            Import…
          </button>
          <button
            type="button"
            className="ui-button"
            onClick={onLoadRigClick}
            disabled={working}
            data-testid="load-rig"
            title="Load a .rig.json file (plus its .svg source unless the rig embeds it)"
          >
            Load Rig…
          </button>
          <div className="app-header__save-group" role="group" aria-label="Save">
            <button
              type="button"
              className="ui-button app-header__save-button"
              onClick={onSaveRig}
              disabled={!canSaveRig || working}
              data-testid="save-rig"
              title="Download the rig as <source-base>.rig.json. Paired source by default; enable Embed source to store the sanitized SVG inside the file."
            >
              Save Rig
            </button>
            <button
              ref={saveOptionsButtonRef}
              type="button"
              className="ui-button app-header__save-caret"
              onClick={() => setSaveOptionsOpen((open) => !open)}
              aria-label="Save options"
              aria-haspopup="dialog"
              aria-expanded={saveOptionsOpen}
              aria-controls="save-options-popover"
              data-testid="save-options-button"
              title="Save options: paired or embedded source"
            >
              <SaveCaretIcon size={16} />
            </button>
            <SaveOptionsPopover
              open={saveOptionsOpen}
              onClose={closeSaveOptions}
              triggerRef={saveOptionsButtonRef}
              embedSource={embedSource}
              onEmbedSourceChange={onEmbedSourceChange}
            />
          </div>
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
