/** Mown grass verge and service road ribbons. */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { gravel } from 'tinker-share/textures/terrain/gravel'
import shoulderJoinGLSL from '../../shaders/shoulderJoin.glsl?raw'
import { createFbm } from 'tinker-share/lib/textures/noise'
import { mapsToMaterial } from 'tinker-share/lib/textures/surface'
import { chainCompile } from 'tinker-share/lib/shaders/chainCompile'
import { clamp, lerp, smoothstep } from 'tinker-share/lib/math'
import { VERGE_DROP, _v } from '../environment/common'
import { appendGridIndices, ribbonGeometry } from '../geometry'
import { tiledMaps, trackAsphaltMaps } from '../materials'
import type { Environment } from '../environment'
import { pitSurfaceY, pitDepth, pitWidth, pitLayout } from './pitlane'
import { terrainCell, type TerrainGrid } from './terrainMesh'
import { VergeGrass } from './vergeGrass'
import {
  TURF_ALBEDO_TRIM,
  cornerRows,
  createTrackTurf,
  previewServiceRoadRun,
  rowSample,
} from './terrainShared'

const vergeNoise = createFbm({ freq: 6, octaves: 3, seed: 211 })
const fringeNoise = createFbm({ freq: 11, octaves: 2, seed: 823 })
const serviceNoise = createFbm({ freq: 5, octaves: 3, seed: 617 })
const SERVICE_INNER = 3.2
const SERVICE_OUTER = 7.9
// Sample the same triangle as sampleTerrainHeight, after building pads and
// woodland shading have finalised the field normals and colours.
function blendFieldEdge(
  g: THREE.BufferGeometry,
  weights: number[],
  grid: TerrainGrid,
) {
  const field = grid.mesh.geometry.attributes
  const { position, color, normal } = g.attributes
  const stride = grid.x.length
  const sample = new THREE.Vector3()
  const value = new THREE.Vector3()
  const tmp = new THREE.Vector3()
  for (let k = 0; k < weights.length; k++) {
    const weight = weights[k]
    if (!weight) continue
    const x = position.getX(k),
      z = position.getZ(k)
    const i = terrainCell(grid.x, x),
      j = terrainCell(grid.z, z)
    const u = clamp((x - grid.x[i]) / (grid.x[i + 1] - grid.x[i]), 0, 1)
    const v = clamp((z - grid.z[j]) / (grid.z[j + 1] - grid.z[j]), 0, 1)
    const a = j * stride + i
    const lower = u + v <= 1
    for (const attr of [color, normal]) {
      const src = attr === color ? field.color : field.normal
      sample
        .fromBufferAttribute(src, lower ? a : a + stride + 1)
        .multiplyScalar(Math.abs(1 - u - v))
      sample.addScaledVector(
        tmp.fromBufferAttribute(src, a + 1),
        lower ? u : 1 - v,
      )
      sample.addScaledVector(
        tmp.fromBufferAttribute(src, a + stride),
        lower ? v : 1 - u,
      )
      value.fromBufferAttribute(attr, k).lerp(sample, weight)
      if (attr === normal) value.normalize()
      attr.setXYZ(k, value.x, value.y, value.z)
    }
  }
}

export const vergePart = {
  _buildVerge(this: Environment) {
    const c = this.circuit
    const n = c.samples.length
    const hw = c.halfWidth
    const COLS = c.detail === 'low' ? 4 : 6
    const pos: number[] = []
    const uv: number[] = []
    const col: number[] = []
    const shoulder: number[] = []
    const fieldBlend: number[] = []
    const idx: number[] = []
    const grassIndices: number[] = []
    const roughGrassIndices: number[] = []
    const barrierOffsets: number[] = []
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
        const depth = side < 0 ? pitDepth(c, sm.s) : -pitLayout(c).taper
        const pit = depth > -pitLayout(c).taper
        const pavement = pit ? hw + pitWidth(depth, pitLayout(c).taper) : 0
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
        const macro = vergeNoise(
          (((sm.position.x * 0.011) % 1) + 1) % 1,
          (((sm.position.z * 0.011) % 1) + 1) % 1,
        )
        // The verge must not end exactly at `barrier + tail` all lap, or a hard
        // tonal cut leaves no terrain underneath in the fringe; `fray` only eats
        // inward, so it can never cross the barrier.
        const fray =
          0.55 +
          2.5 *
            fringeNoise(
              (((sm.position.x * 0.028) % 1) + 1) % 1,
              (((sm.position.z * 0.028) % 1) + 1) % 1,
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
          barrierOffsets.push(distance - shelf)
          // Match terrain UVs across the join. The gravel fringe still uses
          // the road-relative coordinates shared with the run-off apron.
          uv.push(_v.x / 3, _v.z / 3)
          shoulder.push(distance - inner, lat / 3, (r * c.step) / 3)
          fieldBlend.push(smoothstep(1, COLS - 2, column))
          const dirt = 1 - smoothstep(0.0, 0.18, t)
          const shade =
            stripe *
            (0.7 + macro * 0.36) *
            lerp(1.06, 0.93, clamp(t * 1.4, 0, 1))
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
        // Keep regularly mown grass inside the barrier and scatter taller
        // tufts on the less maintained outer verge.
        const innerColumn = side < 0 ? COLS - 3 : 0
        for (let row = 0; row < rowList.length - 1; row++) {
          const start = sideStart + row * (COLS - 1) * 6
          const first = start + innerColumn * 6
          for (let i = first; i < first + 12; i++) grassIndices.push(idx[i])
          const outer = side < 0 ? start : start + 12
          for (let i = outer; i < outer + (COLS - 3) * 6; i++)
            roughGrassIndices.push(idx[i])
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
          for (let v = 0; v < 2; v++) {
            shoulder.push(
              shoulder[3 * k],
              shoulder[3 * k + 1],
              shoulder[3 * k + 2],
            )
            fieldBlend.push(1)
          }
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
    g.setAttribute('aShoulder', new THREE.Float32BufferAttribute(shoulder, 3))

    if (grassIndices.length) {
      this.shortGrass = new VergeGrass(
        g,
        grassIndices,
        roughGrassIndices,
        barrierOffsets,
        [SERVICE_INNER, SERVICE_OUTER],
        this.seedFor('shortGrass'),
      )
    }

    const mat = assets.material('env/verge', () => {
      const material = createTrackTurf()
      material.polygonOffset = true
      material.polygonOffsetFactor = 1
      material.polygonOffsetUnits = 1
      const gravelMaps = tiledMaps('env/gravelMaps', () => gravel.create({}))
      chainCompile(material, 'verge-height-blend', (shader) => {
        shader.uniforms.uVergeGravel = { value: gravelMaps.map }
        shader.uniforms.uVergeTurfTrim = {
          value: new THREE.Color(TURF_ALBEDO_TRIM),
        }
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            '#include <common>\nattribute vec3 aShoulder;\nvarying vec3 vShoulder;',
          )
          .replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\nvShoulder = aShoulder;',
          )
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
            varying vec3 vShoulder;
            uniform sampler2D uVergeGravel;
            uniform vec3 uVergeTurfTrim;
            ${shoulderJoinGLSL}`,
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
            float fringeAmount = fringeAmountAt(vShoulder.x);
            float fringeGrass = 1.0;
            if (fringeAmount > 0.001) {
              vec4 stones = texture2D(uVergeGravel, vShoulder.yz * 2.0);
              vec3 grass = turfTileColor.rgb * uVergeTurfTrim;
              vec4 edge = grassFringe(vShoulder.yz * 3.0, vShoulder.x, stones, grass);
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
    const mesh = new THREE.Mesh(g, mat)
    mat.userData.wetGround = 'grass'
    mesh.name = 'Verge'
    mesh.receiveShadow = true
    return {
      mesh,
      finish: (terrain: TerrainGrid) => blendFieldEdge(g, fieldBlend, terrain),
    }
  },
  _buildServiceRoad(this: Environment): THREE.Mesh {
    const c = this.circuit
    const n = c.samples.length
    const COLS = c.detail === 'low' ? 2 : 3
    const pos = [],
      uv = [],
      col = [],
      across = [],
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
          (side < 0 && pitDepth(c, c.samples[i].s) > -pitLayout(c).taper) ||
          this.corr.tail[ix] < SERVICE_OUTER + 1.5
        ) {
          cur = null
          continue
        }
        if (!cur) runs.push((cur = []))
        cur.push(i)
      }
      for (const fullRun of runs) {
        if (fullRun.length < 3) continue
        const run =
          c.detail === 'low'
            ? previewServiceRoadRun(this, side, fullRun)
            : fullRun
        const b0 = base
        for (const i of run) {
          const sm = c.samples[i]
          const ix = this._ci(i, side)
          const macro = serviceNoise(
            (((sm.position.x * 0.008) % 1) + 1) % 1,
            (((sm.position.z * 0.008) % 1) + 1) % 1,
          )
          for (let cix = 0; cix < COLS; cix++) {
            const t = side < 0 ? 1 - cix / (COLS - 1) : cix / (COLS - 1)
            const lat =
              side *
              (this.corr.barrier[ix] + lerp(SERVICE_INNER, SERVICE_OUTER, t))
            _v.copy(sm.position).addScaledVector(sm.right, lat)
            _v.y = this._vergeY(i, side, lat) + 0.035
            pos.push(_v.x, _v.y, _v.z)
            uv.push(lat / 4, sm.s / 4)
            across.push(t)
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
    g.setAttribute(
      'aServiceAcross',
      new THREE.Float32BufferAttribute(across, 1),
    )

    const preview = c.detail === 'low'
    const materialKey = 'env/serviceRoad' + (preview ? '/preview' : '')
    const maps = trackAsphaltMaps('service', preview)
    const mat = assets.material(materialKey, () => {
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
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            '#include <common>\nattribute float aServiceAcross;\nvarying float vServiceAcross;',
          )
          .replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\nvServiceAcross = aServiceAcross;',
          )
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            '#include <common>\nvarying float vServiceAcross;',
          )
          .replace(
            '#include <map_fragment>',
            `#include <map_fragment>
            float edge = min(vServiceAcross, 1.0 - vServiceAcross);
            float aggregate = dot(sampledDiffuseColor.rgb, vec3(0.3, 0.6, 0.1));
            float dustyEdge = 1.0 - smoothstep(0.0, 0.14, edge + (aggregate - 0.12) * 0.55);
            float tyreOffset = abs(vServiceAcross - 0.5);
            float wornWheelPaths = 1.0 - smoothstep(0.02, 0.11, abs(tyreOffset - 0.18));
            diffuseColor.rgb *= mix(vec3(1.0), vec3(1.13, 1.04, 0.89), dustyEdge);
            diffuseColor.rgb *= 1.0 - wornWheelPaths * 0.14;`,
          )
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
