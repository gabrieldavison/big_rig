import { describe, expect, it } from 'vitest';

import { purifySvgText } from '../src/sanitize.js';

const SVG_TEXT = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';

/** The intentional Node failure, asserted without depending on DOMPurify types. */
function captureError(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error('Expected the call to throw.');
}

describe('purifySvgText in Node', () => {
  it('imports in Node and exposes the sanitizer', () => {
    // The static import above would already have failed if loading threw; this
    // asserts the module shape as well.
    expect(typeof purifySvgText).toBe('function');
  });

  it('throws a readable Error, not a TypeError about sanitize', () => {
    const error = captureError(() => purifySvgText(SVG_TEXT));

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(TypeError);
    expect((error as Error).message).toContain('browser DOM');
    expect((error as Error).message).toContain('DOMPurify');
    expect((error as Error).message).toBe(
      'SVG sanitization requires a browser DOM; DOMPurify is not supported in this environment.',
    );
  });

  it('checks the environment before honoring an override config', () => {
    const error = captureError(() => purifySvgText(SVG_TEXT, { config: {} }));

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(TypeError);
    expect((error as Error).message).toBe(
      'SVG sanitization requires a browser DOM; DOMPurify is not supported in this environment.',
    );
  });
});
