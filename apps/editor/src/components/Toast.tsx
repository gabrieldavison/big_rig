import type { ReactNode } from 'react';

import { CloseIcon } from './icons';

export type ToastTone = 'info' | 'warning' | 'danger';

export interface ToastProps {
  testId: string;
  children: ReactNode;
  /** Extra actions (for example Undo), rendered before the built-in Dismiss. */
  actions?: ReactNode;
  onDismiss: () => void;
  tone?: ToastTone;
  /** Override the built-in Dismiss action's test ID (defaults to `${testId}-dismiss`). */
  dismissTestId?: string;
  /** Override the icon-only close action's test ID (defaults to `${testId}-close`). */
  closeTestId?: string;
}

/**
 * Transient, non-blocking message primitive. The consumer owns timing and any
 * history/revision guard; this component never sets a timeout.
 */
export function Toast({
  testId,
  children,
  actions,
  onDismiss,
  tone = 'info',
  dismissTestId,
  closeTestId,
}: ToastProps) {
  return (
    <div
      className={`toast toast--${tone}`}
      role="status"
      aria-live="polite"
      data-testid={testId}
    >
      <div className="toast__message">{children}</div>
      <div className="toast__actions">
        {actions}
        <button
          type="button"
          className="ui-button ui-button--small"
          onClick={onDismiss}
          data-testid={dismissTestId ?? `${testId}-dismiss`}
        >
          Dismiss
        </button>
        <button
          type="button"
          className="toast__close"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          data-testid={closeTestId ?? `${testId}-close`}
        >
          <CloseIcon size={14} />
        </button>
      </div>
    </div>
  );
}
