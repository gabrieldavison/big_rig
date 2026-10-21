import {
  useEffect,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function focusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) =>
      element.getAttribute('aria-hidden') !== 'true' &&
      element.closest('[hidden]') === null,
  );
}

function elementByTestId(container: HTMLElement, testId: string): HTMLElement | null {
  return container.querySelector<HTMLElement>(`[data-testid="${CSS.escape(testId)}"]`);
}

export interface DialogProps {
  /** Stable Playwright hook for the dialog panel. */
  testId: string;
  title: string;
  children: ReactNode;
  actions: ReactNode;
  /** Escape closes the dialog (same effect as its cancel action). */
  onCancel?: () => void;
  /** Preferred initial focus target, matched by `data-testid` inside the dialog. */
  initialFocusTestId?: string;
}

/**
 * Small in-app modal dialog used for destructive confirmations.
 *
 * Deliberately not `window.confirm`: the editor needs accessible labels, stable
 * test hooks, and Rich text (file names, hashes). It traps Tab, sets initial
 * focus, restores the invoking control, marks `.app-shell` inert, and mirrors
 * Escape to Cancel. Escape is consumed so app-level shortcuts do not run.
 */
export function Dialog({
  testId,
  title,
  children,
  actions,
  onCancel,
  initialFocusTestId,
}: DialogProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  // Focus capture, initial focus, shell inertness, and restoration.
  useEffect(() => {
    const panel = panelRef.current;
    if (panel === null) return undefined;

    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const shell = document.querySelector<HTMLElement>('.app-shell');
    const shellWasInert = shell?.hasAttribute('inert') ?? false;
    shell?.setAttribute('inert', '');

    const preferred =
      initialFocusTestId === undefined
        ? null
        : elementByTestId(panel, initialFocusTestId);
    const target =
      preferred ??
      panel.querySelector<HTMLElement>('[data-autofocus]') ??
      panel.querySelector<HTMLElement>('[autofocus]') ??
      focusableElements(panel)[0] ??
      null;
    target?.focus();

    return () => {
      if (shell !== null) {
        if (shellWasInert) shell.setAttribute('inert', '');
        else shell.removeAttribute('inert');
      }
      if (previousFocus !== null && previousFocus.isConnected) previousFocus.focus();
    };
  }, [initialFocusTestId]);

  // Consume Escape before the app-level bubble handler sees it.
  useEffect(() => {
    const onWindowKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onCancel?.();
    };
    window.addEventListener('keydown', onWindowKeyDown, true);
    return () => window.removeEventListener('keydown', onWindowKeyDown, true);
  }, [onCancel]);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'Tab') return;
    const panel = panelRef.current;
    if (panel === null) return;

    const focusable = focusableElements(panel);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (first === undefined || last === undefined) {
      event.preventDefault();
      return;
    }

    const active = document.activeElement;
    const outside = active === null || !panel.contains(active);
    if (event.shiftKey) {
      if (outside || active === first) {
        event.preventDefault();
        last.focus();
      }
      return;
    }
    if (outside || active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="dialog-backdrop">
      <div
        ref={panelRef}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${testId}-title`}
        data-testid={testId}
        onKeyDown={onKeyDown}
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
