import { snow, type SnowRutUniforms } from 'tinker-share/shaders/surfaces/snow'
import * as THREE from 'three'
import clamp from 'licia/clamp'
import { fbm, smoothstep } from 'tinker-share/lib/math'
import {
  BRICK_GRID,
  FIELD_BLOCKS,
  FIELD_SIZE,
  STEEL_GRID,
} from '../../constants'
import type { Battlefield } from '../../levels/battlefield'

export interface SnowMaps {
  map: THREE.Texture
  normalMap: THREE.Texture
}

const SNOW_MAP_URL = 'images/snow.jpg'
const SNOW_NORMAL_URL = 'images/snow_normal.jpg'
/** Subtexels per cell for an irregular shoreline. */
const MASK_SUB = 16
/**
 * How far noise can push the snow edge (cells).
 *
 * The value noise clusters around its mean, so the real excursion is a
 * fraction of this — it has to be generous or the bank keeps the cell
 * grid's straight segments.
 */
const EDGE_WARP = 0.46
/** Soft powder fringe width along the warped shore (cells). */
const EDGE_SOFT = 0.15
/** How far scattered powder flecks can fall past the bank (cells). */
const FLECK_SPILL = 0.42
/** Fillet radius for convex / concave snow-cell corners (cells). */
const CORNER_R = 0.4
/** How far snow may spill into a neighbouring brick/steel cell. */
const WALL_SPILL = 0.2
/** Extra coverage bias pushing the bank toward brick/steel. */
const WALL_PUSH = 0.18

/** Load packed snow albedo + normal (same pattern as the beach sand maps). */
export function createSnowMaps(): SnowMaps {
  const loader = new THREE.TextureLoader()

  const map = loader.load(SNOW_MAP_URL)
  map.colorSpace = THREE.SRGBColorSpace
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.anisotropy = 4

  const normalMap = loader.load(SNOW_NORMAL_URL)
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping
  normalMap.anisotropy = 4

  return { map, normalMap }
}

/** Subdivided field plane so albedo-driven displacement can lift soft drifts. */
export function createSnowGeometry(fieldSize = FIELD_SIZE) {
  const segments = FIELD_BLOCKS * 4
  const geometry = new THREE.PlaneGeometry(
    fieldSize,
    fieldSize,
    segments,
    segments,
  )
  geometry.rotateX(-Math.PI / 2)
  return geometry
}

/** Cells that contain any brick / steel — snow prefers to drift toward these. */
export function buildSnowWallCells(field: Battlefield) {
  const walls = new Uint8Array(FIELD_BLOCKS * FIELD_BLOCKS)
  for (let row = 0; row < FIELD_BLOCKS; row += 1) {
    for (let col = 0; col < FIELD_BLOCKS; col += 1) {
      let solid = false
      for (let r = 0; r < 4 && !solid; r += 1) {
        for (let c = 0; c < 4 && !solid; c += 1) {
          if (field.bricks[(row * 4 + r) * BRICK_GRID + (col * 4 + c)]) {
            solid = true
          }
        }
      }
      for (let r = 0; r < 2 && !solid; r += 1) {
        for (let c = 0; c < 2 && !solid; c += 1) {
          if (field.steels[(row * 2 + r) * STEEL_GRID + (col * 2 + c)]) {
            solid = true
          }
        }
      }
      if (solid) walls[row * FIELD_BLOCKS + col] = 1
    }
  }
  return walls
}

/**
 * Snow coverage like a drift bank: irregular powder fringe on open deck,
 * light soft spill against brick/steel, hard rim on the outer field border.
 */
export function createSnowMaskTexture(
  snows: Uint8Array,
  walls: Uint8Array = new Uint8Array(FIELD_BLOCKS * FIELD_BLOCKS),
) {
  const n = FIELD_BLOCKS
  const size = n * MASK_SUB
  const data = new Uint8Array(size * size * 4)

  const isSnow = (col: number, row: number) => {
    if (col < 0 || row < 0 || col >= n || row >= n) return false
    return !!snows[row * n + col]
  }
  const isWall = (col: number, row: number) => {
    if (col < 0 || row < 0 || col >= n || row >= n) return false
    return !!walls[row * n + col]
  }
  /** Soft-bank neighbour inside the field (not snow). Out of bounds = outer wall. */
  const isOpen = (col: number, row: number) => {
    if (col < 0 || row < 0 || col >= n || row >= n) return false
    return !isSnow(col, row)
  }

  /**
   * Approximate SDF in cell units (+ inside snow, − outside).
   * Orthogonal banks use edge distance; free convex corners get a fillet;
   * true concave corners (2×2 with three snows) get a matching fill.
   * Kitty-corner snow pairs stay separate — no diagonal bridge.
   */
  const sdfAt = (px: number, py: number) => {
    const col = Math.floor(px / MASK_SUB)
    const row = Math.floor(py / MASK_SUB)
    const lu = (px + 0.5) / MASK_SUB - col
    const lv = (py + 0.5) / MASK_SUB - row
    const openL = isOpen(col - 1, row)
    const openR = isOpen(col + 1, row)
    const openT = isOpen(col, row - 1)
    const openB = isOpen(col, row + 1)
    const snowL = isSnow(col - 1, row)
    const snowR = isSnow(col + 1, row)
    const snowT = isSnow(col, row - 1)
    const snowB = isSnow(col, row + 1)
    const snowLT = isSnow(col - 1, row - 1)
    const snowRT = isSnow(col + 1, row - 1)
    const snowLB = isSnow(col - 1, row + 1)
    const snowRB = isSnow(col + 1, row + 1)
    const r = CORNER_R

    /**
     * Carve a free convex corner. Skip when the diagonal neighbour is snow —
     * that pair only touches at a point; bridging/cutting both looks wrong.
     */
    const outerFillet = (
      ex: number,
      ey: number,
      ox: boolean,
      oy: boolean,
      diagSnow: boolean,
    ) => {
      if (!ox || !oy || diagSnow || ex >= r || ey >= r) return Infinity
      return r - Math.hypot(r - ex, r - ey)
    }

    /**
     * Fill a real concave corner (orthogonal snow + their shared diagonal).
     * Two ortho snows alone are only kitty-corner — do not bridge them.
     */
    const innerFillet = (
      ex: number,
      ey: number,
      sx: boolean,
      sy: boolean,
      diagSnow: boolean,
    ) => {
      if (!sx || !sy || !diagSnow) return -Infinity
      return r - Math.hypot(ex, ey)
    }

    /**
     * Round the corner of an open pocket framed by two orthogonal snow cells
     * with an open diagonal.
     *
     * Without it the pocket keeps a hard 90° corner and reads as a
     * rectangle punched out of the snow bank.
     */
    const pocketCut = (
      ex: number,
      ey: number,
      sx: boolean,
      sy: boolean,
      diagSnow: boolean,
    ) => {
      if (!sx || !sy || diagSnow) return 0
      return Math.max(0, r - Math.hypot(ex, ey))
    }

    if (isSnow(col, row)) {
      let dist = 1
      if (openL) dist = Math.min(dist, lu)
      if (openR) dist = Math.min(dist, 1 - lu)
      if (openT) dist = Math.min(dist, lv)
      if (openB) dist = Math.min(dist, 1 - lv)
      dist = Math.min(
        dist,
        outerFillet(lu, lv, openL, openT, snowLT),
        outerFillet(1 - lu, lv, openR, openT, snowRT),
        outerFillet(lu, 1 - lv, openL, openB, snowLB),
        outerFillet(1 - lu, 1 - lv, openR, openB, snowRB),
      )
      // Concave corner from inside: 2×2 with this cell + two orthos, hole diagonal.
      if (!snowLT && !openL && !openT) {
        dist = Math.min(dist, Math.hypot(lu, lv))
      }
      if (!snowRT && !openR && !openT) {
        dist = Math.min(dist, Math.hypot(1 - lu, lv))
      }
      if (!snowLB && !openL && !openB) {
        dist = Math.min(dist, Math.hypot(lu, 1 - lv))
      }
      if (!snowRB && !openR && !openB) {
        dist = Math.min(dist, Math.hypot(1 - lu, 1 - lv))
      }
      return dist
    }

    // Outside: only orthogonal snow edges (no diagonal hypot bridges).
    let outside = 1
    if (snowL) outside = Math.min(outside, lu)
    if (snowR) outside = Math.min(outside, 1 - lu)
    if (snowT) outside = Math.min(outside, lv)
    if (snowB) outside = Math.min(outside, 1 - lv)

    let signed = outside >= 1 ? -1 : -outside
    signed = Math.max(
      signed,
      innerFillet(lu, lv, snowL, snowT, snowLT),
      innerFillet(1 - lu, lv, snowR, snowT, snowRT),
      innerFillet(lu, 1 - lv, snowL, snowB, snowLB),
      innerFillet(1 - lu, 1 - lv, snowR, snowB, snowRB),
    )
    // Round the pocket corners so a gap between two diagonal snow cells
    // never shows up as a hard rectangle.
    signed -= Math.max(
      pocketCut(lu, lv, snowL, snowT, snowLT),
      pocketCut(1 - lu, lv, snowR, snowT, snowRT),
      pocketCut(lu, 1 - lv, snowL, snowB, snowLB),
      pocketCut(1 - lu, 1 - lv, snowR, snowB, snowRB),
    )
    return signed
  }

  /** Light bias toward brick/steel — just enough to kiss the shared edge. */
  const wallBias = (col: number, row: number, lu: number, lv: number) => {
    let push = 0
    if (isSnow(col, row)) {
      if (isWall(col - 1, row)) push += smoothstep(0.4, 0, lu) * WALL_PUSH
      if (isWall(col + 1, row)) push += smoothstep(0.4, 0, 1 - lu) * WALL_PUSH
      if (isWall(col, row - 1)) push += smoothstep(0.4, 0, lv) * WALL_PUSH
      if (isWall(col, row + 1)) push += smoothstep(0.4, 0, 1 - lv) * WALL_PUSH
      return push
    }
    // Inside a wall cell next to snow — shallow soft spill only.
    if (!isWall(col, row)) return 0
    let near = 0
    if (isSnow(col - 1, row)) near = Math.max(near, smoothstep(0.35, 0, lu))
    if (isSnow(col + 1, row)) near = Math.max(near, smoothstep(0.35, 0, 1 - lu))
    if (isSnow(col, row - 1)) near = Math.max(near, smoothstep(0.35, 0, lv))
    if (isSnow(col, row + 1)) near = Math.max(near, smoothstep(0.35, 0, 1 - lv))
    return near * WALL_SPILL
  }

  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      const col = Math.floor(px / MASK_SUB)
      const row = Math.floor(py / MASK_SUB)
      const lu = (px + 0.5) / MASK_SUB - col
      const lv = (py + 0.5) / MASK_SUB - row
      const p = (py * size + px) * 4

      const u = (px + 0.5) / size
      const v = (py + 0.5) / size
      const sdf = sdfAt(px, py)
      const openBank =
        isSnow(col, row) &&
        (isOpen(col - 1, row) ||
          isOpen(col + 1, row) ||
          isOpen(col, row - 1) ||
          isOpen(col, row + 1))
      const againstWall =
        isWall(col, row) ||
        (isSnow(col, row) &&
          (isWall(col - 1, row) ||
            isWall(col + 1, row) ||
            isWall(col, row - 1) ||
            isWall(col, row + 1)))
      const warpAmp =
        againstWall || openBank || (!isSnow(col, row) && sdf > -1) ? 1 : 0.12
      // Multi-scale shoreline noise.
      //
      // The SDF itself is built per cell, so its banks follow the grid and
      // read as a staircase of right angles. The mid and fine bands have to
      // carry real amplitude — otherwise the bank keeps the grid's straight
      // segments and the edge shows up as a rectangle.
      const warp =
        ((fbm(u * 11, v * 11, 71, 3, 11) - 0.5) * 0.6 +
          (fbm(u * 23, v * 23, 72, 2, 23) - 0.5) * 1.5 +
          (fbm(u * 47, v * 47, 73, 2, 47) - 0.5) * 1.2 +
          (fbm(u * 97, v * 97, 76, 1, 97) - 0.5) * 0.7) *
        EDGE_WARP *
        warpAmp
      const shore = sdf + warp + wallBias(col, row, lu, lv)

      // Local softness — some banks stay crisp, open stretches fluff out.
      const softN = fbm(u * 9, v * 9, 70, 3, 9)
      const soft =
        EDGE_SOFT *
        (againstWall ? 0.7 : 0.85 + softN * 0.55) *
        (openBank || (!isSnow(col, row) && sdf > -1) ? 1 : 0.75)
      let cov = smoothstep(-soft * 0.35, soft, shore)

      // Scattered powder past the bank — snow that blew / fell outside.
      if (shore < 0 && shore > -FLECK_SPILL) {
        const fleck = fbm(u * 90, v * 90, 74, 2, 90)
        const fleck2 = fbm(u * 140, v * 140, 75, 2, 140)
        const band = smoothstep(-FLECK_SPILL, -soft * 0.15, shore)
        if (fleck > 0.56) {
          cov = Math.max(cov, (fleck - 0.56) * 2.1 * band * 0.85)
        }
        if (fleck2 > 0.68) {
          cov = Math.max(cov, (fleck2 - 0.68) * 2.4 * band * 0.55)
        }
      }

      const byte = Math.round(clamp(cov, 0, 1) * 255)
      data[p] = byte
      data[p + 1] = byte
      data[p + 2] = byte
      data[p + 3] = 255
    }
  }

  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  // No mipmaps — coverage mips smear the shoreline into a soft fog.
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearFilter
  texture.wrapS = THREE.ClampToEdgeWrapping
  texture.wrapT = THREE.ClampToEdgeWrapping
  texture.generateMipmaps = false
  texture.needsUpdate = true
  texture.colorSpace = THREE.NoColorSpace
  texture.flipY = false
  return texture
}

export function createSnowMaterial(
  maps: SnowMaps,
  snowMask: THREE.Texture,
  fieldSize = FIELD_SIZE,
  rutUniforms?: SnowRutUniforms,
) {
  const material = new THREE.MeshStandardMaterial({
    map: maps.map,
    normalMap: maps.normalMap,
    // Stronger than sand — snow drifts need to read from a top-down camera.
    normalScale: new THREE.Vector2(2.2, 2.2),
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0,
    transparent: true,
    depthWrite: true,
  })

  const uniforms = {
    uSnowMask: { value: snowMask },
    uMaskScale: { value: 1 / fieldSize },
    // Slightly larger features so dunes span a cell clearly.
    uSnowUvScale: { value: 0.38 },
    uSnowDisplace: { value: 0.11 },
  }

  snow.apply(material, uniforms, rutUniforms)
  return material
}
