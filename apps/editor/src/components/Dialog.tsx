import { useEffect, type ReactNode } from 'react';

interface DialogProps {
  /** Stable Playwright hook for the dialog panel. */
  testId: string;
  title: string;
  children: ReactNode;
  actions: ReactNode;
  /** Escape closes the dialog (same effect as its cancel action). */
  onCancel?: () => void;
}

/**
 * Small in-app modal dialog used for destructive confirmations.
 *
 * Deliberately not `window.confirm`: the editor needs accessible labels, stable
 * test hooks, and Rich text (file names, hashes). Escape mirrors Cancel.
 */
export function Dialog({ testId, title, children, actions, onCancel }: DialogProps) {
  useEffect(() => {
    if (onCancel === undefined) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  return (
    <div className="dialog-backdrop">
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${testId}-title`}
        data-testid={testId}
      >
        <h2 className="dialog__title" id={`${testId}-title`}>
          {title}
        </h2>
        <div className="dialog__body">{children}</div>
        <div className="dialog__actions">{actions}</div>
      </div>
    </div>
  );
}
