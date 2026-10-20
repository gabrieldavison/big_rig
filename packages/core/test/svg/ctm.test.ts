import { describe, expect, it } from 'vitest';

import { parseSvg, type AffineMatrix } from '../../src/index';

function expectMatrix(actual: AffineMatrix, expected: AffineMatrix): void {
  expect(actual.a).toBeCloseTo(expected.a, 10);
  expect(actual.b).toBeCloseTo(expected.b, 10);
  expect(actual.c).toBeCloseTo(expected.c, 10);
  expect(actual.d).toBeCloseTo(expected.d, 10);
  expect(actual.e).toBeCloseTo(expected.e, 10);
  expect(actual.f).toBeCloseTo(expected.f, 10);
}

function firstCtm(svg: string): AffineMatrix {
  const parsed = parseSvg(svg);
  expect(parsed.paths).toHaveLength(1);
  return (parsed.paths[0] as { ctm: AffineMatrix }).ctm;
}

/**
 * Expected values were captured with Chromium 156 `SVGElement.getCTM()` on
 * 2026-10-20 and mapped back through the root viewBox->viewport matrix. The
 * core intentionally stops at the root viewBox, so the browser viewport scale
 * and root viewBox translation are not part of these matrices.
 */
describe('getCtmToRoot CTM accumulation', () => {
  it('does not apply the root viewBox->viewport transform', () => {
    expectMatrix(
      firstCtm(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-100 -200 50 60" width="500" height="600">
          <path d="M0 0 L1 1"/>
        </svg>`,
      ),
      { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
    );
  });

  it('includes the path transform but not the root viewBox', () => {
    expectMatrix(
      firstCtm(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="10 20 100 200">
          <path transform="translate(5 7) scale(2)" d="M0 0 L1 1"/>
        </svg>`,
      ),
      { a: 2, b: 0, c: 0, d: 2, e: 5, f: 7 },
    );
  });

  it('accumulates group and element transforms in browser order', () => {
    // Browser result after removing the root viewport transform:
    // translate(10 20) * scale(2) * rotate(30deg).
    expectMatrix(
      firstCtm(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="10 20 100 200">
          <g transform="translate(10 20) scale(2)">
            <path transform="rotate(30)" d="M0 0 L1 1"/>
          </g>
        </svg>`,
      ),
      {
        a: 1.7320508075688772,
        b: 1,
        c: -1,
        d: 1.7320508075688772,
        e: 10,
        f: 20,
      },
    );
  });

  it('maps a nested <svg> viewBox/x/y into root viewBox coordinates', () => {
    // Browser: nested local (0,0) -> root viewBox (55,70), with scale 5.
    expectMatrix(
      firstCtm(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="10 20 100 200">
          <svg x="30" y="40" width="50" height="100" viewBox="-5 -6 10 20">
            <path d="M0 0 L1 1"/>
          </svg>
        </svg>`,
      ),
      { a: 5, b: 0, c: 0, d: 5, e: 55, f: 70 },
    );
  });

  it('applies a nested transform outside x/y and viewBox mapping', () => {
    // Browser: root group scale(3), nested translate(2 4): (0,0) -> (171,222).
    expectMatrix(
      firstCtm(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="10 20 100 200">
          <g transform="scale(3)">
            <svg x="30" y="40" width="50" height="100" viewBox="-5 -6 10 20" transform="translate(2 4)">
              <path d="M0 0 L1 1"/>
            </svg>
          </g>
        </svg>`,
      ),
      { a: 15, b: 0, c: 0, d: 15, e: 171, f: 222 },
    );
  });

  it('honours the default xMidYMid meet when viewBox aspect differs', () => {
    // Browser: viewBox 100x200 in a 100x100 viewport -> scale 0.5, x offset 25.
    expectMatrix(
      firstCtm(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 200">
          <svg x="0" y="0" width="100" height="100" viewBox="0 0 100 200" preserveAspectRatio="xMidYMid meet">
            <path d="M0 0 L1 1"/>
          </svg>
        </svg>`,
      ),
      { a: 0.5, b: 0, c: 0, d: 0.5, e: 25, f: 0 },
    );
  });

  it('resolves nested percentage x/y against root viewBox user units', () => {
    // Chromium: root 500x600 CSS px with viewBox 0 0 50 60; nested x/y=10%
    // therefore resolve to (5,6) user units, not (50,60) CSS pixels.
    expectMatrix(
      firstCtm(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 60" width="500" height="600">
          <svg x="10%" y="10%" width="100%" height="100%" viewBox="0 0 50 60">
            <path d="M0 0 L1 1"/>
          </svg>
        </svg>`,
      ),
      { a: 1, b: 0, c: 0, d: 1, e: 5, f: 6 },
    );
  });

  it('applies x/y but no viewBox mapping for a nested <svg> without viewBox', () => {
    // Browser path CTM for the single nesting level was [1,0,0,1,30,40].
    expectMatrix(
      firstCtm(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="10 20 100 200">
          <svg x="30" y="40" width="50" height="100">
            <path d="M0 0 L1 1"/>
          </svg>
        </svg>`,
      ),
      { a: 1, b: 0, c: 0, d: 1, e: 30, f: 40 },
    );
  });
});
