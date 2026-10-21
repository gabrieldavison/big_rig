# Phase 2 locality visual review (feature 004, task 05)

Date: 2026-10-21. Environment: Apple M1 Pro, macOS Darwin 27.0.0, Node 24.18.0,
npm 11.16.0, Chromium from Playwright 1.64.1. Evidence is headless and
environment-specific.

## Review pose

Fixture `fixtures/ink-gesture.svg`, default outer cage (357 vertices / 455 triangles,
`targetEdgeLength 3.0`, resolved radius **12 units**, band inner **7.8 units**).

- Torso fixed at `(38.359, 36.482)`.
- Right Hand movable at `(62.333, 4.333)`, posed to `(57.333, 7.833)`.
- Left Leg movable at `(30.391, 55.758)`, posed to `(27.891, 60.758)`.

The "before" image is the same pose with ARAP influence unrestricted
(`influenceRadius: 1e9`), which is the pre-locality global behaviour. The "after"
image is the default region-restricted ARAP pose. Both are rendered in the local
export viewport so framing is identical. Both solves use the current default
**64-iteration** budget and requested tolerance `1e-6` (the local solve applies
the documented 0.0095-unit region floor).

| Record | File |
| --- | --- |
| Before: global ARAP | [assets/phase2-arap-global.png](assets/phase2-arap-global.png) |
| After: local ARAP | [assets/phase2-arap-local.png](assets/phase2-arap-local.png) |
| Local vs global diff | [assets/phase2-arap-local-vs-global-diff.png](assets/phase2-arap-local-vs-global-diff.png) |
| Local vs source diff | [assets/phase2-arap-local-vs-source-diff.png](assets/phase2-arap-local-vs-source-diff.png) |
| Raw metrics | [assets/phase2-metrics.json](assets/phase2-metrics.json) |

The local/source diff is grey over the torso and far limbs and red only around
the posed right hand and left leg; the global/source comparison moves the whole
drawing. In the local/global diff the far side is a large red region, i.e. the
global solve moved it and the local solve did not. The raster assets were
re-rendered at the current 64-iteration defaults for this gate.

## Measured record

| Measurement | Result |
| --- | --- |
| Review-pose region (free / band / frozen) | **71 / 33 / 256** of 360 posed-mesh vertices |
| One-pin 20-unit drag region (free / band / frozen) | **41 / 5 / 311** of 357 rest-mesh vertices |
| ARAP far field (>40 units), one-pin 20-unit drag | **12.48% → 0.00%** mean displacement; all 208 far vertices bitwise at rest |
| Frozen-vertex mismatches (beyond radius) | **0** |
| Max band-boundary edge jump | **4.6807 units** against the documented bound **6** |
| MLS far field (>40 units), one-pin 20-unit drag | **48.12%** (global; deliberately unchanged) |
| MLS far field (>40 units), review-pose union | **24.00%** over 21 far vertices |
| Source vs local raster diff (480 × 700) | **5,130 / 336,000 pixels (1.5268%)**, confined to the two posed limbs |
| Global vs local raster diff (480 × 700) | **32,729 / 336,000 pixels (9.7408%)** |
| Ink pixels (source → local) | **41,255 → 40,674** (−1.41%; no path lost, local stroke compression only) |
| Default-policy fallbacks | **0 commits** and **0 of 10** sampled full-solve fractions; 8 of 10 contain finite inversions kept under `warn` |

### Per-path movement in the review pose

Maximum sampled-path-point displacement, local vs global ARAP; bounding boxes
are root viewBox units.

| Path | Bounding box `(minX, minY, maxX, maxY)` | Local max | Global max |
| --- | --- | ---: | ---: |
| 0 (main drawing) | `13.74, 0.78, 66.23, 78.86` | 7.3087 | 6.0505 |
| 1 | `32.30, 55.51, 32.96, 55.95` | 2.2243 | 4.1314 |
| 2 | `19.50, 53.77, 19.69, 53.92` | 0.0918 | 2.8472 |
| 3 | `30.69, 61.42, 31.65, 62.06` | 0.2850 | 3.7704 |
| 4 | `37.07, 32.61, 37.44, 33.49` | 0.0000 | 2.1371 |
| 5 | `30.12, 29.88, 31.39, 31.34` | 0.0000 | 2.7368 |
| 6 | `31.56, 32.16, 32.18, 32.44` | 0.0000 | 2.6477 |
| 7 | `24.89, 38.38, 25.23, 38.99` | 0.0000 | 2.6811 |

Paths 4–7 are independent marks far from both posed pins: they move 2.14–2.74
units under global ARAP and are bitwise at rest under the local solve. Paths 1–3
are small marks inside the left leg's 12-unit influence ball (roughly 2.2–11
units from that pin rest position), so their 0.09–2.22-unit movement is the
intended local deformation of the posed leg neighbourhood rather than a
far-side/cross-piece leak. Path 0 contains both posed limbs, so its larger
7.31-unit local maximum is the folded local neighbourhood, not far-field
leakage; the far independent marks above stay at rest.

## Phase 3 decision

**Skip tasks 06/07; proceed to task 08.** With the ARAP region and band in
place, every vertex beyond the posed pins' radius is bitwise at rest, the
>40-unit far field is exactly zero, and the independent far marks (paths 4–7)
do not move in the review pose. The only other source paths that move are
inside the posed left leg's local radius and move by small amounts consistent
with deforming that neighbourhood. The visual record shows no far-side movement,
no crease above the documented band bound, and no lost path/ink coverage.
Per-path ownership is therefore not required by phase 2 evidence. If strict
freezing of adjacent disconnected specks becomes a product requirement, 06/07
would need to be revisited; this review does not start them.

Compact-support MLS was evaluated and rejected (D8) before this review; the
committed ink/MLS demo pose and posed SVG remain unchanged byte-for-byte. MLS
stays the smooth global fallback/selection and its far field remains global
(48.12% one-pin / 24.00% review-pose union) as a documented limitation.
