/**
 * Package version, kept in a leaf module so rig serialization can record
 * `meta.appVersion` without importing the public index (which would create a
 * module cycle).
 */
export const CORE_VERSION = '0.1.0';
