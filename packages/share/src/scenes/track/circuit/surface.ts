/**
 * Track surfaces: asphalt, painted lines and the start/finish line.
 */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { asphalt } from 'tinker-share/textures/road/asphalt'
import { trackAsphalt } from '../textures/surfaceOptions'
import { mapsToMaterial } from 'tinker-share/lib/textures/surface'
import { clamp, lerp, smoothstep } from 'tinker-share/lib/math'

import { UP, VERGE, vergeDroop } from './layout'
import { decimateSpan } from '../layout'
import {
  appendGridIndices,
  ribbonGeometry,
  stripGeometry,
} from '../world/geometry'
import { tiledMaps, trackAsphaltMaps } from '../world/materials'
import { createAsphaltNodeMaterial } from '../shaders/asphalt.tsl'

import {
  DETAIL_WORLD_SIZE,
  asphaltDetail,
} from 'tinker-share/textures/road/asphaltDetail'
import {
  GRID_BOX_L,
  GRID_BOX_W,
  GRID_COLS,
  GRID_ROWS,
  gridBox,
} from 'tinker-share/textures/decals/gridBox'
import type { Sample } from './types'
import type { Circuit } from '.'
function asphaltNoiseLattice(): THREE.DataTexture {
  const size = 512
  const pixels = new Uint8Array(size * size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
      pixels[y * size + x] = Math.round((value - Math.floor(value)) * 255)
    }
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RedFormat)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.minFilter = texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

// Share one longitudinal subdivision across the crown and both road edges.
function previewRoadRows(circuit: Circuit, tight = false): number[] {
  const { samples, step, halfWidth } = circuit
  const count = samples.length
  const pavedEdge = halfWidth + VERGE + 0.5
  const maxSpan = Math.max(1, Math.floor((tight ? 24 : 32) / step))
  const edgeTol = tight ? 0.03 : 0.08
  const heightTol = tight ? 0.008 : 0.018
  const widthTol = tight ? 0.05 : 0.12
  return decimateSpan(count, maxSpan, (start, i, end) => {
    const a = samples[start]
    const b = samples[end % count]
    const sample = samples[i]
    const t = (i - start) / (end - start)
    const centerError = Math.hypot(
      sample.position.x - lerp(a.position.x, b.position.x, t),
      sample.position.z - lerp(a.position.z, b.position.z, t),
    )
    const edgeError =
      pavedEdge *
      Math.hypot(
        sample.right.x - lerp(a.right.x, b.right.x, t),
        sample.right.z - lerp(a.right.z, b.right.z, t),
      )
    const heightError =
      Math.abs(sample.position.y - lerp(a.position.y, b.position.y, t)) +
      pavedEdge * 0.5 * Math.abs(sample.banking - lerp(a.banking, b.banking, t))
    const widthError = Math.abs(sample.width - lerp(a.width, b.width, t))
    return Math.max(
      (centerError + edgeError) / edgeTol,
      heightError / heightTol,
      widthError / widthTol,
    )
  })
}

export const circuitSurfacePart = {
  _trackMaterial(this: Circuit): THREE.Material {
    const suffix = this.detail === 'low' ? '/preview' : ''
    return assets.material('track/asphalt' + suffix, () => {
      // 2048, not 1024: `coarse: 2.1` puts 300 chippings across the 4 m tile
      // (13 mm SMA), so at 1024 each chip is 3.3 texels — below Worley
      // resolution and mips to flat grey — while 2048 gives 6.6 texels.
      const race = trackAsphalt.race
      const maps = tiledMaps('track/asphaltMaps' + suffix, () =>
        asphalt.create(
          this.detail === 'low'
            ? { ...race, size: 512, coarse: 0.55, key: race.key + suffix }
            : race,
        ),
      )
      const runoff = trackAsphaltMaps('runoff', this.detail === 'low')
      const detail = assets.texture('track/detail' + suffix, () =>
        asphaltDetail.create(this.detail === 'low' ? { size: 512 } : undefined),
      )
      const noise = assets.texture('track/noiseLattice', asphaltNoiseLattice)

      const mat = new THREE.MeshStandardMaterial({
        ...mapsToMaterial(maps),
        metalnessMap: null,
        vertexColors: true,
        roughness: 1,
        metalness: 0,
        envMapIntensity: 0.8,
        dithering: true,
      })
      mat.normalScale.set(0.9, 0.9)

      const rainUniforms = {
        uWetness: { value: 0 },
        uRainTime: { value: 0 },
      }
      mat.userData.rainUniforms = rainUniforms

      const tint = new THREE.Color(0.965, 1.0, 1.045)
      const meanAlbedo = (
        maps.meanColor ?? new THREE.Vector3(0.02, 0.02, 0.02)
      ).clone()
      const repave = new THREE.Vector2(this._repaveA ?? 0, this._repaveB ?? 0)
      const runoffEdge = this.halfWidth + VERGE + 0.5
      const detailScale = 1 / DETAIL_WORLD_SIZE
      const noiseLatticeTexel = 1 / noise.image.width

      const asphaltData = {
        runoffEdge,
        runoffMap: runoff.map,
        runoffNormal: runoff.normalMap,
        detail,
        detailScale,
        noiseLattice: noise,
        noiseLatticeTexel,
        tint,
        meanAlbedo,
        repave,
      }
      const nodeMat = createAsphaltNodeMaterial(mat, asphaltData, rainUniforms)
      mat.dispose()
      return nodeMat
    })
  },
  _buildRoad(this: Circuit): THREE.Mesh {
    const n = this.samples.length
    const hw = this.halfWidth
    const brake = this.brakeProfile!
    const L = this.length

    // Relaid section: 15 % of the lap with a different asphalt age, read by the
    // shader as arc-length metres; it must not straddle s = 0.
    this._repaveA = L * 0.4
    this._repaveB = L * 0.55

    // An odd number of columns preserves the road crown. Keep the verge and
    // overhang columns at both detail levels. The run-off apron
    // picks up at exactly hw + VERGE, so tucking our asphalt under it turns
    // sub-pixel seams that would show green into asphalt-on-asphalt.
    const INNER = this.detail === 'low' ? 3 : 7
    const cols = new Float32Array(INNER + 4)
    cols[0] = -(hw + VERGE + 0.5)
    cols[1] = -(hw + VERGE)
    for (let c = 0; c < INNER; c++)
      cols[c + 2] = (-1 + (2 * c) / (INNER - 1)) * hw
    cols[INNER + 2] = hw + VERGE
    cols[INNER + 3] = hw + VERGE + 0.5
    const cc = cols.length
    const rowIndices = previewRoadRows(this, this.detail !== 'low')
    const rows = rowIndices.length

    const pos = new Float32Array(rows * cc * 3)
    const uv = new Float32Array(rows * cc * 2)
    const col = new Float32Array(rows * cc * 3)
    const wear = new Float32Array(rows * cc * 4)
    const idx: number[] = []

    let pi = 0,
      ui = 0,
      ci = 0,
      wi = 0
    const tmp = new THREE.Vector3()
    for (let row = 0; row < rows; row++) {
      const r = rowIndices[row]
      const sm = this.samples[r % n]
      const s = r * this.step
      const w = sm.width
      const bk = brake[r % n]

      // Signed distance from start/finish so launch rubber lands on the grid.
      const ds = s > L * 0.5 ? s - L : s
      const launch = smoothstep(-182, -140, ds) * smoothstep(78, 34, ds)

      for (let c = 0; c < cc; c++) {
        const lat = cols[c]
        const al = Math.abs(lat)
        tmp.copy(sm.position).addScaledVector(sm.right, lat)
        // Verge matches the run-off apron's drop profile to avoid a step at the
        // seam; the overhang column sits lower so it loses the depth test to it.
        const droop = vergeDroop(hw, al) + (al > hw + VERGE ? 0.045 : 0)
        tmp.y += this._crossSlope(sm, lat) - droop
        pos[pi++] = tmp.x
        pos[pi++] = tmp.y
        pos[pi++] = tmp.z
        uv[ui++] = lat / 4
        uv[ui++] = s / 4

        const dRacing = Math.abs(lat - sm.racing)
        // Rubber: a tight glossy core on the line widening into a fan under
        // braking; 2.4 m half-width, not 3.3, because a 6.6 m band washed the whole road.
        const core = smoothstep(2.4, 0.5, dRacing)
        const fan = smoothstep(5.2, 1.2, dRacing) * bk
        const onSurface = smoothstep(w + 0.7, w - 0.6, al)
        const rub =
          clamp(core * 0.82 + fan * 0.85 + launch * 0.55, 0, 1) * onSurface

        // Only the 2.4-5.2 m rubber band (six to twelve columns) belongs in
        // vertex colour; narrower dust/shoulder ramps aliased at the 0.42 m column pitch.
        // This is a gentle gate for where the paved surface and launch box are;
        // shape and contrast come per pixel from `aWear.z`.
        const shade = lerp(1, 0.88, rub)
        col[ci++] = shade
        col[ci++] = shade
        col[ci++] = shade * (1 + rub * 0.04)
        // aWear: x = rubber, y = braking intensity, z = racing line offset / 8,
        // w = signed metres outboard of the track limit (edge line and marble band).
        wear[wi++] = rub
        wear[wi++] = bk * onSurface
        wear[wi++] = sm.racing / 8
        wear[wi++] = al - w
      }
    }
    // Columns run along +right and rows along +tangent; right x tangent = +up,
    // so this winding makes the road face the sky.
    appendGridIndices(idx, rows, cc)

    const g = ribbonGeometry(pos, uv, col, idx, { boundingSphere: true })
    g.setAttribute('aWear', new THREE.Float32BufferAttribute(wear, 4))

    const mesh = new THREE.Mesh(g, this._trackMaterial())
    mesh.name = 'TrackSurface'
    mesh.receiveShadow = true
    mesh.castShadow = false
    mesh.matrixAutoUpdate = false
    return mesh
  },
  _buildStartLine(this: Circuit): THREE.Group {
    const g = new THREE.Group()
    g.name = 'StartFinish'
    const tmp = new THREE.Vector3()

    // Start line: a 0.6 m band across the full surface, shorter than the sample
    // step, so it has to be sampled continuously.
    {
      const pos: number[] = [],
        uv: number[] = [],
        idx: number[] = []
      const rows = 2,
        COLS = 5
      for (let r = 0; r < rows; r++) {
        const s = this.wrapS(-0.3 + (r / (rows - 1)) * 0.6)
        const sm = this.sampleAt(s)
        for (let c = 0; c < COLS; c++) {
          const lat = (-1 + (2 * c) / (COLS - 1)) * sm.width
          tmp
            .copy(sm.position)
            .addScaledVector(sm.right, lat)
            .addScaledVector(UP, 0.007)
          tmp.y += this._crossSlope(sm, lat)
          pos.push(tmp.x, tmp.y, tmp.z)
          uv.push(c / (COLS - 1), r / (rows - 1))
        }
      }
      appendGridIndices(idx, rows, COLS)
      const geo = stripGeometry(pos, uv, idx)
      const mat = assets.material(
        'track/startline',
        () =>
          new THREE.MeshStandardMaterial({
            color: 0xf4f4ee,
            roughness: 0.66,
            metalness: 0,
            envMapIntensity: 0.8,
            polygonOffset: true,
            polygonOffsetFactor: -5,
            polygonOffsetUnits: -5,
          }),
      )
      const m = new THREE.Mesh(geo, mat)
      m.name = 'StartLine'
      m.receiveShadow = true
      g.add(m)
    }

    // Painted grid boxes, one atlas cell per slot, merged into one mesh; rows
    // must advance with s or the winding reverses against the road and boxes face down.
    // v is flipped because v = 0 is the ahead end of the cell.
    {
      const atlas = assets.texture('track/gridAtlas', gridBox.create)
      const pos: number[] = [],
        uv: number[] = [],
        idx: number[] = []
      let base = 0
      const ROWS = 4,
        COLS = 3
      for (let i = 0; i < 20; i++) {
        const slot = this.gridSlot(i)
        const cu = (i % GRID_COLS) / GRID_COLS,
          cv = Math.floor(i / GRID_COLS) / GRID_ROWS
        for (let r = 0; r < ROWS; r++) {
          const t = r / (ROWS - 1)
          const s = this.wrapS(slot.s + (t - 0.5) * GRID_BOX_L)
          const sm = this.sampleAt(s)
          for (let c = 0; c < COLS; c++) {
            const across = (c / (COLS - 1) - 0.5) * GRID_BOX_W
            const lat = slot.lateral + across
            tmp.copy(sm.position).addScaledVector(sm.right, lat)
            tmp.y += this._crossSlope(sm, lat) + 0.009
            pos.push(tmp.x, tmp.y, tmp.z)
            uv.push(cu + c / (COLS - 1) / GRID_COLS, cv + (1 - t) / GRID_ROWS)
          }
        }
        appendGridIndices(idx, ROWS, COLS, base)
        base += ROWS * COLS
      }
      const geo = stripGeometry(pos, uv, idx)
      const mat = assets.material(
        'track/gridbox',
        () =>
          new THREE.MeshStandardMaterial({
            map: atlas,
            transparent: true,
            depthWrite: false,
            roughness: 0.7,
            metalness: 0,
            envMapIntensity: 0.7,
            polygonOffset: true,
            polygonOffsetFactor: -6,
            polygonOffsetUnits: -6,
          }),
      )
      const m = new THREE.Mesh(geo, mat)
      m.name = 'GridBoxes'
      m.receiveShadow = true
      g.add(m)
    }

    return g
  },
}
