/**
 * Editor-facing warning helpers.
 *
 * These live in a leaf module (no imports from the editor store) so the import
 * pipeline can build warnings and the store can merge/dismiss them without a
 * circular dependency. The store re-exports them for compatibility.
 */

import type { Warning } from '@big-rig/core';

export type WarningSource = 'sanitize' | 'parse' | 'mesh' | 'viewBox' | 'session' | 'rig';

/** Editor-facing warning with a stable key so it can be dismissed. */
export interface EditorWarning {
  id: string;
  code: string;
  message: string;
  severity: 'info' | 'warning' | 'error';
  source: WarningSource;
}

function severityOf(warning: Warning): 'info' | 'warning' | 'error' {
  return warning.severity ?? 'warning';
}

/**
 * Turn core warnings into addressable editor warnings, de-duplicating identical
 * code/message pairs while keeping deterministic ids.
 */
export function toEditorWarnings(
  source: WarningSource,
  warnings: readonly Warning[],
): EditorWarning[] {
  const seen = new Set<string>();
  const result: EditorWarning[] = [];

  warnings.forEach((warning, index) => {
    const key = `${warning.code}\u0000${warning.message}`;
    if (seen.has(key)) return;
    seen.add(key);
    result.push({
      id: `${source}-${index}-${warning.code}`,
      code: warning.code,
      message: warning.message,
      severity: severityOf(warning),
      source,
    });
  });

  return result;
}

export function mergeEditorWarnings(
  ...groups: readonly EditorWarning[][]
): EditorWarning[] {
  const seen = new Set<string>();
  const result: EditorWarning[] = [];

  for (const group of groups) {
    for (const warning of group) {
      const key = `${warning.code}\u0000${warning.message}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(warning);
    }
  }

  return result;
}
