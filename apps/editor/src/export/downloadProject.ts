/**
 * Browser-only download boundary for project JSON.
 *
 * Core serialization is headless; the editor owns Blob/URL/anchor so the project
 * writer stays testable and the runtime example can use whatever transport it
 * prefers (the format itself is plain JSON).
 */

const JSON_MIME_TYPE = 'application/json;charset=utf-8';

/** Trigger a browser download and return the UTF-8 byte size of the payload. */
export function downloadProjectText(fileName: string, json: string): number {
  const blob = new Blob([json], { type: JSON_MIME_TYPE });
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
