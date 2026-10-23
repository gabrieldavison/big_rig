import { useEffect, useRef, useState } from 'react';

import type { NameMutationResult } from '../state/editorState';

export interface InlineNameInputProps {
  /** Stable input test id, e.g. `pin-name-input-pin-1`. */
  testId: string;
  /** Accessible label, e.g. `Pin name`. */
  label: string;
  /** Initial draft; the component mounts per edit session. */
  initialValue: string;
  /** Monotonic token: bumping it re-focuses/selects the draft. */
  request: number;
  /** Store command; returns ok/conflict/invalid. */
  onCommit: (value: string) => NameMutationResult;
  /** Exit the edit session without committing (Escape or success). */
  onExit: () => void;
  /** Stable test id for the inline error, e.g. `pin-name-error-pin-1`. */
  errorTestId: string;
  /** Optional input class name; defaults to `text-input pin-editor__input`. */
  className?: string;
}

/**
 * Shared inline name field for pins and groups.
 *
 * Mounted per edit session and focused on mount. `request` bumps re-focus an
 * already-open field. Enter commits and exits only on success; a failed commit
 * keeps the draft and field mounted with an inline error so it can be retried.
 * Blur commits once (without reclaiming focus on failure). Escape cancels
 * without ever calling `onCommit`.
 */
export function InlineNameInput({
  testId,
  label,
  initialValue,
  request,
  onCommit,
  onExit,
  errorTestId,
  className = 'text-input pin-editor__input',
}: InlineNameInputProps) {
  const [draft, setDraft] = useState(initialValue);
  const [error, setError] = useState<string | null>(null);
  const finished = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const input = inputRef.current;
    if (input === null) return;
    input.focus();
    input.select();
  }, [request]);

  const commit = (): boolean => {
    if (finished.current) return true;
    let result: NameMutationResult;
    try {
      result = onCommit(draft);
    } catch (commitError) {
      setError(commitError instanceof Error ? commitError.message : String(commitError));
      return false;
    }
    if (result.status === 'ok') {
      finished.current = true;
      setError(null);
      onExit();
      return true;
    }
    setError(result.message);
    return false;
  };

  const cancel = (): void => {
    if (finished.current) return;
    finished.current = true;
    setError(null);
    onExit();
  };

  return (
    <>
      <input
        ref={inputRef}
        className={className}
        type="text"
        value={draft}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={() => {
          commit();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            if (!commit()) inputRef.current?.focus();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            cancel();
          }
        }}
        autoComplete="off"
        spellCheck={false}
        data-testid={testId}
        aria-label={label}
        aria-invalid={error !== null}
        aria-describedby={error !== null ? errorTestId : undefined}
      />
      {error !== null && (
        <p
          className="inline-name-error"
          role="alert"
          data-testid={errorTestId}
        >
          {error}
        </p>
      )}
    </>
  );
}
