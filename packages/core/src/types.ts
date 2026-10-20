/**
 * Small shared core types.
 *
 * `Warning` is intentionally minimal: task 08 (pins/session) and later features
 * may add more warning categories, but they must keep this shape compatible.
 * A warning describes non-fatal import/processing information; fatal input
 * problems are raised as `SvgImportError` (or another module-specific error).
 */
export type WarningSeverity = 'info' | 'warning' | 'error';

export interface Warning {
  /** Stable machine-readable identifier, e.g. `removed-script`. */
  code: string;
  /** Human-readable, actionable explanation. */
  message: string;
  /** Defaults to `warning` when omitted. */
  severity?: WarningSeverity;
}
