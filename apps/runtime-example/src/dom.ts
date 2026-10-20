/**
 * Browser-only rendering boundary for the runtime example.
 *
 * Core sanitizes the source SVG (`loadRig`/`parseSvg`), and DOMPurify runs as a
 * second, browser-specific boundary before any markup reaches the live DOM.
 * The helper in this module is the only place the app inserts SVG, so the same
 * policy applies to the initial rig pose, live pose updates, and exports mounted
 * for verification. No solver, mesh, or deformation code lives here.
 */

import DOMPurify, { type Config } from 'dompurify';

/**
 * Same defence-in-depth policy as the editor: the canonical source has already
 * passed the core sanitizer; DOMPurify additionally guards against browser
 * parser quirks (mXSS, HTML integration points) before mounting.
 */
const PURIFY_CONFIG: Config = {
  USE_PROFILES: { svg: true, svgFilters: true },
  ALLOW_DATA_ATTR: false,
  FORBID_TAGS: ['script', 'foreignObject', 'iframe', 'object', 'embed'],
  FORBID_ATTR: ['src', 'srcset'],
  RETURN_TRUSTED_TYPE: false,
};

const SVG_MIME_TYPE = 'image/svg+xml;charset=utf-8';

/**
 * Sanitize SVG text with DOMPurify, parse it as XML, and mount the root
 * `<svg>` into `container`. Returns the mounted root element.
 *
 * Throws a readable error when the sanitized document is not valid SVG, which
 * the app surfaces in its error banner instead of leaving an empty stage.
 */
export function mountSvg(
  container: Element,
  svgText: string,
  testId: string,
): SVGSVGElement {
  const purified = DOMPurify.sanitize(svgText, PURIFY_CONFIG);
  const cleaned = typeof purified === 'string' ? purified : String(purified);
  const parsed = new DOMParser().parseFromString(cleaned, 'image/svg+xml');
  const parseError = parsed.querySelector('parsererror');
  if (parseError !== null) {
    throw new Error(
      `The SVG could not be rendered: ${parseError.textContent?.trim() || 'invalid XML after sanitization'}.`,
    );
  }

  const root = parsed.documentElement;
  if (!root || root.localName.toLowerCase() !== 'svg') {
    throw new Error('The sanitized document has no <svg> root element.');
  }

  root.setAttribute('data-testid', testId);
  root.setAttribute('role', 'img');
  root.setAttribute('aria-label', 'Ink gesture artwork');

  const mounted = document.importNode(root, true) as unknown as SVGSVGElement;
  container.replaceChildren(mounted);
  return mounted;
}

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
