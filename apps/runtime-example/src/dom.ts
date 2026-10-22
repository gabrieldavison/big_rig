/**
 * Browser file helpers for the runtime example.
 *
 * Triggering a download and formatting export names and sizes are the only
 * browser concerns left here. The artwork itself is mounted, sanitized, and
 * painted by `@big-rig/view`; no solver, mesh, or deformation code lives here.
 */

const SVG_MIME_TYPE = 'image/svg+xml;charset=utf-8';

/** Trigger a browser download for exported SVG text and return its UTF-8 size. */
export function downloadSvgText(fileName: string, svg: string): number {
  const blob = new Blob([svg], { type: SVG_MIME_TYPE });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');

  try {
    anchor.href = url;
    anchor.download = fileName;
    anchor.rel = 'noopener';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    // Revoke after the click has been handled so the download can start.
    globalThis.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  return blob.size;
}

/** Deterministic export name derived from the source file name. */
export function deformedSvgFileName(sourceFileName: string | null): string {
  const base = (sourceFileName ?? 'ink-gesture').replace(/\.svg$/i, '').trim();
  return `${base === '' ? 'artwork' : base}-deformed.svg`;
}

/** Human-readable byte size for the status line. */
export function formatBytes(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} kB`;
}
