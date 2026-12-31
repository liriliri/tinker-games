/** Run-off aprons, gravel traps and painted run-off markings. */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { gravel } from 'tinker-share/textures/terrain/gravel'
import { createRunOffNodeMaterial } from '../../shaders/runOff.tsl'
import { seamlessFbm } from 'tinker-share/lib/textures/noise'
import { mapsToMaterial } from 'tinker-share/lib/textures/surface'
import { clamp, lerp, smoothstep } from 'tinker-share/lib/math'
import { type PaintBucket, _v } from '../environment/common'
import { appendGridIndices, ribbonGeometry, stripGeometry } from '../geometry'
import { tiledMaps, trackAsphaltMaps } from '../materials'
import { SPONSORS, trackPaintTexture } from '../environment/textures'
import type { Environment } from '../environment'
import {
  TURF_ALBEDO_TRIM,
  cornerRows,
  rowSample,
  turfMaps,
} from './terrainShared'

export const runOffPart = {
  _buildRunOff(this: Environment): THREE.Mesh {
    const c = this.circuit
    const n = c.samples.length
    const hw = c.halfWidth
    const COLS = c.detail === 'low' ? 5 : 9
    const pos = [],
      uv = [],
      col = [],
      blend = [],
      edge = [],
      surfaceEdges = [],
      idx: number[] = []
    let base = 0

    for (const side of [-1, 1]) {
      const rowList = cornerRows(this, side)
      for (const r of rowList) {
        const i0 = Math.floor(r) % n
        const i1 = (i0 + 1) % n
        const f = r - Math.floor(r)
        const sm = f === 0 ? c.samples[i0] : c.sampleAt(r * c.step, rowSample)
        const ix0 = this._ci(i0, side)
        const ix1 = this._ci(i1, side)
        const w = lerp(this.corr.runoff[ix0], this.corr.runoff[ix1], f)
        const gAmt = lerp(this.corr.gravel[ix0], this.corr.gravel[ix1], f)
        const pAmt = lerp(this.corr.paint[ix0], this.corr.paint[ix1], f)
        const ak = Math.abs(sm.curvature)
        const outside = Math.sign(sm.curvature) !== side && ak > 0.0016
        const cAstro = outside
          ? smoothstep(0.002, 0.006, ak)
          : 0.28 * smoothstep(0.0026, 0.0075, ak)
        const macro = seamlessFbm(
          (((sm.position.x * 0.006) % 1) + 1) % 1,
          (((sm.position.z * 0.006) % 1) + 1) % 1,
          { freq: 6, octaves: 3, seed: 401 },
        )
        for (let cix = 0; cix < COLS; cix++) {
          // Columns must run in increasing signed lateral for the ground-ribbon
          // winding rule (right x tangent = +up) to hold.
          const t = side < 0 ? 1 - cix / (COLS - 1) : cix / (COLS - 1)
          const tt = Math.pow(t, 1.35)
          const lat = side * (hw + 1.15 + tt * w)
          _v.copy(sm.position).addScaledVector(sm.right, lat)
          _v.y = this._edgeY(sm, lat)
          pos.push(_v.x, _v.y, _v.z)
          uv.push(lat / 4, (r * c.step) / 4)

          // Keep the broad gravel footprint separate from the surface edge.
          // The shader resolves the actual stone boundary in metres.
          const gravelHere = gAmt * smoothstep(0.22, 0.62, tt)
          const paintHere =
            Math.abs(pAmt) *
            (1 - smoothstep(3.4, 6.2, tt * w)) *
            (1 - gravelHere)
          const scuff =
            (1 - smoothstep(0.2, 1.3, tt * w)) * (0.55 + 0.45 * macro)
          blend.push(gAmt, paintHere, pAmt < 0 ? 1 : 0, scuff)
          /**
           * Astroturf: a 0.5-1 m synthetic green strip immediately outboard of
           * the kerb, owned by this ribbon because it covers the first metre out.
           */
          const edgeM = tt * w
          surfaceEdges.push(edgeM, w - edgeM)
          const astro =
            clamp(cAstro, 0, 1) *
            (1 - smoothstep(0.55, 1.05, edgeM)) *
            (0.72 + 0.28 * macro)
          edge.push(astro)

          const dust = clamp(1 - (tt * w) / 6, 0, 1)
          const shade = (0.74 + macro * 0.28) * lerp(1.0, 1.07, dust)
          col.push(shade * 1.02, shade, shade * 0.98)
        }
      }
      appendGridIndices(idx, rowList.length, COLS, base)
      base += rowList.length * COLS
    }

    const g = ribbonGeometry(pos, uv, col, idx)
    g.setAttribute('aBlend', new THREE.Float32BufferAttribute(blend, 4))
    g.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 1))
    g.setAttribute(
      'aSurfaceEdges',
      new THREE.Float32BufferAttribute(surfaceEdges, 2),
    )

    const preview = c.detail === 'low'
    const materialKey = 'env/runoff' + (preview ? '/preview' : '')
    const asphaltMaps = trackAsphaltMaps('runoff', preview)
    const gravelMaps = tiledMaps('env/gravelMaps', () => gravel.create({}))

    const mat = assets.material(materialKey, () => {
      const m = new THREE.MeshStandardMaterial({
        ...mapsToMaterial(asphaltMaps),
        metalnessMap: null,
        vertexColors: true,
        roughness: 1,
        metalness: 0,
        envMapIntensity: 0.45,
        polygonOffset: true,
        polygonOffsetFactor: 2,
        polygonOffsetUnits: 2,
        dithering: true,
      })
      const K = (4 / 1.5).toFixed(4) // asphalt worldSize / gravel worldSize
      const runoffTurfMap = turfMaps().map
      const runoffTurfTrim = new THREE.Color(TURF_ALBEDO_TRIM)
      // Run-off paint: dust, tyre rubber and two winters of UV, so the green is
      // muted rather than a bright display colour.
      const paintA = new THREE.Color(0x4a6b40)
      const paintB = new THREE.Color(0x2f5580)
      const astro = new THREE.Color(0x3f5c37)
      const runoffData = {
        gravelMap: gravelMaps.map,
        gravelNormal: gravelMaps.normalMap,
        runoffTurfMap,
        runoffTurfTrim,
        paintA,
        paintB,
        astro,
        gravelScale: 4 / 1.5,
      }
      const nodeMat = createRunOffNodeMaterial(m, runoffData)
      m.dispose()
      return nodeMat
    })

    const mesh = new THREE.Mesh(g, mat)
    mat.userData.wetGround = 'runoff'
    mesh.name = 'RunOff'
    mesh.receiveShadow = true
    return mesh
  },
  /**
   * Mown grass verge from the run-off edge out past the barrier; shares `_edgeY`
   * with its neighbours and lands 2 cm proud of the terrain grid.
   */

  _buildRunOffPaint(this: Environment): THREE.Group {
    const c = this.circuit
    const n = c.samples.length
    const group = new THREE.Group()
    group.name = 'RunOffPaint'
    const hw = c.halfWidth
    const rng = this.rngFor('runoff-paint')
    const rows = 10
    const length = 26
    const inner = hw + 4.5
    const outer = inner + 6.5
    const requiredRunoff = outer - (hw + 1.15)
    const halfSpan = Math.ceil(length / (2 * c.step))

    const spots: { i: number; side: number }[] = []
    for (let i = 0; i < n; i += 3) {
      const k = Math.abs(c.samples[i].curvature)
      const ahead = Math.abs(c.samples[(i + 30) % n].curvature)
      if (k < 0.0032 || ahead > k * 0.75) continue
      const side = c.samples[i].curvature > 0 ? 1 : -1
      // Validate the full wordmark footprint, including the material transition.
      let paved = true
      for (let sample = i - halfSpan; sample <= i + halfSpan; sample++) {
        const ix = this._ci((sample + n) % n, side)
        if (
          this.corr.skip[ix] ||
          this.corr.runoff[ix] < requiredRunoff ||
          this.corr.gravel[ix] > 0.1
        ) {
          paved = false
          break
        }
      }
      if (!paved) continue
      if (spots.length && Math.abs(i - spots[spots.length - 1].i) < 45) continue
      spots.push({ i, side })
    }

    const byTex = new Map<string, PaintBucket>()
    for (const spot of spots) {
      const sp = SPONSORS[Math.floor(rng() * SPONSORS.length)]
      const key = `env/paint-${sp.n}`
      let bucket = byTex.get(key)
      if (!bucket)
        byTex.set(key, (bucket = { sp, pos: [], uv: [], idx: [], base: 0 }))

      const step = length / (rows - 1)
      const b0 = bucket.base
      for (let r = 0; r < rows; r++) {
        const s = c.wrapS(spot.i * c.step - length * 0.5 + r * step)
        const sm = c.sampleAt(s)
        const t = r / (rows - 1)
        for (let k = 0; k < 2; k++) {
          const lat = spot.side * (k ? outer : inner)
          _v.copy(sm.position).addScaledVector(sm.right, lat)
          _v.y = this._edgeY(sm, lat) + 0.012
          bucket.pos.push(_v.x, _v.y, _v.z)
          // u must flip on the left-hand apron or the lettering is mirrored.
          bucket.uv.push(spot.side > 0 ? t : 1 - t, k ? 0 : 1)
        }
      }
      appendGridIndices(bucket.idx, rows, 2, b0, spot.side < 0)
      bucket.base += rows * 2
    }

    for (const [key, b] of byTex) {
      if (!b.idx.length) continue
      const g = stripGeometry(b.pos, b.uv, b.idx)
      const mat = assets.material(
        `${key}-mat`,
        () =>
          new THREE.MeshStandardMaterial({
            map: trackPaintTexture(key, b.sp),
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            roughness: 0.72,
            metalness: 0,
            envMapIntensity: 0.4,
            opacity: 0.86,
            polygonOffset: true,
            polygonOffsetFactor: -4,
            polygonOffsetUnits: -4,
          }),
      )
      const mesh = new THREE.Mesh(g, mat)
      mesh.renderOrder = 1
      group.add(mesh)
    }
    return group
  },
}
