import { useEffect, useRef, type ReactNode, type RefObject } from 'react';

export interface PopoverProps {
  open: boolean;
  onClose: () => void;
  /** The control that owns `aria-expanded` / `aria-controls` and receives focus back. */
  triggerRef: RefObject<HTMLElement | null>;
  testId: string;
  /** Accessible name for the non-modal dialog container. */
  label: string;
  children: ReactNode;
  className?: string;
}

/**
 * Anchored, non-modal popover primitive.
 *
 * The consumer owns the trigger attributes (`aria-expanded`, `aria-controls`)
 * and decides when the popover is open. The popover itself only closes on
 * Escape or an outside pointer press, and returns focus to the trigger for
 * those dismissals. It does not trap focus.
 *
 * Position the panel with a positioned wrapper: `.popover` is `position:
 * absolute`.
 */
export function Popover({
  open,
  onClose,
  triggerRef,
  testId,
  label,
  children,
  className,
}: PopoverProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return undefined;

    const closeAndRestore = (): void => {
      onClose();
      triggerRef.current?.focus();
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      // Outer app shortcuts (notably Escape clearing the pin selection) must not run.
      event.stopPropagation();
      closeAndRestore();
    };

    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (panelRef.current?.contains(target) === true) return;
      if (triggerRef.current?.contains(target) === true) return;
      closeAndRestore();
    };

    // Capture so Escape is consumed before the app-level bubble listener.
    window.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [onClose, open, triggerRef]);

  if (!open) return null;

  return (
    <div
      ref={panelRef}
      id={testId}
      className={className === undefined ? 'popover' : `popover ${className}`}
      role="dialog"
      aria-modal="false"
      aria-label={label}
      data-testid={testId}
    >
      {children}
    </div>
  );
}
