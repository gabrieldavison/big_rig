import { describe, expect, it } from 'vitest';

import {
  parseSvg,
  sanitizeSvgText,
  SvgImportError,
} from '../../src/index';

function errorCode(callback: () => unknown): string {
  try {
    callback();
  } catch (error) {
    expect(error).toBeInstanceOf(SvgImportError);
    return (error as SvgImportError).code;
  }
  throw new Error('Expected an SvgImportError, but the callback succeeded.');
}

function warningCodes(callback: () => { warnings: { code: string }[] }): string[] {
  return callback().warnings.map((warning) => warning.code);
}

describe('sanitizeSvgText', () => {
  it('strips scripts, event handlers, javascript: URLs, and external references', () => {
    const input = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10" onload="alert(1)" fill="#000">
      <script>alert('script')</script>
      <path id="safe" fill="#123" d="M0 0 L1 1" onclick="alert(2)"/>
      <a href="javascript:alert(3)"><text>link</text></a>
      <image href="https://evil.example/a.png" xlink:href="https://evil.example/b.png"/>
      <use href="#safe"/>
    </svg>`;

    const result = sanitizeSvgText(input);
    const codes = result.warnings.map((warning) => warning.code);

    expect(result.svgText).not.toContain('<script');
    expect(result.svgText).not.toContain('alert(');
    expect(result.svgText).not.toContain('javascript:');
    expect(result.svgText).not.toContain('evil.example');
    expect(result.svgText).not.toContain('onload');
    expect(result.svgText).not.toContain('onclick');
    expect(result.svgText).toContain('fill="#123"');
    expect(result.svgText).toContain('href="#safe"');

    expect(codes).toContain('removed-script');
    expect(codes).toContain('removed-event-handler');
    expect(codes).toContain('removed-javascript-url');
    expect(codes).toContain('removed-external-reference');
  });

  it('rejects external CSS url()/@import while preserving safe style content', () => {
    const input = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">
      <style>
        /* keep this comment */
        .safe { fill: red; }
        .external { background-image: url("https://evil.example/x.png"); }
        @import url("https://evil.example/a.css");
        .internal { fill: url(#grad); }
      </style>
      <path class="safe" d="M0 0 L1 1" fill="url(#grad)" style="stroke: url(https://evil.example/stroke)"/>
      <path d="M1 1 L2 2" fill="\\75rl(https://evil.example/escaped)"/>
    </svg>`;

    const result = sanitizeSvgText(input);

    expect(result.svgText).not.toContain('evil.example');
    expect(result.svgText).not.toContain('@import');
    expect(result.svgText).toContain('/* keep this comment */');
    expect(result.svgText).toContain('.safe { fill: red; }');
    expect(result.svgText).toContain('fill: url(#grad)');
    expect(result.svgText).toContain('url(#big-rig-blocked-resource)');

    const codes = result.warnings.map((warning) => warning.code);
    expect(codes).toContain('removed-css-import');
    expect(codes).toContain('removed-external-css-url');
    expect(codes).toContain('removed-unsafe-css');
  });

  it('strips executable foreignObject content but preserves inert content', () => {
    const input = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">
      <foreignObject x="0" y="0" width="10" height="10">
        <div xmlns="http://www.w3.org/1999/xhtml">hello
          <script>alert(1)</script>
          <iframe src="https://evil.example/frame"/>
          <span>world</span>
        </div>
      </foreignObject>
    </svg>`;

    const result = sanitizeSvgText(input);
    const codes = result.warnings.map((warning) => warning.code);

    expect(result.svgText).toContain('hello');
    expect(result.svgText).toContain('<span>world</span>');
    expect(result.svgText).not.toContain('<script');
    expect(result.svgText).not.toContain('<iframe');
    expect(result.svgText).not.toContain('evil.example');
    expect(codes).toContain('removed-script');
    expect(codes).toContain('removed-foreign-object-content');
  });

  it('fails malformed XML with an actionable parse error', () => {
    const code = errorCode(() => sanitizeSvgText('<svg><path></svg>'));

    expect(code).toBe('invalid-xml');
    try {
      sanitizeSvgText('<svg><path></svg>');
    } catch (error) {
      expect((error as Error).message).toMatch(/line 1/i);
      expect((error as Error).message).toMatch(/well-formed/i);
    }

    expect(errorCode(() => sanitizeSvgText('<svg><path d=x></path></svg>'))).toBe(
      'invalid-xml',
    );
  });

  it('fails over-size input instead of truncating it', () => {
    const code = errorCode(() =>
      sanitizeSvgText('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>', {
        maxBytes: 20,
      }),
    );

    expect(code).toBe('svg-too-large');
    try {
      sanitizeSvgText('<svg xmlns="http://www.w3.org/2000/svg"/>', { maxBytes: 20 });
    } catch (error) {
      expect((error as Error).message).toContain('20');
      expect((error as Error).message).toMatch(/limit/i);
    }
  });

  it('fails over-limit path counts with an actionable error', () => {
    const input = `<svg xmlns="http://www.w3.org/2000/svg">
      <path d="M0 0 L1 1"/>
      <path d="M1 1 L2 2"/>
      <path d="M2 2 L3 3"/>
    </svg>`;
    const code = errorCode(() => sanitizeSvgText(input, { maxPaths: 2 }));

    expect(code).toBe('too-many-paths');
    try {
      sanitizeSvgText(input, { maxPaths: 2 });
    } catch (error) {
      expect((error as Error).message).toContain('2');
      expect((error as Error).message).toMatch(/path/i);
    }
  });

  it('reports no warnings for inert presentation attributes and comments', () => {
    const input = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" fill="#000">
      <!-- a safe comment with a URL: https://example.test/in-comment -->
      <path d="M0 0 L1 1" stroke="#fff" opacity="0.5"/>
    </svg>`;

    expect(warningCodes(() => sanitizeSvgText(input))).toEqual([]);
  });

  it('runs as the first boundary in parseSvg', () => {
    const parsed = parseSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">
        <script>alert(1)</script>
        <path d="M0 0 L1 1"/>
      </svg>`,
    );

    expect(parsed.svgText).not.toContain('<script');
    expect(parsed.paths).toHaveLength(1);
    expect(parsed.warnings.map((warning) => warning.code)).toContain('removed-script');
  });
});
