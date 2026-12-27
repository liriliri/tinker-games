import { surfaceOptions, trackKerbs } from '../rendering/textures/surfaceOptions'
/** Painted, sausage, negative and astroturf kerbs along the track edge. */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { concrete } from 'tinker-share/textures/road/concrete'
import { grass } from 'tinker-share/textures/terrain/grass'
import { hashSeed, makeRng } from 'tinker-share/lib/textures/noise'
import { kerbStripe } from 'tinker-share/textures/road/kerbStripe'
import { mapsToMaterial } from 'tinker-share/lib/textures/surface'
import { clamp, lerp, smoothstep } from 'tinker-share/lib/math'

import { KERB_TILE, VERGE, vergeDroop } from './layout'
import { appendGridIndices, ribbonGeometry } from '../rendering/track/geometry'
import { tiledMaps } from '../rendering/track/materials'
import { emptySample } from './sample'
import type {
  KerbProfilePoint,
  KerbRow,
  RibbonBuffer,
  RibbonProfilePoint,
} from './types'
import type { Circuit } from '.'
export const circuitKerbsPart = {
  /**
   * Painted, sausage, negative and astroturf kerbs, one merged mesh each, on the
   * racing edge given by `sample.width`.
   * Kerbs are precast ~0.9 m units with red and white in vertex colour, 150 mm
   * serrations, a per-unit settle and a near-vertical outboard wall rather than an apron.
   */

  _buildKerbs(this: Circuit): THREE.Group {
    const group = new THREE.Group()
    group.name = 'Kerbs'
    const n = this.samples.length
    const hw = this.halfWidth
    const rng = makeRng(hashSeed('track/kerb-units'))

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
    const scratch = emptySample()

    // Must match `_buildRoad`'s droop, or the outer flange floats above the asphalt.
    const droopAt = (al: number): number => vergeDroop(hw, al)

    /**
     * Extrude `profile` (lateral offset from the track edge, height above it)
     * along the arc from sA to sB on `side`.
     */
    const ribbon = (
      buf: RibbonBuffer,
      sA: number,
      sB: number,
      side: number,
      profile: RibbonProfilePoint[],
      tileMetres: number,
    ): void => {
      const iA = Math.round(this.wrapS(sA) / this.step)
      let span = Math.round(
        ((this.wrapS(sB) - this.wrapS(sA) + this.length) % this.length) /
          this.step,
      )
      if (span < 5) return
      span = Math.min(span, n - 2)
      const pc = profile.length
      const fadeRows = Math.min(9, Math.floor(span / 3))

      for (let r = 0; r <= span; r++) {
        const sm = this.samples[(iA + r) % n]
        const dist = (iA + r) * this.step
        const fade = clamp(Math.min(r, span - r) / Math.max(1, fadeRows), 0, 1)
        const smoothFade = fade * fade * (3 - 2 * fade)
        for (let c = 0; c < pc; c++) {
          const p = profile[c]
          const lat = side * (sm.width + p.lat)
          tmp.copy(sm.position).addScaledVector(sm.right, lat)
          tmp.y += this._crossSlope(sm, lat) + p.h * smoothFade
          buf.pos.push(tmp.x, tmp.y, tmp.z)
          buf.uv.push(dist / tileMetres, p.v)
          buf.col.push(1, 1, 1)
        }
      }
      appendGridIndices(buf.idx, span + 1, pc, buf.base, side < 0)
      buf.base += (span + 1) * pc
    }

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
      sB: number,
      side: number,
      width: number,
      taperAt: number,
    ): void => {
      const spanM =
        (this.wrapS(sB) - this.wrapS(sA) + this.length) % this.length
      if (spanM < 2 || spanM > 60) return
      const steps = Math.max(4, Math.round(spanM / 1.5))
      // The kerb narrows to 42 % of its width (and is clamped to the paved
      // envelope) where it meets the turf, so the turf must start at that
      // width or its edge no longer lines up with the kerb's.
      const join = this.sampleAt(this.wrapS(taperAt > 0 ? sB : sA), scratch)
      const room = hw + VERGE - 0.14 - join.width
      const joinW = clamp(width, 0.5, Math.max(0.5, room)) * 0.42
      for (let r = 0; r <= steps; r++) {
        const t = r / steps
        const d = spanM * t
        const sm = this.sampleAt(this.wrapS(sA + d), scratch)
        const k = taperAt > 0 ? t : 1 - t
        const wr = joinW * (k * k * (3 - 2 * k)) * 0.98 + 0.02
        for (const p of [
          { lat: -0.02, h: 0.006 },
          { lat: wr * 0.5, h: 0.01 },
          { lat: wr, h: 0.004 },
        ]) {
          const lat = side * (sm.width + p.lat)
          tmp.copy(sm.position).addScaledVector(sm.right, lat)
          tmp.y += this._crossSlope(sm, lat) + p.h
          astro.pos.push(tmp.x, tmp.y, tmp.z)
          astro.uv.push((sA + d) / 3, (0.02 + p.lat) / 3)
          astro.col.push(1, 1, 1)
        }
      }
      appendGridIndices(astro.idx, steps + 1, 3, astro.base, side < 0)
      astro.base += (steps + 1) * 3
    }

    // Serrations are geometry, not a normal map: a map cannot self-shadow or
    // break the silhouette and vanishes on a 5 cm kerb unless the sun is side-on.
    // Every strip gets its own pair of rows because `computeVertexNormals` would
    // average the sides of a crest straight up; extra rows cost vertices, not triangles.
    // Asymmetric sawtooth: 32 deg steep flank, 14 deg run-out, 46 deg between
    // facet normals, so the two faces never shade alike.
    // Cost: ~16 rows/m x 7 columns over ~1.8 km is ~410 k vertices and ~350 k
    // triangles in one merged static mesh.
    const RIB = 0.15 // serration pitch, metres (FIA casting)
    const RIBS_PER_UNIT = 6
    const UNIT = RIB * RIBS_PER_UNIT // 0.90 m precast unit
    const JOINT = 0.026 // expansion joint between two units
    const PITCH = UNIT + JOINT
    const GROOVE = 0.026 // serration depth, metres
    const RIB_STEEP = 0.28 // fraction of the pitch the steep flank uses
    const JOINT_DROP = 0.028 // expansion-joint recess, metres
    const TAPER = 4.0 // metres over which a run grows/dies
    // Groove depth per profile column: the inner lip and outer haunch stay put to
    // avoid slivers against neighbours, while cutting the climb notches the outer
    // edge and breaks the silhouette.
    const TOP = [0, 0.28, 0.92, 1, 1, 0.8, 0]
    // Albedo of painted concrete in sunlight, not paper, so relief shading survives the tonemap.
    const RED: readonly [number, number, number] = [0.44, 0.074, 0.072]
    const WHITE: readonly [number, number, number] = [0.7, 0.688, 0.665]
    const MORTAR: readonly [number, number, number] = [0.26, 0.254, 0.25]
    // Trough grime: nearly neutral and very dark, keeping ribs countable at 40 m
    // once their shading goes sub-pixel.
    const GRIME: readonly [number, number, number] = [0.052, 0.048, 0.044]
    // Laid rubber where wheels run: brown-grey on white paint, near-black maroon on red.
    const RUBBER: readonly [number, number, number] = [0.075, 0.062, 0.06]

    /**
     * Lay precast units from sA to sB on `side`; rows land on rib crests, troughs
     * and joint recesses so colour, serration and joint changes are hard edges.
     */
    const kerbRun = (
      sA: number,
      sB: number,
      side: number,
      wantW: number,
      wantH: number,
    ): void => {
      const spanM =
        (this.wrapS(sB) - this.wrapS(sA) + this.length) % this.length
      // Reversed arc positions wrap nearly a whole lap and z-fight; guard at
      // 120 m, though no run needs more than ~70 m.
      if (spanM < PITCH * 3 || spanM > 120) return
      const units = Math.max(3, Math.round(spanM / PITCH))
      const total = units * PITCH
      const rubPhase = rng() * Math.PI * 2

      const rows: KerbRow[] = []
      for (let k = 0; k < units; k++) {
        const d0 = k * PITCH
        const col = (k & 1) === 0 ? RED : WHITE
        // Settle: hand-laid units are never flush.
        const settle = 1 + (rng() - 0.5) * 0.1
        // Weathering: bleach each unit differently or the red/white alternation reads as printed.
        const bleach = 0.86 + rng() * 0.2
        for (let j = 0; j < RIBS_PER_UNIT; j++) {
          // Crest, then trough at 28 % of the pitch on the steep flank; the other
          // 72 % is shallow run-out. Grooves collect grit, so they are darker even in flat light.
          rows.push({
            d: d0 + j * RIB,
            drop: 0,
            m: settle,
            col,
            shade: bleach,
            dirt: 0.06,
          })
          rows.push({
            d: d0 + (j + RIB_STEEP) * RIB,
            drop: GROOVE,
            m: settle,
            col,
            shade: bleach * 0.82,
            dirt: 0.62,
          })
        }
        rows.push({
          d: d0 + UNIT,
          drop: 0,
          m: settle,
          col,
          shade: bleach,
          dirt: 0.06,
        })
        rows.push({
          d: d0 + UNIT + 0.005,
          drop: JOINT_DROP,
          m: settle,
          col: MORTAR,
          shade: 0.9,
          dirt: 0.55,
        })
        rows.push({
          d: d0 + PITCH - 0.005,
          drop: JOINT_DROP,
          m: settle,
          col: MORTAR,
          shade: 0.9,
          dirt: 0.55,
        })
      }
      rows.push({
        d: total,
        drop: 0,
        m: 1,
        col: (units & 1) === 0 ? RED : WHITE,
        shade: 1,
        dirt: 0.06,
      })

      const pc = 7
      const emitRow = (row: KerbRow): void => {
        const sm = this.sampleAt(this.wrapS(sA + row.d), scratch)
        const taper =
          smoothstep(0, TAPER, row.d) * smoothstep(0, TAPER, total - row.d)
        // Never reach past the paved envelope: outboard of hw + VERGE belongs to
        // the run-off apron and is usually green.
        const room = hw + VERGE - 0.14 - sm.width
        const w = clamp(wantW, 0.5, Math.max(0.5, room)) * lerp(0.42, 1, taper)
        const h = wantH * row.m * taper
        const profile = kerbProfile(w, h)
        // Laid rubber at the apex: the signed racing line gives exact proximity,
        // and 0.9 rad/m patchiness alternates ~7 m blackened with ~7 m dirty but
        // legible paint instead of greying the whole kerb to one tone.
        const patchy =
          0.4 + 0.6 * (0.5 - 0.5 * Math.cos(row.d * 0.9 + rubPhase))
        const rubber =
          smoothstep(3.0, 0.3, Math.abs(side * sm.width - sm.racing)) * patchy
        for (let c = 0; c < pc; c++) {
          const p = profile[c]
          const lat = side * (sm.width + p.lat)
          const al = Math.abs(lat)
          // A groove may never cut a column below a quarter of its own height,
          // or the notch would punch through the run-off.
          const gd =
            p.skirt !== undefined
              ? 0
              : Math.min(row.drop * TOP[c] * taper, Math.max(0, p.h) * 0.7)
          tmp.copy(sm.position).addScaledVector(sm.right, lat)
          tmp.y +=
            this._crossSlope(sm, lat) +
            (p.skirt !== undefined ? p.skirt - droopAt(al) : p.h - gd)
          painted.pos.push(tmp.x, tmp.y, tmp.z)
          painted.uv.push((sA + row.d) / KERB_TILE, p.v)
          const t = p.tint * row.shade
          // Dirt lives in troughs and joints; rubber sits on the top face and
          // leading chamfer only, since the vertical face and haunch never see a tyre.
          const onTop = c >= 1 && c <= 4 ? 1 : 0.25
          const grime = clamp(row.dirt + rubber * 0.3 * onTop, 0, 0.92)
          const rub = rubber * 0.55 * onTop
          for (let ch = 0; ch < 3; ch++) {
            const paint = row.col[ch] * t
            painted.col.push(
              lerp(lerp(paint, GRIME[ch], grime), RUBBER[ch], rub),
            )
          }
        }
      }
      for (let r = 0; r < rows.length - 1; r++) {
        emitRow(rows[r])
        emitRow(rows[r + 1])
      }
      appendGridIndices(
        painted.idx,
        (rows.length - 1) * 2,
        pc,
        painted.base,
        side < 0,
      )
      painted.base += (rows.length - 1) * 2 * pc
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

    /**
     * One sausage hump: a 4.2 m ramped block outboard of the exit kerb; six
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
        const sm = this.sampleAt(this.wrapS(sA + len * t), scratch)
        const rise = smoothstep(0, 0.16, t) * smoothstep(1, 0.84, t)
        // Transverse ribs cut into the crown only, so the chamfers keep a clean loaf silhouette end-on.
        const rib = 0.5 - 0.5 * Math.cos(((len * t) / RIB_M) * Math.PI * 2)
        for (const p of prof) {
          const lat = side * (sm.width + p.lat)
          const cut = 0.014 * rib * Math.min(1, p.dh * 1.6) * rise
          tmp.copy(sm.position).addScaledVector(sm.right, lat)
          tmp.y +=
            this._crossSlope(sm, lat) + 0.004 + height * p.dh * rise - cut
          sausage.pos.push(tmp.x, tmp.y, tmp.z)
          sausage.uv.push((sA + len * t) / 2.6, p.v)
          const sh = lerp(1, 0.66, rib * Math.min(1, p.dh * 1.6))
          sausage.col.push(sh, sh, sh)
        }
      }
      appendGridIndices(sausage.idx, ROWS, pc, sausage.base, side < 0)
      sausage.base += ROWS * pc
    }

    for (const corner of this.corners) {
      if (corner.kerb === 'none') continue
      const inside = corner.side // +1 right-hander
      const slow = corner.radius < 90
      const chicane = corner.radius < 55 // hairpins and chicanes
      // Fast curves are taken flat and nobody runs the inside, so a white line is the whole story.
      if (corner.radius >= 300 && !corner.negative) continue
      // From 190 m radius: apex kerb only, no exit kerb, or long fillets join
      // onto the next corner into a 300 m candy stripe down both sides.
      const fast = corner.radius >= 190
      const kw = slow ? 1.18 : 0.98
      const kh = slow ? 0.068 : 0.052

      // Apex kerb: a window centred on the apex (~34 m before, ~40 m after),
      // like real 40-60 m apex kerbs regardless of corner length.
      const toIn = Math.min(this.wrapS(corner.sApex - corner.sIn), 200)
      const toOut = Math.min(this.wrapS(corner.sOut - corner.sApex), 200)
      const inA = this.wrapS(corner.sApex - Math.min(toIn + 4, 34))
      const inB = this.wrapS(corner.sApex + Math.min(toOut + 8, 40))
      if (corner.negative) {
        // Gutter through the corner with a short raised kerb run either side; do
        // not derive these from the apex window, which opens after turn-in on
        // long fillets and reverses the pair.
        const gA = this.wrapS(corner.sIn - 10),
          gB = this.wrapS(corner.sOut + 16)
        ribbon(negative, gA, gB, inside, negProfile, 3)
        kerbRun(this.wrapS(gA - 24), gA, inside, kw, kh)
        kerbRun(gB, this.wrapS(gB + 24), inside, kw, kh)
      } else {
        kerbRun(inA, inB, inside, kw, kh)
        astroRun(this.wrapS(inA - 4.5), inA, inside, kw, +1)
        astroRun(inB, this.wrapS(inB + 4.5), inside, kw, -1)
      }

      // Exit kerb on the outside, where the car is unloaded; fast corners get a
      // token 22 m, others clamp(len * 0.22 + 14, 14, 42).
      {
        const exitLen = fast ? 22 : clamp(corner.length * 0.22 + 14, 14, 42)
        const exA = this.wrapS(corner.sApex + 6)
        const exB = this.wrapS(corner.sApex + 6 + exitLen)
        const exitKw = kw * 0.92
        kerbRun(exA, exB, -inside, exitKw, kh * 0.85)
        astroRun(exB, this.wrapS(exB + 4.5), -inside, exitKw, -1)
      }

      // Entry kerb on the outside of a chicane or hairpin (radius < 55 m), the
      // only place a driver clips the outside kerb turning in.
      if (chicane) {
        kerbRun(
          this.wrapS(corner.sIn - 20),
          this.wrapS(corner.sIn + 4),
          -inside,
          0.92,
          0.05,
        )
      }

      // Sausage humps are 4.2 m on a 2 m sample step, so build them from
      // interpolated samples; `ribbon` bails under five samples and would emit nothing.
      if (corner.sausage) {
        // Place cleanly outboard of the exit kerb's outer skirt (`exitKw + 0.155`).
        const exitKw = kw * 0.92
        const base = exitKw + 0.25
        for (let hI = 0; hI < 4; hI++) {
          humpRun(
            this.wrapS(corner.sApex + 18 + hI * 6.4),
            4.2,
            -inside,
            base,
            0.155,
          )
        }
      }
    }

    const finish = (
      buf: RibbonBuffer,
      mat: THREE.Material,
      name: string,
      cast = true,
    ): THREE.Mesh | null => {
      if (!buf.idx.length) return null
      const g = ribbonGeometry(buf.pos, buf.uv, buf.col, buf.idx, {
        boundingSphere: true,
      })
      const mesh = new THREE.Mesh(g, mat)
      mesh.name = name
      mesh.castShadow = cast
      mesh.receiveShadow = true
      mesh.matrixAutoUpdate = false
      return mesh
    }

    const kerbMat = assets.material('track/kerb', () => {
      // Neutral, not banded: red/white is vertex colour on the geometry, so edges
      // stay hard at every distance and mip level; `ribs: 0` avoids moire against the real serrations.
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

    const astroMat = assets.material('track/astroturf', () => {
      const maps = tiledMaps('track/astroMaps', () =>
        grass.create(surfaceOptions.astro),
      )
      // Real kerb astroturf is a dull, blue-shifted synthetic green, nothing like mown grass.
      const mat = new THREE.MeshStandardMaterial({
        ...mapsToMaterial(maps),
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

    const sausageMat = assets.material('track/sausage', () => {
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

    const negMat = assets.material('track/negativekerb', () => {
      const maps = tiledMaps('track/negMaps', () =>
        concrete.create(surfaceOptions.negativeKerb),
      )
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

    // Shadow budget: self-shadowing puts a hard bar in every trough for a 26 mm
    // serration on a 150 mm pitch whenever the sun is below ~35 deg to the kerb
    // axis; without it ribs lit only by facet normals flatten into a painted ribbon.
    // This costs one extra static draw into a cascade that already gates by chunk.
    for (const m of [
      finish(painted, kerbMat, 'KerbsPainted', true),
      finish(sausage, sausageMat, 'KerbsSausage', true),
      finish(negative, negMat, 'KerbsNegative', true),
      finish(astro, astroMat, 'KerbsAstroturf', false),
    ])
      if (m) group.add(m)

    return group
  },
}
