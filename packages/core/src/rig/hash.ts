/**
 * Canonical source and SHA-256 hashing for rig documents.
 *
 * **Hash target:** the canonical source is the sanitized SVG string produced by
 * the task-03 core sanitizer (`sanitizeSvgText(...).svgText`) — never the raw
 * pre-sanitization file and never a DOMPurify/DOM-modified string. The editor
 * already imports through that sanitizer; a runtime loading a paired SVG must do
 * the same before hashing.
 *
 * The digest is SHA-256 over the canonical string's UTF-8 bytes, computed with
 * Web Crypto (`crypto.subtle.digest`). Node 22+ and modern browsers expose
 * `globalThis.crypto`, so the same helper works in both without Node-only APIs.
 */

import { sanitizeSvgText, type SvgLimits } from '../svg/sanitize.js';
import type { Warning } from '../types.js';

/** A canonical source plus the sanitizer warnings that produced it. */
export interface CanonicalRigSource {
  /** Sanitized SVG text; this exact string is hashed and optionally embedded. */
  canonicalSvg: string;
  warnings: Warning[];
}

/** A canonical source with its SHA-256 digest. */
export interface HashedRigSource extends CanonicalRigSource {
  /** Lowercase hexadecimal SHA-256 of `canonicalSvg`'s UTF-8 bytes. */
  sha256: string;
}

/**
 * Tiny structural view of the Web Crypto globals.
 *
 * The core package type-checks against `lib: ES2022` without DOM or Node types,
 * so the browser/Node globals are described locally instead of widening the
 * whole project's lib. Runtime support is still `globalThis.crypto`, which both
 * targets provide.
 */
interface SubtleCryptoLike {
  digest(algorithm: 'SHA-256', data: Uint8Array): Promise<ArrayBuffer>;
}

interface WebCryptoLike {
  subtle: SubtleCryptoLike;
}

interface TextEncoderLike {
  encode(input?: string): Uint8Array;
}

interface WebCryptoGlobals {
  crypto?: WebCryptoLike;
  TextEncoder?: new () => TextEncoderLike;
}

const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;

function webGlobals(): WebCryptoGlobals {
  return globalThis as unknown as WebCryptoGlobals;
}

function toHex(bytes: Uint8Array): string {
  let result = '';
  for (const byte of bytes) {
    result += byte.toString(16).padStart(2, '0');
  }
  return result;
}

function utf8Bytes(text: string): Uint8Array {
  const TextEncoderImpl = webGlobals().TextEncoder;
  if (TextEncoderImpl === undefined) {
    throw new Error(
      'Cannot hash the rig source: the runtime does not provide TextEncoder. Use a browser or Node.js 22+ environment.',
    );
  }
  return new TextEncoderImpl().encode(text);
}

function subtleCrypto(): SubtleCryptoLike {
  const crypto = webGlobals().crypto;
  if (crypto === undefined || crypto.subtle === undefined) {
    throw new Error(
      'Cannot hash the rig source: Web Crypto (globalThis.crypto.subtle) is unavailable. Use a browser or Node.js 22+ environment; no Node-only fallback is provided so the same code path runs everywhere.',
    );
  }
  return crypto.subtle;
}

/** True when `value` is a lowercase hexadecimal SHA-256 digest. */
export function isSha256Hex(value: string): boolean {
  return SHA256_HEX_PATTERN.test(value);
}

/**
 * SHA-256 of a string's UTF-8 bytes, lowercase hexadecimal.
 *
 * Asynchronous because Web Crypto is promise-based; the digest itself is
 * deterministic.
 */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await subtleCrypto().digest('SHA-256', utf8Bytes(text));
  return toHex(new Uint8Array(digest));
}

/** Produce the canonical source used for parsing, hashing, and embedding. */
export function canonicalRigSource(svgText: string, limits?: SvgLimits): CanonicalRigSource {
  const sanitized = sanitizeSvgText(svgText, limits);
  return { canonicalSvg: sanitized.svgText, warnings: sanitized.warnings };
}

/** SHA-256 of an already-canonical (sanitized) source string. */
export function hashCanonicalSource(canonicalSvg: string): Promise<string> {
  return sha256Hex(canonicalSvg);
}

/**
 * Sanitize a raw SVG and hash its canonical form.
 *
 * This is the entry point a runtime should use for a paired SVG: hashing the
 * raw text would report a false mismatch whenever sanitization changes it.
 */
export async function hashSvgSource(svgText: string, limits?: SvgLimits): Promise<HashedRigSource> {
  const canonical = canonicalRigSource(svgText, limits);
  return {
    canonicalSvg: canonical.canonicalSvg,
    warnings: canonical.warnings,
    sha256: await hashCanonicalSource(canonical.canonicalSvg),
  };
}
