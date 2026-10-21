import { useEffect, useRef, type RefObject } from 'react';

import { Popover } from './Popover';

interface SaveOptionsPopoverProps {
  open: boolean;
  onClose: () => void;
  triggerRef: RefObject<HTMLElement | null>;
  embedSource: boolean;
  onEmbedSourceChange: (embed: boolean) => void;
}

/**
 * Non-modal save options anchored to the Save caret.
 *
 * Only the embed-source preference lives here: toggling it never saves,
 * downloads, or dirties the document. Closing by Escape, outside click, or the
 * caret never saves either.
 */
export function SaveOptionsPopover({
  open,
  onClose,
  triggerRef,
  embedSource,
  onEmbedSourceChange,
}: SaveOptionsPopoverProps) {
  const wasOpen = useRef(open);

  // The primitive restores focus on Escape, but an outside pointerdown is
  // followed by the browser's own focus/default action. Restore after that
  // action so dismissing the options always returns focus to the caret.
  useEffect(() => {
    const closed = wasOpen.current && !open;
    wasOpen.current = open;
    if (!closed) return undefined;
    const frame = requestAnimationFrame(() => {
      triggerRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [open, triggerRef]);

  return (
    <Popover
      open={open}
      onClose={onClose}
      triggerRef={triggerRef}
      testId="save-options-popover"
      label="Save options"
      className="save-options-popover"
    >
      <h2 className="save-options-popover__title">Save options</h2>
      <label className="checkbox-row save-options-popover__option">
        <input
          type="checkbox"
          checked={embedSource}
          onChange={(event) => onEmbedSourceChange(event.currentTarget.checked)}
          data-testid="embed-source"
        />
        Embed source
      </label>
      <p className="save-options-popover__state" data-testid="save-options-state">
        {embedSource ? 'Embedded source' : 'Paired source'}
      </p>
      <p className="save-options-popover__hint" data-testid="save-options-explanation">
        Paired saves write &lt;source-base&gt;.rig.json next to the SVG; embedded saves store the
        sanitized SVG inside the rig so the rig can load alone.
      </p>
    </Popover>
  );
}
