/**
 * Browser-only download boundary for exported SVG text.
 *
 * Core never touches Blob/URL/document; the editor owns this small helper so the
 * export pipeline stays headless and testable.
 */

const SVG_MIME_TYPE = 'image/svg+xml;charset=utf-8';

/** Trigger a browser download and return the UTF-8 byte size of the payload. */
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
