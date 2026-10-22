/**
 * The single owner of the browser-side DOMPurify configuration for the view
 * layer.
 *
 * Core sanitizes SVG text first. This pass is the second, browser-specific
 * boundary: it guards against parser quirks (mXSS, HTML integration points)
 * before any markup reaches the live DOM. A parse check follows sanitization so
 * callers get a readable error instead of broken artwork.
 *
 * The root `<svg>` validation stays with the editor (D6): this function only
 * proves the cleaned text still parses as SVG/XML.
 */

import DOMPurify, { type Config } from 'dompurify';

/**
 * Repository-wide SVG profile. Kept module-private so the view package has one
 * sanitizer configuration; hosts can override it per call, not replace the
 * default.
 */
const DEFAULT_CONFIG: Config = {
  USE_PROFILES: { svg: true, svgFilters: true },
  ALLOW_DATA_ATTR: false,
  FORBID_TAGS: ['script', 'foreignObject', 'iframe', 'object', 'embed'],
  FORBID_ATTR: ['src', 'srcset'],
  RETURN_TRUSTED_TYPE: false,
};

const UNSUPPORTED_ENVIRONMENT_MESSAGE =
  'SVG sanitization requires a browser DOM; DOMPurify is not supported in this environment.';

export interface PurifyOptions {
  /** Override the shared SVG profile. Defaults to the repository-wide config. */
  config?: Config;
}

/**
 * Sanitize SVG text with the shared DOMPurify profile and verify that the
 * cleaned result still parses as SVG/XML.
 *
 * Intentionally throws outside a browser: DOMPurify loads in Node but cannot
 * sanitize there, and a `TypeError` about `sanitize` would be misleading.
 * Nothing is inserted into the live document.
 */
export function purifySvgText(text: string, options?: PurifyOptions): string {
  if (
    DOMPurify.isSupported !== true ||
    typeof DOMPurify.sanitize !== 'function'
  ) {
    throw new Error(UNSUPPORTED_ENVIRONMENT_MESSAGE);
  }

  const purified = DOMPurify.sanitize(text, options?.config ?? DEFAULT_CONFIG);
  // Trusted Types safety: some environments return a TrustedHTML object.
  const cleaned = typeof purified === 'string' ? purified : String(purified);

  const parsed = new DOMParser().parseFromString(cleaned, 'image/svg+xml');
  const parseError = parsed.querySelector('parsererror');
  if (parseError !== null) {
    throw new Error(
      'The SVG could not be prepared for rendering: ' +
        (parseError.textContent?.trim() || 'invalid XML after sanitization'),
    );
  }

  return cleaned;
}
