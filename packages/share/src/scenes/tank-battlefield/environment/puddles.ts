import {
  MAX_TANK_RIPPLES,
  MAX_TRACK_MARKS,
  TRACK_MARK_LIFE,
  SNOW_TRACK_MARK_LIFE,
  type WetUniforms,
} from '../../../shaders/surfaces/wetConcrete.tsl'
import {
  MAX_SNOW_RUTS,
  type SnowRutUniforms,
} from '../../../shaders/surfaces/snow.tsl'
import * as THREE from 'three'
import clamp from 'licia/clamp'
import { m46 } from '../../../models/vehicles/tank/m46'

const HULL_LENGTH = 0.76
const TRACK_HALF_WIDTH_REF = m46.trackHalfWidth(HULL_LENGTH)

import type { MaskData } from '../../../textures/types'

export interface BakedWetMask {
  result: MaskData
  dispose: () => void
}

const SNOW_RUT_LIFE = 2.4
/** After leaving water, keep stamping for this long (shared birth time). */
const TRACK_MARK_SPAWN_WINDOW = 0.75
/** Snow exit trail — shorter than wet watermarks. */
const SNOW_TRACK_MARK_SPAWN_WINDOW = 0.32

/**
 * High-res river punch mask (sub×sub texels per cell) so the deck can
 * overhang the channel rim instead of cutting flush with the cell edge.
 */
function createRiverMaskTexture(blocks: number, sub = 8) {
  const size = blocks * sub
  const data = new Uint8Array(size * size * 4)
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  texture.magFilter = THREE.NearestFilter
  texture.minFilter = THREE.NearestFilter
  texture.wrapS = THREE.ClampToEdgeWrapping
  texture.wrapT = THREE.ClampToEdgeWrapping
  texture.flipY = false
  texture.needsUpdate = true
  texture.colorSpace = THREE.NoColorSpace
  return { texture, data, blocks, sub, size }
}

export interface WetGroundSystem {
  uniforms: WetUniforms
  /** Shared with the snow sheet — twin sunk tread ruts while driving on snow. */
  snowRutUniforms: SnowRutUniforms
  hideMeshes: THREE.Object3D[]
  /** Rebuild puddle layout (call on each stage / game start). */
  reshuffle: () => void
  /** Mark arena cells that should open into the river channel. */
  setRiverCells: (rivers: ArrayLike<boolean | number>) => void
  /** Track the stage's snow cells (dry sheet on top, tread logic). */
  setSnowCells: (snows: ArrayLike<boolean | number>) => void
  /** Bind the stage's snow coverage so wet ground fades under the drift. */
  setSnowMask: (mask: THREE.Texture | null) => void
  /** Call each frame a tank moves — wet wakes + exit tread prints (puddle/snow). */
  notifyTankMotion: (
    tankId: number,
    worldX: number,
    worldZ: number,
    timeSec: number,
    /** Yaw in radians (same as tank group.rotation.y). */
    yaw: number,
    /** Tread centreline half-width in world units. */
    trackHalfWidth?: number,
  ) => void
  clearTank: (tankId: number) => void
  update: (timeSec: number) => void
  dispose: () => void
}

/**
 * Wet mask covers the playfield once (world XZ ∈ [-half, half] → UV 0..1).
 * Only the arena slab should use the wet shader — apron outside steel stays dry.
 */
export function createWetGroundSystem(
  fieldSize: number,
  initialMask: BakedWetMask,
  bakeWetMask?: () => Promise<BakedWetMask>,
): WetGroundSystem {
  let maskBundle = initialMask
  let revision = 0
  // Map field world XZ so ±halfField → UV 0..1.
  const maskScale = 1 / fieldSize
  const ripples = Array.from(
    { length: MAX_TANK_RIPPLES },
    () => new THREE.Vector4(0, 0, -10, 0),
  )
  const trackMarks = Array.from(
    { length: MAX_TRACK_MARKS },
    () => new THREE.Vector4(0, 0, -10, 0),
  )
  const trackMarkDir = Array.from(
    { length: MAX_TRACK_MARKS },
    () => new THREE.Vector4(0, 1, 0, 0),
  )
  const snowRuts = Array.from(
    { length: MAX_SNOW_RUTS },
    () => new THREE.Vector4(0, 0, -10, 0),
  )
  const snowRutDir = Array.from(
    { length: MAX_SNOW_RUTS },
    () => new THREE.Vector4(0, 1, 0, 1),
  )
  const riverMask = createRiverMaskTexture(Math.round(fieldSize))
  const uniforms: WetUniforms = {
    uTime: { value: 0 },
    uWetG: { value: 1 },
    uMask: { value: maskBundle.result.texture },
    uMaskScale: { value: maskScale },
    uRiverMask: { value: riverMask.texture },
    uRiverCut: { value: 0 },
    uSnowMask: { value: null },
    uSnowCover: { value: 0 },
    uRipples: { value: ripples },
    uTrackMarks: { value: trackMarks },
    uTrackMarkDir: { value: trackMarkDir },
  }
  const snowRutUniforms: SnowRutUniforms = {
    uTime: uniforms.uTime,
    uSnowRuts: { value: snowRuts },
    uSnowRutDir: { value: snowRutDir },
    uSnowRutLife: { value: SNOW_RUT_LIFE },
  }

  let rippleWrite = 0
  let markWrite = 0
  let snowRutWrite = 0
  /** Latest snow layout — reapplied after every puddle reshuffle. */
  let snowCells: ArrayLike<boolean | number> | null = null
  const lastTank = new Map<
    number,
    {
      x: number
      z: number
      lastRipple: number
      lastMark: number
      lastSnowRut: number
      wetCarry: number
      /** Shared birth time for one exit trail so it fades as a whole. */
      exitBatchTime: number
      /** Same exit-trail idea after leaving snow onto dry concrete. */
      snowCarry: number
      snowExitBatchTime: number
    }
  >()

  const sampleHeight = (worldX: number, worldZ: number) => {
    const { data: maskData, size: maskSize } = maskBundle.result
    let u = worldX * maskScale + 0.5
    let v = worldZ * maskScale + 0.5
    u = ((u % 1) + 1) % 1
    v = ((v % 1) + 1) % 1
    const x = u * maskSize
    const y = v * maskSize
    const x0 = Math.floor(x) % maskSize
    const y0 = Math.floor(y) % maskSize
    const x1 = (x0 + 1) % maskSize
    const y1 = (y0 + 1) % maskSize
    const fx = x - Math.floor(x)
    const fy = y - Math.floor(y)
    const a = maskData[(y0 * maskSize + x0) * 4] / 255
    const b = maskData[(y0 * maskSize + x1) * 4] / 255
    const c = maskData[(y1 * maskSize + x0) * 4] / 255
    const d = maskData[(y1 * maskSize + x1) * 4] / 255
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy
  }

  /** Arena cell under world XZ (matches scene cellToWorld / tank centres). */
  const sampleSnow = (worldX: number, worldZ: number) => {
    if (!snowCells) return false
    const blocks = Math.round(fieldSize)
    const col = Math.floor(worldX + fieldSize * 0.5)
    const row = Math.floor(worldZ + fieldSize * 0.5)
    if (col < 0 || row < 0 || col >= blocks || row >= blocks) return false
    return !!snowCells[row * blocks + col]
  }

  /** Approximate shader puddle amount from height (low height = wet). */
  const samplePuddle = (worldX: number, worldZ: number) => {
    // Snow is dry on top of the sheet — the basin under it stays a stain,
    // but tanks must not splash in it or leave a wet trail over the powder.
    if (sampleSnow(worldX, worldZ)) return 0
    const h = sampleHeight(worldX, worldZ)
    // Matches shader: basin when h is low; puddle core roughly h < 0.4.
    return clamp((0.48 - h) / 0.28, 0, 1)
  }

  const stampExitTreads = (
    worldX: number,
    worldZ: number,
    ox: number,
    oz: number,
    birth: number,
    fwdX: number,
    fwdZ: number,
    asSnow: boolean,
    printScale: number,
  ) => {
    spawnTrackMark(
      worldX - ox,
      worldZ - oz,
      birth,
      1,
      fwdX,
      fwdZ,
      asSnow,
      printScale,
    )
    spawnTrackMark(
      worldX + ox,
      worldZ + oz,
      birth,
      1,
      fwdX,
      fwdZ,
      asSnow,
      printScale,
    )
  }

  const spawnRipple = (
    x: number,
    z: number,
    timeSec: number,
    strength: number,
  ) => {
    ripples[rippleWrite].set(x, z, timeSec, strength)
    rippleWrite = (rippleWrite + 1) % MAX_TANK_RIPPLES
  }

  const spawnTrackMark = (
    x: number,
    z: number,
    timeSec: number,
    strength: number,
    fwdX: number,
    fwdZ: number,
    asSnow = false,
    printScale = 1,
  ) => {
    trackMarks[markWrite].set(x, z, timeSec, strength)
    trackMarkDir[markWrite].set(fwdX, fwdZ, asSnow ? 1 : 0, printScale)
    markWrite = (markWrite + 1) % MAX_TRACK_MARKS
  }

  const spawnSnowRut = (
    x: number,
    z: number,
    timeSec: number,
    strength: number,
    fwdX: number,
    fwdZ: number,
    printScale: number,
  ) => {
    snowRuts[snowRutWrite].set(x, z, timeSec, strength)
    snowRutDir[snowRutWrite].set(fwdX, fwdZ, 0, printScale)
    snowRutWrite = (snowRutWrite + 1) % MAX_SNOW_RUTS
  }

  const clearMarks = () => {
    for (let i = 0; i < MAX_TANK_RIPPLES; i += 1) ripples[i].w = 0
    for (let i = 0; i < MAX_TRACK_MARKS; i += 1) trackMarks[i].w = 0
    for (let i = 0; i < MAX_SNOW_RUTS; i += 1) snowRuts[i].w = 0
    lastTank.clear()
  }

  return {
    uniforms,
    snowRutUniforms,
    hideMeshes: [],
    reshuffle() {
      clearMarks()
      if (!bakeWetMask) return
      const requested = ++revision
      void bakeWetMask()
        .then((baked) => {
          if (requested !== revision) {
            baked.dispose()
            return
          }
          maskBundle.dispose()
          maskBundle = baked
          uniforms.uMask.value = baked.result.texture
        })
        .catch((error) => console.warn('Wet ground texture failed', error))
    },
    setSnowCells(snows) {
      snowCells = snows
    },
    setSnowMask(mask) {
      uniforms.uSnowMask.value = mask
      uniforms.uSnowCover.value = mask ? 1 : 0
    },
    setRiverCells(rivers) {
      const n = riverMask.blocks
      const sub = riverMask.sub
      const size = riverMask.size
      const data = riverMask.data
      data.fill(0)
      // Thin deck lip for iron-rail feet (~6% of a cell).
      const inset = Math.max(1, Math.round(sub * 0.06))
      const isRiver = (col: number, row: number) => {
        if (col < 0 || row < 0 || col >= n || row >= n) return false
        return !!rivers[row * n + col]
      }
      let any = 0
      for (let row = 0; row < n; row += 1) {
        for (let col = 0; col < n; col += 1) {
          if (!isRiver(col, row)) continue
          any = 1
          const iL = isRiver(col - 1, row) ? 0 : inset
          const iR = isRiver(col + 1, row) ? 0 : inset
          const iT = isRiver(col, row - 1) ? 0 : inset
          const iB = isRiver(col, row + 1) ? 0 : inset
          for (let sy = iT; sy < sub - iB; sy += 1) {
            for (let sx = iL; sx < sub - iR; sx += 1) {
              const px = col * sub + sx
              const py = row * sub + sy
              const p = (py * size + px) * 4
              data[p] = 255
              data[p + 1] = 255
              data[p + 2] = 255
              data[p + 3] = 255
            }
          }
        }
      }
      riverMask.texture.needsUpdate = true
      uniforms.uRiverCut.value = any
    },
    notifyTankMotion(
      tankId,
      worldX,
      worldZ,
      timeSec,
      yaw,
      trackHalfWidth = TRACK_HALF_WIDTH_REF,
    ) {
      let prev = lastTank.get(tankId)
      if (!prev) {
        lastTank.set(tankId, {
          x: worldX,
          z: worldZ,
          lastRipple: -1,
          lastMark: -1,
          lastSnowRut: -1,
          wetCarry: 0,
          exitBatchTime: -1,
          snowCarry: 0,
          snowExitBatchTime: -1,
        })
        return
      }
      const dist = Math.hypot(worldX - prev.x, worldZ - prev.z)
      prev.x = worldX
      prev.z = worldZ

      const puddle = samplePuddle(worldX, worldZ)
      if (puddle > 0.35) {
        prev.wetCarry = 1
        prev.exitBatchTime = -1
      }
      const onSnow = sampleSnow(worldX, worldZ)
      if (onSnow) {
        prev.snowCarry = 1
        prev.snowExitBatchTime = -1
      }

      if (dist < 0.02) return

      const c = Math.cos(yaw)
      const s = Math.sin(yaw)
      const half = trackHalfWidth
      const printScale = half / TRACK_HALF_WIDTH_REF
      // Local ±X treads → world XZ.
      const ox = half * c
      const oz = -half * s
      // Local +Z forward → world XZ.
      const fwdX = s
      const fwdZ = c

      // Deep water: twin tread wake ripples.
      if (puddle > 0.35 && timeSec - prev.lastRipple >= 0.055) {
        const strength = Math.min(1.15, 0.65 + dist * 4.2)
        spawnRipple(worldX - ox, worldZ - oz, timeSec, strength)
        spawnRipple(worldX + ox, worldZ + oz, timeSec, strength)
        prev.lastRipple = timeSec
      }

      // On snow: twin sunk tread ruts in the powder sheet.
      if (onSnow && timeSec - prev.lastSnowRut >= 0.05) {
        const strength = Math.min(1.0, 0.55 + dist * 3.5)
        spawnSnowRut(
          worldX - ox,
          worldZ - oz,
          timeSec,
          strength,
          fwdX,
          fwdZ,
          printScale,
        )
        spawnSnowRut(
          worldX + ox,
          worldZ + oz,
          timeSec,
          strength,
          fwdX,
          fwdZ,
          printScale,
        )
        prev.lastSnowRut = timeSec
      }

      // Exit trail: stamp briefly with one shared birth time → fades as a whole.
      if (prev.wetCarry > 0 && puddle < 0.5) {
        if (prev.exitBatchTime < 0) prev.exitBatchTime = timeSec
        const age = timeSec - prev.exitBatchTime
        if (age <= TRACK_MARK_SPAWN_WINDOW && timeSec - prev.lastMark >= 0.06) {
          stampExitTreads(
            worldX,
            worldZ,
            ox,
            oz,
            prev.exitBatchTime,
            fwdX,
            fwdZ,
            false,
            printScale,
          )
          prev.lastMark = timeSec
        }
        if (age > TRACK_MARK_SPAWN_WINDOW) prev.wetCarry = 0
      }

      // Snow → dry deck: twin white powder tread creases (short trail).
      if (prev.snowCarry > 0 && !onSnow) {
        if (prev.snowExitBatchTime < 0) prev.snowExitBatchTime = timeSec
        const age = timeSec - prev.snowExitBatchTime
        if (
          age <= SNOW_TRACK_MARK_SPAWN_WINDOW &&
          timeSec - prev.lastMark >= 0.06
        ) {
          stampExitTreads(
            worldX,
            worldZ,
            ox,
            oz,
            prev.snowExitBatchTime,
            fwdX,
            fwdZ,
            true,
            printScale,
          )
          prev.lastMark = timeSec
        }
        if (age > SNOW_TRACK_MARK_SPAWN_WINDOW) prev.snowCarry = 0
      }
    },
    clearTank(tankId) {
      lastTank.delete(tankId)
    },
    update(timeSec) {
      uniforms.uTime.value = timeSec
      for (let i = 0; i < MAX_TANK_RIPPLES; i += 1) {
        if (ripples[i].w > 0 && timeSec - ripples[i].z > 1.4) {
          ripples[i].w = 0
        }
      }
      for (let i = 0; i < MAX_TRACK_MARKS; i += 1) {
        if (trackMarks[i].w <= 0) continue
        const life =
          trackMarkDir[i].z > 0.5 ? SNOW_TRACK_MARK_LIFE : TRACK_MARK_LIFE
        if (timeSec - trackMarks[i].z > life) trackMarks[i].w = 0
      }
      for (let i = 0; i < MAX_SNOW_RUTS; i += 1) {
        if (snowRuts[i].w > 0 && timeSec - snowRuts[i].z > SNOW_RUT_LIFE) {
          snowRuts[i].w = 0
        }
      }
    },
    dispose() {
      revision++
      maskBundle.dispose()
      riverMask.texture.dispose()
    },
  }
}
