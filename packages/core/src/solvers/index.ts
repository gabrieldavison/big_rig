/**
 * Solver modules shared by the session and the deformation field.
 *
 * A single ARAP solver owns deformation; there is no solver selection and no
 * second deformation model.
 */
export * from './types.js';
export * from './sparse.js';
export * from './arap.js';
export * from './influence.js';
export * from './errors.js';
