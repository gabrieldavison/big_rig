import { describe, expect, it } from 'vitest';

import { CORE_VERSION } from '../src/index';

describe('core scaffold', () => {
  it('exposes a semver CORE_VERSION', () => {
    expect(CORE_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
