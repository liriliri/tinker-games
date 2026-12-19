/**
 * FORMULA GP — team liveries, body surface maps, numbers and decals.
 *
 * A livery is a 2048x1024 canvas painted in BODY-UV SPACE, used as the `map`
 * of the paint material. u runs nose (0) to rear crash structure (1); v runs
 * circumferentially: 0.00 right flank, 0.25 top, 0.50 left flank, 0.75 floor.
 *
 * TWO TRAPS:
 *  1. v is a fraction of the SECTION PERIMETER, which runs from ~0.2 m at the
 *     nose to ~1.9 m at the sidepods, so a band of constant dv is nine times
 *     wider mid-car than at the tail.
 *  2. THE RIGHT FLANK IS ROTATED 180 deg, NOT MIRRORED: v is the ring angle
 *     measured UP from +X (so canvas Y runs the other way) and an observer on
 *     the right sees the nose on their right (so u runs right-to-left). Two
 *     flips = a 180 deg rotation, so `face: 'right'` draws with scale(-1, -1).
 *     `face: 'left'` is drawn as-is; `face: 'top'` is rotated -90 deg.
 *
 * This module also bakes the SHARED body surface maps every team uses:
 * panel-line normals, an ORM with cavity AO plus dust/rubber pickup in
 * roughness, and a clearcoat map with swirl scratches and fingerprints.
 */

export { bodyU } from './liveryConstants'
export { buildLiveryTexture } from './liveryTexture'
export { bodySurfaceMaps } from './liverySurface'
export { HELMET_UV_SPARE } from './liveryHelmet'
export { createHelmetMaterial } from './liveryHelmet'
export { haloProfile } from './liveryHelmet'
export { haloCurve } from './liveryHelmet'
export { sweepUpLocked } from './liveryHelmet'
export { buildTeamDecals } from './liveryDecals'
export { type TeamDecalMaterials } from './liveryDecals'
export type {
  CarEntry,
  Driver,
  GridEntry,
  LiveryPainter,
  Team,
  TeamStyle,
  TeamTone,
} from './types'
