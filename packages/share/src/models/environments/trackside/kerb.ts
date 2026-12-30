import * as THREE from 'three'
import { assets, tiledMaps } from '../../../lib/models/assets'
import {
  appendGridIndices,
  ribbonGeometry,
  type RibbonBuffer,
} from '../../../lib/models/ribbon'
import { concrete } from '../../../textures/road/concrete'
import { turf } from '../../../textures/terrain/turf'
import { hashSeed, makeRng } from '../../../lib/textures/noise'
import {
  kerbStripe,
  KERB_PITCH,
  trackKerbs,
  negativeKerb,
} from '../../../textures/road/kerbStripe'
import { mapsToMaterial } from '../../../lib/textures/surface'
import { clamp, lerp, smoothstep } from '../../../lib/math'
import { createInstance, defineModel } from '../../defineModel'
import models from './models'

interface RibbonProfilePoint {
  lat: number
  h: number
  v: number
}

type KerbProfilePoint =
  | { lat: number; h: number; v: number; tint: number; skirt?: undefined }
  | { lat: number; skirt: number; v: number; tint: number; h?: undefined }

interface KerbSample {
  position: THREE.Vector3
  right: THREE.Vector3
  width: number
  racing: number
}

interface KerbPath<T extends KerbSample> {
  detail: 'low' | 'high'
  edge: number
  sampleAt(distance: number): T
  crossSlope(sample: T, lateral: number): number
  droopAt(lateral: number): number
  seed: string
}

/** Append runs to shared buffers so a path emits at most one mesh per surface. */
export function createKerbBuilder<T extends KerbSample>(path: KerbPath<T>) {
  const rng = makeRng(hashSeed(path.seed))
  const { sampleAt, crossSlope, droopAt, detail } = path
  const painted: RibbonBuffer = { pos: [], uv: [], col: [], idx: [], base: 0 }
  const sausage: RibbonBuffer = { pos: [], uv: [], col: [], idx: [], base: 0 }
  const negative: RibbonBuffer = {
    pos: [],
    uv: [],
    col: [],
    idx: [],
    base: 0,
  }
  const astro: RibbonBuffer = { pos: [], uv: [], col: [], idx: [], base: 0 }
  const tmp = new THREE.Vector3()
  // One precast unit's cross-section; `tint` darkens unpainted faces and `skirt`
  // follows the road surface this far below it. The inner lip runs 5 cm under the
  // road ribbon at +4 mm so the junction cannot open a sliver, and the outboard
  // face drops 80 % of the kerb height over 25 mm rather than forming an apron.
  const kerbProfile = (width: number, height: number): KerbProfilePoint[] => [
    { lat: -0.05, h: 0.004, v: 0.0, tint: 0.8 },
    { lat: 0.045, h: height * 0.42, v: 0.06, tint: 1 },
    { lat: 0.165, h: height * 0.96, v: 0.17, tint: 1 },
    { lat: width * 0.6, h: height, v: 0.54, tint: 1 },
    { lat: width, h: height * 0.93, v: 0.88, tint: 0.97 },
    { lat: width + 0.025, h: height * 0.13, v: 0.99, tint: 0.5 },
    { lat: width + 0.155, skirt: -0.01, v: 0.94, tint: 0.32 },
  ]

  /**
   * Astroturf terminates a kerb run and tapers to a point at `taperAt`; a
   * constant-width strip reads as a painted rectangle. It is not a `ribbon`,
   * and carries the grass tile at real-world scale so it cannot magnify into a slab.
   */
  const astroRun = (
    sA: number,
    spanM: number,
    side: number,
    width: number,
    taperAt: number,
    joinAt: number,
  ): void => {
    if (spanM < 2 || spanM > 60) return
    const steps = Math.max(4, Math.round(spanM / 1.5))
    // The kerb narrows to 42 % of its width (and is clamped to the paved
    // envelope) where it meets the turf, so the turf must start at that
    // width or its edge no longer lines up with the kerb's.
    const join = sampleAt(joinAt)
    const room = path.edge - 0.14 - join.width
    const joinW = clamp(width, 0.5, Math.max(0.5, room)) * 0.42
    for (let r = 0; r <= steps; r++) {
      const t = r / steps
      const d = spanM * t
      const sm = sampleAt(sA + d)
      const k = taperAt > 0 ? t : 1 - t
      const wr = joinW * (k * k * (3 - 2 * k)) * 0.98 + 0.02
      for (const p of [
        { lat: -0.02, h: 0.006 },
        { lat: wr * 0.5, h: 0.01 },
        { lat: wr, h: 0.004 },
      ]) {
        const lat = side * (sm.width + p.lat)
        tmp.copy(sm.position).addScaledVector(sm.right, lat)
        tmp.y += crossSlope(sm, lat) + p.h
        astro.pos.push(tmp.x, tmp.y, tmp.z)
        astro.uv.push((sA + d) / 3, (0.02 + p.lat) / 3)
        astro.col.push(1, 1, 1)
      }
    }
    appendGridIndices(astro.idx, steps + 1, 3, astro.base, side < 0)
    astro.base += (steps + 1) * 3
  }

  // Preserve the cross-section and road camber. Grooves, joints and paint
  // are baked into the material, with tyre wear modulated along the racing line.
  const TAPER = 4
  const kerbRun = (
    sA: number,
    spanM: number,
    side: number,
    wantW: number,
    wantH: number,
  ): void => {
    // Reversed arc positions wrap nearly a whole lap and z-fight; guard at
    // 120 m, though no run needs more than ~70 m.
    if (spanM < KERB_PITCH * 3 || spanM > 120) return
    const units = Math.round(spanM / KERB_PITCH)
    const total = units * KERB_PITCH
    const rubPhase = rng() * Math.PI * 2
    const columns = detail === 'low' ? [0, 2, 4, 6] : [0, 1, 2, 3, 4, 5, 6]
    const steps = detail === 'low' ? 1 : 2
    const emitRow = (
      unit: number,
      t: number,
      settle: number,
      bleach: number,
    ) => {
      const d = (unit + t) * KERB_PITCH
      const sm = sampleAt(sA + d)
      const taper = smoothstep(0, TAPER, d) * smoothstep(0, TAPER, total - d)
      // Never reach past the paved envelope: outboard of path.edge belongs to
      // the run-off apron and is usually green.
      const room = path.edge - 0.14 - sm.width
      const w = clamp(wantW, 0.5, Math.max(0.5, room)) * lerp(0.42, 1, taper)
      const h = wantH * settle * taper
      const profile = kerbProfile(w, h)
      // Laid rubber at the apex: the signed racing line gives exact proximity,
      // and 0.9 rad/m patchiness alternates ~7 m blackened with ~7 m dirty but
      // legible paint instead of greying the whole kerb to one tone.
      const patchy = 0.4 + 0.6 * (0.5 - 0.5 * Math.cos(d * 0.9 + rubPhase))
      const rubber =
        smoothstep(3.0, 0.3, Math.abs(side * sm.width - sm.racing)) * patchy
      for (const c of columns) {
        const p = profile[c]
        const lat = side * (sm.width + p.lat)
        const al = Math.abs(lat)
        tmp.copy(sm.position).addScaledVector(sm.right, lat)
        tmp.y +=
          crossSlope(sm, lat) +
          (p.skirt !== undefined ? p.skirt - droopAt(al) : p.h)
        painted.pos.push(tmp.x, tmp.y, tmp.z)
        painted.uv.push((unit + t) / 2, p.v)
        const wear = rubber * (c >= 1 && c <= 4 ? 1 : 0.25)
        const shade = p.tint * bleach * (0.94 - wear * 0.58)
        painted.col.push(shade, shade, shade)
      }
    }
    let startHeight = 1
    for (let k = 0; k < units; k++) {
      const endHeight = 1 + (rng() - 0.5) * 0.035
      const bleach = 0.86 + rng() * 0.2
      for (let j = 0; j <= steps; j++) {
        const t = j / steps
        emitRow(k, t, lerp(startHeight, endHeight, t), bleach)
      }
      appendGridIndices(
        painted.idx,
        steps + 1,
        columns.length,
        painted.base,
        side < 0,
      )
      painted.base += (steps + 1) * columns.length
      startHeight = endHeight
    }
  }

  // Negative kerb: the drainage gutter a fast corner gets instead of a ramp,
  // with two near-vertical walls rather than a dish. The inner wall drops
  // 105 mm over 60 mm so its shadow tells you there is a hole in the road.
  const negProfile: RibbonProfilePoint[] = [
    { lat: -0.02, h: 0.004, v: 0.0 },
    { lat: 0.1, h: -0.012, v: 0.05 },
    { lat: 0.16, h: -0.108, v: 0.13 },
    { lat: 0.62, h: -0.124, v: 0.4 },
    { lat: 1.14, h: -0.118, v: 0.66 },
    { lat: 1.22, h: -0.024, v: 0.76 },
    { lat: 1.4, h: 0.028, v: 0.88 },
    { lat: 1.72, h: -0.034, v: 1.0 },
  ]

  const negativeRun = (
    start: number,
    span: number,
    step: number,
    side: number,
    sampleRow: (row: number) => T,
  ): void => {
    const buf = negative
    const profile = negProfile
    const pc = profile.length
    const fadeRows = Math.min(9, Math.floor(span / 3))

    for (let r = 0; r <= span; r++) {
      const sm = sampleRow(r)
      const dist = (start + r) * step
      const fade = clamp(Math.min(r, span - r) / Math.max(1, fadeRows), 0, 1)
      const smoothFade = fade * fade * (3 - 2 * fade)
      for (let c = 0; c < pc; c++) {
        const p = profile[c]
        const lat = side * (sm.width + p.lat)
        tmp.copy(sm.position).addScaledVector(sm.right, lat)
        tmp.y += crossSlope(sm, lat) + p.h * smoothFade
        buf.pos.push(tmp.x, tmp.y, tmp.z)
        buf.uv.push(dist / 3, p.v)
        buf.col.push(1, 1, 1)
      }
    }
    appendGridIndices(buf.idx, span + 1, pc, buf.base, side < 0)
    buf.base += (span + 1) * pc
  }

  /**
   * One sausage hump: a ramped block outboard of the exit kerb; six
   * columns and 33 rows resolve the 0.21 m rib pitch.
   */
  const humpRun = (
    sA: number,
    len: number,
    side: number,
    latIn: number,
    height: number,
  ): void => {
    const ROWS = 33
    const RIB_M = 0.21 // sausage rib pitch, metres
    const prof = [
      { lat: latIn, dh: 0.03, v: 0.0 },
      { lat: latIn + 0.11, dh: 0.58, v: 0.12 },
      { lat: latIn + 0.3, dh: 1.0, v: 0.32 },
      { lat: latIn + 0.8, dh: 1.0, v: 0.66 },
      { lat: latIn + 1.0, dh: 0.6, v: 0.86 },
      { lat: latIn + 1.06, dh: 0.05, v: 1.0 },
    ]
    const pc = prof.length
    for (let r = 0; r < ROWS; r++) {
      const t = r / (ROWS - 1)
      const sm = sampleAt(sA + len * t)
      const rise = smoothstep(0, 0.16, t) * smoothstep(1, 0.84, t)
      // Transverse ribs cut into the crown only, so the chamfers keep a clean loaf silhouette end-on.
      const rib = 0.5 - 0.5 * Math.cos(((len * t) / RIB_M) * Math.PI * 2)
      for (const p of prof) {
        const lat = side * (sm.width + p.lat)
        const cut = 0.004 * rib * Math.min(1, p.dh * 1.6) * rise
        tmp.copy(sm.position).addScaledVector(sm.right, lat)
        tmp.y += crossSlope(sm, lat) + 0.004 + height * p.dh * rise - cut
        sausage.pos.push(tmp.x, tmp.y, tmp.z)
        sausage.uv.push((sA + len * t) / 2.6, p.v)
        const sh = lerp(1, 0.66, rib * Math.min(1, p.dh * 1.6))
        sausage.col.push(sh, sh, sh)
      }
    }
    appendGridIndices(sausage.idx, ROWS, pc, sausage.base, side < 0)
    sausage.base += ROWS * pc
  }

  function build() {
    const finish = (
      buf: RibbonBuffer,
      material: () => THREE.Material,
      name: string,
      cast = true,
    ): THREE.Mesh | null => {
      if (!buf.idx.length) return null
      const g = ribbonGeometry(buf.pos, buf.uv, buf.col, buf.idx, {
        boundingSphere: true,
      })
      const mesh = new THREE.Mesh(g, material())
      mesh.name = name
      mesh.castShadow = cast
      mesh.receiveShadow = true
      mesh.matrixAutoUpdate = false
      return mesh
    }

    const group = new THREE.Group()
    group.name = 'Kerbs'
    for (const m of [
      finish(painted, kerbMat, 'KerbsPainted', true),
      finish(sausage, sausageMat, 'KerbsSausage', true),
      finish(negative, negMat, 'KerbsNegative', true),
      finish(astro, astroMat, 'KerbsAstroturf', false),
    ])
      if (m) group.add(m)

    return group
  }
  return { kerbRun, astroRun, humpRun, negativeRun, build }
}

const kerbMat = () =>
  assets.material('track/kerb', () => {
    const maps = tiledMaps('track/kerbMaps', () =>
      kerbStripe.create(trackKerbs.flat),
    )
    const mat = new THREE.MeshStandardMaterial({
      ...mapsToMaterial(maps),
      vertexColors: true,
      roughness: 1,
      metalness: 0,
      envMapIntensity: 0.85,
      dithering: true,
      // The kerb's inner edge deliberately overlaps the road ribbon by 10 cm.
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    })
    // kerbStripe is physically scaled, so normalScale stays 1:1.
    mat.normalScale.set(1, 1)
    return mat
  })

const astroMat = () =>
  assets.material('track/astroturf', () => {
    // Real kerb astroturf is a dull, blue-shifted synthetic green, nothing like mown grass.
    const mat = new THREE.MeshStandardMaterial({
      ...mapsToMaterial(turf.create()),
      vertexColors: true,
      color: 0x3c5a34,
      roughness: 1,
      metalness: 0,
      envMapIntensity: 0.4,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
    mat.normalScale.set(1.1, 1.1)
    return mat
  })

const sausageMat = () =>
  assets.material('track/sausage', () => {
    const maps = tiledMaps('track/sausageMaps', () =>
      kerbStripe.create(trackKerbs.sausage),
    )
    const mat = new THREE.MeshStandardMaterial({
      ...mapsToMaterial(maps),
      vertexColors: true,
      roughness: 1,
      metalness: 0,
      envMapIntensity: 0.7,
    })
    mat.normalScale.set(0.4, 0.4)
    return mat
  })

const negMat = () =>
  assets.material('track/negativekerb', () => {
    const maps = tiledMaps('track/negMaps', () => concrete.create(negativeKerb))
    const mat = new THREE.MeshStandardMaterial({
      ...mapsToMaterial(maps),
      vertexColors: true,
      color: 0x9d9c98,
      roughness: 1,
      metalness: 0,
      envMapIntensity: 0.6,
    })
    mat.normalScale.set(0.7, 0.7)
    return mat
  })

export interface KerbOptions {
  type?: 'painted' | 'sausage' | 'negative' | 'astroturf'
  length?: number
  width?: number
  height?: number
  detail?: 'high' | 'low'
}

/** Straight section for standalone use. Dimensions are in metres. */
export function createKerb({
  type = 'painted',
  length = 8,
  width,
  height,
  detail = 'high',
}: KerbOptions = {}) {
  if (!(length > 0 && length <= 120))
    throw new RangeError('Kerb length must be in (0, 120]')
  if (
    (width !== undefined && !(width > 0 && Number.isFinite(width))) ||
    (height !== undefined && !(height > 0 && Number.isFinite(height)))
  )
    throw new RangeError('Kerb dimensions must be finite and positive')
  const sample = {
    position: new THREE.Vector3(),
    right: new THREE.Vector3(1, 0, 0),
    width: 0,
    racing: 4,
  }
  const sampleAt = (s: number) => {
    sample.position.z = -s
    return sample
  }
  const builder = createKerbBuilder({
    seed: 'kerb',
    detail,
    edge: Infinity,
    sampleAt,
    crossSlope: () => 0,
    droopAt: () => 0,
  })
  switch (type) {
    case 'painted':
      builder.kerbRun(0, Math.max(length, 3), 1, 1.18, 0.05)
      break
    case 'sausage':
      builder.humpRun(0, length, 1, 0, 0.09)
      break
    case 'astroturf':
      builder.astroRun(0, clamp(length, 2, 60), 1, 1.18, -1, 0)
      break
    case 'negative': {
      const rows = Math.max(6, Math.ceil(length))
      builder.negativeRun(0, rows, length / rows, 1, (r) =>
        sampleAt((r * length) / rows),
      )
      break
    }
  }
  const group = builder.build()
  const size = new THREE.Box3()
    .setFromObject(group)
    .getSize(new THREE.Vector3())
  group.scale.set(
    width === undefined ? 1 : width / size.x,
    height === undefined ? 1 : height / size.y,
    length / size.z,
  )
  return group
}

export const kerb = defineModel({
  ...models.kerb,
  parameters: {
    type: {
      label: 'Type',
      initial: 'Painted',
      choices: {
        Painted: 'painted',
        Sausage: 'sausage',
        Negative: 'negative',
        Astroturf: 'astroturf',
      },
    },
    length: { label: 'Length', initial: 8, min: 1, max: 30, step: 0.5 },
    detail: {
      label: 'Detail',
      initial: 'High',
      choices: { High: 'high', Low: 'low' },
    },
  },
  create(options: KerbOptions = {}) {
    return createInstance(createKerb(options), {
      origin: 'ground',
      owned: (mesh) => [mesh.geometry],
    })
  },
})
