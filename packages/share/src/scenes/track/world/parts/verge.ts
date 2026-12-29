/** Mown grass verge and service road ribbons. */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { asphalt } from 'tinker-share/textures/road/asphalt'
import { gravel } from 'tinker-share/textures/terrain/gravel'
import shoulderJoinGLSL from '../../shaders/shoulderJoin.glsl?raw'
import { turfGrade } from 'tinker-share/shaders/surfaces/turfGrade'
import { trackAsphalt } from '../../textures/surfaceOptions'
import { seamlessFbm } from 'tinker-share/lib/textures/noise'
import { mapsToMaterial } from 'tinker-share/lib/textures/surface'
import { chainCompile } from 'tinker-share/lib/shaders/chainCompile'
import { clamp, lerp, smoothstep } from 'tinker-share/lib/math'
import { VERGE_DROP, _v } from '../environment/common'
import { appendGridIndices, ribbonGeometry } from '../geometry'
import { tiledMaps } from '../materials'
import type { Environment } from '../environment'
import { pitSurfaceY, pitDepth, pitWidth, pitTaper } from './pitlane'
import { terrainCell } from './terrainMesh'
import { VergeGrass } from './vergeGrass'
import {
  TURF_ALBEDO_TRIM,
  cornerRows,
  matteTurf,
  previewServiceRoadRun,
  rowSample,
  turfMaps,
} from './terrainShared'

export const vergePart = {
  _buildVerge(this: Environment): THREE.Mesh {
    const c = this.circuit
    const n = c.samples.length
    const hw = c.halfWidth
    const COLS = c.detail === 'low' ? 4 : 6
    const pos: number[] = []
    const uv: number[] = []
    const col: number[] = []
    const vergeDistance: number[] = []
    const idx: number[] = []
    const grassIndices: number[] = []
    let base = 0

    const sideEdges: { side: number; edge: number; rows: number }[] = []
    for (const side of [-1, 1]) {
      const rowList = cornerRows(this, side)
      sideEdges.push({
        side,
        edge: side < 0 ? base : base + COLS - 1,
        rows: rowList.length,
      })
      for (const r of rowList) {
        const i0 = Math.floor(r) % n
        const i1 = (i0 + 1) % n
        const f = r - Math.floor(r)
        const sm = f === 0 ? c.samples[i0] : c.sampleAt(r * c.step, rowSample)
        const ix0 = this._ci(i0, side)
        const ix1 = this._ci(i1, side)
        const runoff = lerp(this.corr.runoff[ix0], this.corr.runoff[ix1], f)
        const tail = lerp(this.corr.tail[ix0], this.corr.tail[ix1], f)
        const depth = side < 0 ? pitDepth(sm.s, c.length) : -pitTaper
        const pit = depth > -pitTaper
        const pavement = pit ? hw + pitWidth(depth) : 0
        const inner = Math.max(hw + 1.15 + runoff, pavement)
        const shelf = lerp(
          this._outerBarrierWidth(i0, side),
          this._outerBarrierWidth(i1, side),
          f,
        )
        const outer = shelf + tail
        // Mown in 41 m bands, so reflectance flips at that pitch, which broadcast
        // cameras pick up.
        const stripe = 0.985 + 0.03 * (Math.floor(sm.s / 41) % 2)
        const macro = seamlessFbm(
          (((sm.position.x * 0.011) % 1) + 1) % 1,
          (((sm.position.z * 0.011) % 1) + 1) % 1,
          { freq: 6, octaves: 3, seed: 211 },
        )
        // The verge must not end exactly at `barrier + tail` all lap, or a hard
        // tonal cut leaves no terrain underneath in the fringe; `fray` only eats
        // inward, so it can never cross the barrier.
        const fray =
          0.55 +
          2.5 *
            seamlessFbm(
              (((sm.position.x * 0.028) % 1) + 1) % 1,
              (((sm.position.z * 0.028) % 1) + 1) % 1,
              { freq: 11, octaves: 2, seed: 823 },
            )
        const frayScale = clamp((tail - 2.0) / 6.0, 0, 1)
        const end = outer - fray * frayScale
        for (let cix = 0; cix < COLS; cix++) {
          // Always put a vertex on the barrier, even when the tail is narrow.
          const column = side < 0 ? COLS - 1 - cix : cix
          const distance =
            column <= 2
              ? lerp(inner, shelf, column / 2)
              : lerp(shelf, end, (column - 2) / (COLS - 3))
          const t = clamp(
            (distance - inner) / Math.max(0.5, outer - inner),
            0,
            1,
          )
          const lat = side * distance
          _v.copy(sm.position).addScaledVector(sm.right, lat)
          _v.y =
            column === 0
              ? this._edgeY(sm, lat)
              : this._edgeY(sm, lat) - 0.015 - VERGE_DROP * t * t * t
          if (pit && column < 2) {
            const blend = smoothstep(inner - 1, inner, pavement)
            _v.y = lerp(
              _v.y,
              pitSurfaceY(this, sm, lat),
              blend * (1 - column / 2),
            )
          }
          if (column > 2) {
            const ground = this.terrainHeightAt(_v.x, _v.z)
            const blend = smoothstep(Math.max(shelf, end - 5), end, distance)
            _v.y = lerp(_v.y, Math.min(_v.y, ground - 0.03), blend)
          }
          pos.push(_v.x, _v.y, _v.z)
          uv.push(lat / 3, (r * c.step) / 3)
          vergeDistance.push(distance - inner)
          const dirt = 1 - smoothstep(0.0, 0.18, t)
          const shadowed = smoothstep(0.62, 1.0, t)
          // Matched to the open field's vertex-colour mean (~0.86); sitting ~13 %
          // brighter put a hard bright band along the track.
          const shade =
            stripe *
            (0.7 + macro * 0.36) *
            lerp(1.06, 0.93, clamp(t * 1.4, 0, 1)) *
            lerp(1.0, 0.74, shadowed)
          col.push(
            shade * lerp(1.0, 1.37, dirt),
            shade * lerp(1.0, 1.24, dirt),
            shade * lerp(1.0, 1.06, dirt),
          )
        }
      }
      const sideStart = idx.length
      appendGridIndices(idx, rowList.length, COLS, base)
      if (this.showShortGrass) {
        // Only sample the two strips between the runoff and the barrier.
        const innerColumn = side < 0 ? COLS - 3 : 0
        for (let row = 0; row < rowList.length - 1; row++) {
          const first = sideStart + (row * (COLS - 1) + innerColumn) * 6
          for (let i = first; i < first + 12; i++) grassIndices.push(idx[i])
        }
      }
      base += rowList.length * COLS
    }

    // Between two verge vertices the terrain can dip across a triangle
    // diagonal. Close that gap with a separate skirt so the top normals stay smooth.
    const grid = this.terrain
    if (grid) {
      const heights = grid.mesh.geometry.getAttribute('position')
      for (const { side, edge, rows } of sideEdges) {
        const start = pos.length / 3
        for (let i = 0; i < rows; i++) {
          const k = edge + i * COLS
          const x = pos[k * 3],
            y = pos[k * 3 + 1],
            z = pos[k * 3 + 2]
          pos.push(x, y, z, x, y, z)
          vergeDistance.push(vergeDistance[k], vergeDistance[k])
          uv.push(uv[2 * k], uv[2 * k + 1], uv[2 * k], uv[2 * k + 1])
          for (let v = 0; v < 2; v++)
            col.push(col[3 * k], col[3 * k + 1], col[3 * k + 2])
          if (!i) continue
          // Every point of the segment is bounded below by the lowest
          // corner of the grid cells intersecting its bounding box.
          const prev = (k - COLS) * 3
          const x0 = terrainCell(grid.x, Math.min(x, pos[prev]))
          const x1 = terrainCell(grid.x, Math.max(x, pos[prev])) + 1
          const z0 = terrainCell(grid.z, Math.min(z, pos[prev + 2]))
          const z1 = terrainCell(grid.z, Math.max(z, pos[prev + 2])) + 1
          let floor = Math.min(y, pos[prev + 1])
          for (let j = z0; j <= z1; j++)
            for (let l = x0; l <= x1; l++)
              floor = Math.min(floor, heights.getY(j * grid.x.length + l))
          const bottom = (start + i * 2 + 1) * 3 + 1
          pos[bottom] = floor - 0.05
          pos[bottom - 6] = Math.min(pos[bottom - 6], floor - 0.05)
        }
        // Give the vertical face a non-degenerate texture coordinate.
        for (let v = start + 1; v < pos.length / 3; v += 2) {
          uv[2 * v] =
            uv[2 * v - 2] + (side * (pos[3 * v - 2] - pos[3 * v + 1])) / 3
        }
        appendGridIndices(idx, rows, 2, start, side < 0)
      }
    }

    const g = ribbonGeometry(pos, uv, col, idx)
    g.setAttribute(
      'aVergeDistance',
      new THREE.Float32BufferAttribute(vergeDistance, 1),
    )

    if (grassIndices.length) {
      this.shortGrass = new VergeGrass(
        g,
        grassIndices,
        this.seedFor('shortGrass'),
      )
    }

    const mat = assets.material('env/verge', () => {
      const material = matteTurf(
        turfGrade.apply(
          new THREE.MeshStandardMaterial({
            ...turfMaps(),
            color: TURF_ALBEDO_TRIM,
            vertexColors: true,
            roughness: 1,
            metalness: 0,
            envMapIntensity: 0.5,
            polygonOffset: true,
            polygonOffsetFactor: 1,
            polygonOffsetUnits: 1,
            dithering: true,
          }),
          {
            key: 'verge',
            albedoRetention: 0.48,
            stochasticTiling: true,
            shadow: 0x1e251d,
            mid: 0x364032,
            dry: 0x5a5e4a,
            dirt: 0x655840,
            // The mown stripes are the track a ride-on mower leaves behind.
            stripeMetres: 2.9,
            stripeAxis: 1,
            stripeAmount: 0.055,
            uvPerMetre: 1 / 3,
            macroA: 0.021,
            macroB: 0.0028,
            fine: 0.09,
          },
        ),
      )
      const gravelMaps = tiledMaps('env/gravelMaps', () => gravel.create({}))
      chainCompile(material, 'verge-height-blend', (shader) => {
        shader.uniforms.uVergeGravel = { value: gravelMaps.map }
        shader.uniforms.uVergeTurfTrim = {
          value: new THREE.Color(TURF_ALBEDO_TRIM),
        }
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            '#include <common>\nattribute float aVergeDistance;\nvarying float vVergeDistance;',
          )
          .replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\nvVergeDistance = aVergeDistance;',
          )
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
            varying float vVergeDistance;
            uniform sampler2D uVergeGravel;
            uniform vec3 uVergeTurfTrim;
            ${shoulderJoinGLSL}`,
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
            float fringeAmount = fringeAmountAt(vVergeDistance);
            float fringeGrass = 1.0;
            if (fringeAmount > 0.001) {
              vec4 stones = texture2D(uVergeGravel, vMapUv * 2.0);
              vec3 grass = turfTileColor.rgb * uVergeTurfTrim;
              vec4 edge = grassFringe(vMapUv * 3.0, vVergeDistance, stones, grass);
              fringeGrass = edge.a;
              diffuseColor.rgb = mix(diffuseColor.rgb, edge.rgb, fringeAmount);
            }`,
          )
          .replace(
            '// TURF_NORMAL_MAPPED',
            'normal = normalize(mix(normal, nonPerturbedNormal, fringeAmount * (1.0 - fringeGrass) * 0.65));',
          )
      })
      return material
    })
    mat.normalScale.set(1.4, 1.4)
    const mesh = new THREE.Mesh(g, mat)
    mat.userData.wetGround = 'grass'
    mesh.name = 'Verge'
    mesh.receiveShadow = true
    return mesh
  },
  _buildServiceRoad(this: Environment): THREE.Mesh {
    const c = this.circuit
    const n = c.samples.length
    const COLS = c.detail === 'low' ? 2 : 3
    const INNER = 3.2,
      OUTER = 7.9
    const pos = [],
      uv = [],
      col = [],
      idx: number[] = []
    let base = 0

    for (const side of [-1, 1]) {
      const runs = []
      let cur = null
      for (let r = 0; r <= n; r++) {
        const i = r % n
        const ix = this._ci(i, side)
        if (
          this.corr.skip[ix] ||
          (side < 0 && pitDepth(c.samples[i].s, c.length) > -pitTaper) ||
          this.corr.tail[ix] < OUTER + 1.5
        ) {
          cur = null
          continue
        }
        if (!cur) runs.push((cur = []))
        cur.push(i)
      }
      for (const fullRun of runs) {
        if (fullRun.length < 3) continue
        const run = c.detail === 'low'
          ? previewServiceRoadRun(this, side, fullRun)
          : fullRun
        const b0 = base
        for (const i of run) {
          const sm = c.samples[i]
          const ix = this._ci(i, side)
          const macro = seamlessFbm(
            (((sm.position.x * 0.008) % 1) + 1) % 1,
            (((sm.position.z * 0.008) % 1) + 1) % 1,
            { freq: 5, octaves: 3, seed: 617 },
          )
          for (let cix = 0; cix < COLS; cix++) {
            const t = side < 0 ? 1 - cix / (COLS - 1) : cix / (COLS - 1)
            const lat = side * (this.corr.barrier[ix] + lerp(INNER, OUTER, t))
            _v.copy(sm.position).addScaledVector(sm.right, lat)
            _v.y = this._vergeY(i, side, lat) + 0.035
            pos.push(_v.x, _v.y, _v.z)
            uv.push(lat / 4, sm.s / 4)
            const edge = 1 - Math.abs(t - 0.5) * 2
            const sh = (0.72 + macro * 0.44) * lerp(0.82, 1.06, edge)
            col.push(sh * 1.02, sh, sh * 0.97)
          }
        }
        appendGridIndices(idx, run.length, COLS, b0)
        base += run.length * COLS
      }
    }

    const g = ribbonGeometry(pos, uv, col, idx)

    const maps = tiledMaps('env/runoffMaps', () =>
      asphalt.create(trackAsphalt.runoff),
    )
    const mat = assets.material('env/serviceRoad', () => {
      const m = new THREE.MeshStandardMaterial({
        ...mapsToMaterial(maps),
        vertexColors: true,
        roughness: 1,
        metalness: 0,
        envMapIntensity: 0.45,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        dithering: true,
      })
      m.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
            roughnessFactor = mix(roughnessFactor, 1.0, 0.85);`,
          )
          .replace(
            '#include <lights_fragment_end>',
            `#include <lights_fragment_end>
            reflectedLight.directSpecular *= 0.12;
            reflectedLight.indirectSpecular *= 0.16;`,
          )
      }
      m.customProgramCacheKey = () => 'env-service-road'
      return m
    })
    const mesh = new THREE.Mesh(g, mat)
    mesh.name = 'ServiceRoad'
    mesh.receiveShadow = true
    return mesh
  },
}
