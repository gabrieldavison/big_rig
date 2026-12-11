/**
 * Browser-only download boundary for exported binary payloads.
 *
 * Mirrors `downloadSvgText`, but takes an arbitrary MIME type so the editor can
 * download e.g. the frame-export ZIP without pulling Blob/URL/document into core.
 */

/** Trigger a browser download and return the byte size of the payload. */
export function downloadBlob(
  fileName: string,
  data: BlobPart,
  mimeType: string,
): number {
  const blob = new Blob([data], { type: mimeType });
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
