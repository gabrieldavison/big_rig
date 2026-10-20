/**
 * Errors raised while importing an SVG document.
 *
 * These are deliberately separate from warnings: warnings mean "preserved or
 * stripped unsafe/non-deformable content", while an error means the SVG could
 * not be turned into a trustworthy document model at all.
 */
export type SvgImportErrorCode =
  | 'invalid-xml'
  | 'not-svg'
  | 'svg-too-large'
  | 'too-many-paths'
  | 'too-many-elements'
  | 'invalid-transform'
  | 'not-descendant';

export class SvgImportError extends Error {
  readonly code: SvgImportErrorCode;

  constructor(code: SvgImportErrorCode, message: string) {
    super(message);
    this.name = 'SvgImportError';
    this.code = code;
  }
}
