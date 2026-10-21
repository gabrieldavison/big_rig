import type { RefObject } from 'react';

import type { EditorTool } from '../state/editorState';
import { AddPinIcon, HelpIcon, PanIcon, SelectIcon } from './icons';

interface ToolRailProps {
  tool: EditorTool;
  onToolChange: (tool: EditorTool) => void;
  helpOpen: boolean;
  onHelpClick: () => void;
  helpButtonRef: RefObject<HTMLButtonElement | null>;
}

export function ToolRail({
  tool,
  onToolChange,
  helpOpen,
  onHelpClick,
  helpButtonRef,
}: ToolRailProps) {
  return (
    <nav className="tool-rail" aria-label="Tools">
      <button
        type="button"
        className="ui-button tool-rail__button"
        aria-pressed={tool === 'select'}
        onClick={() => onToolChange('select')}
        data-testid="tool-select"
        title="Select/Move (V). Click a pin to select; drag a movable pin."
      >
        <SelectIcon />
        <span className="tool-rail__label">Select</span>
      </button>
      <button
        type="button"
        className="ui-button tool-rail__button"
        aria-pressed={tool === 'add-pin'}
        onClick={() => onToolChange('add-pin')}
        data-testid="tool-add-pin"
        title="Add Pin (P). Click the artwork to insert a pin; posed clicks are inverse-mapped."
      >
        <AddPinIcon />
        <span className="tool-rail__label">Add Pin</span>
      </button>
      <button
        type="button"
        className="ui-button tool-rail__button"
        aria-pressed={tool === 'pan'}
        onClick={() => onToolChange('pan')}
        data-testid="tool-pan"
        title="Pan (H). Drag the artboard; hold Space for temporary pan."
      >
        <PanIcon />
        <span className="tool-rail__label">Pan</span>
      </button>
      <button
        ref={helpButtonRef}
        type="button"
        className="ui-button tool-rail__button tool-rail__help"
        onClick={onHelpClick}
        aria-label="Keyboard shortcuts"
        aria-haspopup="dialog"
        aria-expanded={helpOpen}
        data-testid="help-button"
        title="Keyboard shortcuts (?)"
      >
        <HelpIcon />
        <span className="tool-rail__label">Help</span>
      </button>
    </nav>
  );
}
