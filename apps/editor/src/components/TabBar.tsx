import { useRef, type KeyboardEvent } from 'react';

export interface TabItem {
  id: string;
  label: string;
}

export interface TabIds {
  /** Element ID of the `role="tab"` button (also its `data-testid`). */
  tab: string;
  /** Element ID of the matching `role="tabpanel"` (also its `data-testid`). */
  panel: string;
}

export interface TabBarProps {
  items: readonly TabItem[];
  activeId: string;
  onChange: (id: string) => void;
  ariaLabel: string;
  /** Prefix for derived IDs; `${prefix}-tab-${id}` / `${prefix}-panel-${id}`. */
  testIdPrefix?: string;
  /** Override the derived stable tab/panel IDs. */
  getIds?: (id: string) => TabIds;
}

/**
 * Keyboard-operable tab list primitive.
 *
 * By default stable IDs are `${testIdPrefix}-tab-${id}`; each tab points at
 * `${testIdPrefix}-panel-${id}` with `aria-controls`, which the consumer must
 * render as a `role="tabpanel"` labelled by the tab. `getIds` overrides the
 * naming (for example `pins-tab` / `pins-panel`). Panels are never managed or
 * unmounted here.
 */
export function TabBar({
  items,
  activeId,
  onChange,
  ariaLabel,
  testIdPrefix = '',
  getIds,
}: TabBarProps) {
  const listRef = useRef<HTMLDivElement>(null);

  const idsFor = (id: string): TabIds =>
    getIds !== undefined
      ? getIds(id)
      : { tab: `${testIdPrefix}-tab-${id}`, panel: `${testIdPrefix}-panel-${id}` };

  const activate = (id: string, focus: boolean): void => {
    onChange(id);
    if (!focus) return;
    const button = listRef.current?.querySelector<HTMLElement>(
      `[data-tab-id="${CSS.escape(id)}"]`,
    );
    button?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const index = items.findIndex((item) => item.id === activeId);
    if (index < 0) return;

    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % items.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + items.length) % items.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = items.length - 1;
    if (nextIndex === null) return;

    const next = items[nextIndex];
    if (next === undefined) return;
    // A handled tab key must not reach App's window-level arrow-nudge handler.
    event.preventDefault();
    event.stopPropagation();
    activate(next.id, true);
  };

  return (
    <div
      ref={listRef}
      className="tab-list"
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
    >
      {items.map((item) => {
        const selected = item.id === activeId;
        const ids = idsFor(item.id);
        return (
          <button
            key={item.id}
            type="button"
            className="tab"
            role="tab"
            id={ids.tab}
            aria-selected={selected}
            aria-controls={ids.panel}
            tabIndex={selected ? 0 : -1}
            data-tab-id={item.id}
            data-testid={ids.tab}
            onClick={() => activate(item.id, false)}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
