import { Dialog } from './Dialog';

interface ShortcutItem {
  action: string;
  keys: readonly string[];
}

interface ShortcutGroup {
  id: string;
  title: string;
  items: readonly ShortcutItem[];
}

/** Prefer the platform modifier symbol only where it is conventional. */
function modifierLabel(): string {
  if (typeof navigator === 'undefined') return 'Ctrl';
  const platform = navigator.platform;
  const userAgent = navigator.userAgent;
  return /mac|iphone|ipad|ipod/i.test(platform) || /Macintosh/i.test(userAgent)
    ? '⌘'
    : 'Ctrl';
}

function shortcutGroups(modifier: string): readonly ShortcutGroup[] {
  return [
    {
      id: 'pins',
      title: 'Pins',
      items: [
        { action: 'Add pin', keys: ['Double-click artwork'] },
        { action: 'Add or remove pin from selection', keys: ['Shift+click'] },
        { action: 'Select multiple pins (marquee)', keys: ['Shift', 'drag'] },
        { action: 'Select focused pin', keys: ['Enter', 'Space'] },
        { action: 'Rename pin', keys: ['F2'] },
        { action: 'Nudge 1 unit', keys: ['Arrow keys'] },
        { action: 'Nudge 5 units', keys: ['Shift+Arrow keys'] },
        { action: 'Lock or unlock pin', keys: ['L'] },
        { action: 'Delete pin', keys: ['Delete', 'Backspace'] },
        { action: 'Cancel or deselect', keys: ['Escape'] },
      ],
    },
    {
      id: 'animation',
      title: 'Animation',
      items: [
        { action: 'Add frame', keys: ['K'] },
        { action: 'Previous frame', keys: ['['] },
        { action: 'Next frame', keys: [']'] },
      ],
    },
    {
      id: 'view',
      title: 'View',
      items: [
        { action: 'Toggle mesh overlay', keys: ['M'] },
        { action: 'Temporary pan', keys: ['Space'] },
        { action: 'Pan canvas', keys: ['Two-finger scroll', 'middle-drag', 'right-drag'] },
        { action: 'Zoom', keys: ['Pinch', `${modifier}+wheel`] },
        { action: 'Fit view', keys: ['0', `${modifier}+0`] },
        { action: 'Zoom in', keys: ['+', '='] },
        { action: 'Zoom out', keys: ['-', '_'] },
      ],
    },
    {
      id: 'history',
      title: 'History',
      items: [
        { action: 'Undo', keys: [`${modifier}+Z`] },
        { action: 'Redo', keys: [`${modifier}+Shift+Z`] },
        { action: 'Reset pose', keys: [`${modifier}+Shift+R`] },
      ],
    },
  ];
}

interface ShortcutHelpDialogProps {
  onClose: () => void;
}

/**
 * Grouped keyboard-shortcut reference. Reuses the modal Dialog for focus trap,
 * Escape, background inertness, and focus restoration; App restores focus to
 * the canvas toolbar's Help button even when the dialog was opened with `?`.
 */
export function ShortcutHelpDialog({ onClose }: ShortcutHelpDialogProps) {
  const groups = shortcutGroups(modifierLabel());

  return (
    <Dialog
      testId="shortcut-help-dialog"
      title="Keyboard shortcuts"
      onCancel={onClose}
      initialFocusTestId="shortcut-help-close"
      actions={
        <button
          type="button"
          className="ui-button"
          onClick={onClose}
          data-testid="shortcut-help-close"
        >
          Close
        </button>
      }
    >
      <p>
        Shortcuts and canvas gestures are supplementary; every shell command still has a
        visible control.
      </p>
      <div className="shortcut-help">
        {groups.map((group) => (
          <section
            key={group.id}
            className="shortcut-help__group"
            data-testid={`shortcut-help-${group.id}`}
            aria-labelledby={`shortcut-help-${group.id}-title`}
          >
            <h3
              className="shortcut-help__title"
              id={`shortcut-help-${group.id}-title`}
            >
              {group.title}
            </h3>
            <dl className="shortcut-help__list">
              {group.items.map((item) => (
                <div className="shortcut-help__row" key={item.action}>
                  <dt className="shortcut-help__action">{item.action}</dt>
                  <dd className="shortcut-help__keys">
                    {item.keys.map((key) => (
                      <kbd key={key}>{key}</kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
