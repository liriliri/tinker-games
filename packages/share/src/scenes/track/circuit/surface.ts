/**
 * Track surfaces: asphalt, painted lines and the start/finish line.
 */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { asphalt } from 'tinker-share/textures/road/asphalt'
import { surfaceOptions, trackAsphalt } from '../textures/surfaceOptions'
import { paintedLine } from 'tinker-share/textures/road/paintedLine'
import { mapsToMaterial } from 'tinker-share/lib/textures/surface'
import isFn from 'licia/isFn'
import { clamp, lerp, smoothstep } from 'tinker-share/lib/math'

import { UP, VERGE, vergeDroop } from './layout'
import { appendGridIndices, ribbonGeometry, stripGeometry } from '../world/geometry'
import { tiledMaps } from '../world/materials'
import {
  ASPHALT_FRAG_AO,
  ASPHALT_FRAG_MAIN,
  ASPHALT_FRAG_MAP,
  ASPHALT_FRAG_NORMAL,
  ASPHALT_FRAG_SPLASH,
  ASPHALT_FRAG_ROUGH,
  ASPHALT_VERT_BEGIN,
  ASPHALT_VERT_HEAD,
} from '../shaders/asphalt'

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
import type { RibbonBuffer, Sample } from './types'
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
function previewRoadRows(circuit: Circuit): number[] {
  const { samples, step, halfWidth } = circuit
  const count = samples.length
  const pavedEdge = halfWidth + VERGE + 0.5
  const maxSpan = Math.max(1, Math.floor(32 / step))
  const rows = [0]

  function appendSpan(start: number, end: number): void {
    const a = samples[start]
    const b = samples[end % count]
    let split = -1
    let worstError = 1
    for (let i = start + 1; i < end; i++) {
      const sample = samples[i]
      const t = (i - start) / (end - start)
      const centerError = Math.hypot(
        sample.position.x - lerp(a.position.x, b.position.x, t),
        sample.position.z - lerp(a.position.z, b.position.z, t),
      )
      const edgeError = pavedEdge * Math.hypot(
        sample.right.x - lerp(a.right.x, b.right.x, t),
        sample.right.z - lerp(a.right.z, b.right.z, t),
      )
      const heightError =
        Math.abs(sample.position.y - lerp(a.position.y, b.position.y, t)) +
        pavedEdge * 0.5 * Math.abs(sample.banking - lerp(a.banking, b.banking, t))
      const widthError = Math.abs(sample.width - lerp(a.width, b.width, t))
      const error = Math.max(
        (centerError + edgeError) / 0.08,
        heightError / 0.018,
        widthError / 0.12,
      )
      if (error > worstError) {
        worstError = error
        split = i
      }
    }
    if (split < 0) {
      rows.push(end)
      return
    }
    appendSpan(start, split)
    appendSpan(split, end)
  }

  for (let start = 0; start < count; start += maxSpan)
    appendSpan(start, Math.min(start + maxSpan, count))
  return rows
}

export const circuitSurfacePart = {
  _trackMaterial(this: Circuit): THREE.MeshStandardMaterial {
    const suffix = this.compactMesh ? '/preview' : ''
    return assets.material('track/asphalt' + suffix, () => {
      // 2048, not 1024: `coarse: 2.1` puts 300 chippings across the 4 m tile
      // (13 mm SMA), so at 1024 each chip is 3.3 texels — below Worley
      // resolution and mips to flat grey — while 2048 gives 6.6 texels.
      const race = trackAsphalt.race
      const maps = tiledMaps('track/asphaltMaps' + suffix, () =>
        asphalt.create(
          this.compactMesh
            ? { ...race, size: 512, coarse: 0.55, key: race.key + suffix }
            : race,
        ),
      )
      const runoff = tiledMaps('env/runoffMaps', () =>
        asphalt.create(trackAsphalt.runoff),
      )
      const detail = assets.texture('track/detail', asphaltDetail.create)
      const noise = assets.texture('track/noiseLattice', asphaltNoiseLattice)

      const mat = new THREE.MeshStandardMaterial({
        ...mapsToMaterial(maps),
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

      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uRunoffEdge = { value: this.halfWidth + VERGE + 0.5 }
        shader.uniforms.uRunoffMap = { value: runoff.map }
        shader.uniforms.uRunoffNormal = { value: runoff.normalMap }
        shader.uniforms.uDetail = { value: detail }
        shader.uniforms.uNoiseLattice = { value: noise }
        shader.uniforms.uNoiseLatticeTexel = { value: 1 / noise.image.width }
        shader.uniforms.uDetailScale = { value: 1 / DETAIL_WORLD_SIZE }
        shader.uniforms.uWetness = rainUniforms.uWetness
        shader.uniforms.uRainTime = rainUniforms.uRainTime
        // Hue drift lives in the macro `age` block, so keep this tint a nudge or it fights it.
        shader.uniforms.uTint = { value: new THREE.Color(0.965, 1.0, 1.045) }
        // Tile-average albedo in linear space: the centre the hex-tiling blend restores variance around.
        shader.uniforms.uMeanAlbedo = {
          value: (
            maps.meanColor ?? new THREE.Vector3(0.02, 0.02, 0.02)
          ).clone(),
        }
        // Arc-length window of the resurfaced section, metres.
        shader.uniforms.uRepave = {
          value: new THREE.Vector2(this._repaveA ?? 0, this._repaveB ?? 0),
        }

        shader.vertexShader = shader.vertexShader
          .replace('void main() {', ASPHALT_VERT_HEAD)
          .replace('#include <begin_vertex>', ASPHALT_VERT_BEGIN)

        shader.fragmentShader = shader.fragmentShader
          .replace('void main() {', ASPHALT_FRAG_MAIN)
          // Two rotated, differently scaled samples of the asphalt tile,
          // cross-faded by world-space noise to break the 4 m chequerboard periodicity.
          .replace('#include <map_fragment>', ASPHALT_FRAG_MAP)
          .replace('#include <roughnessmap_fragment>', ASPHALT_FRAG_ROUGH)
          .replace('#include <normal_fragment_maps>', ASPHALT_FRAG_NORMAL)
          // `aoMap` shares the ORM texture but three samples it in its own chunk
          // with plain `texture2D` — no LOD bias or stochastic tiling — so its
          // 0.66-contrast voids at the 13 mm chip pitch beat into a diamond
          // lattice; route it through the same hex-tiled, LOD-biased tap.
          .replace('#include <aomap_fragment>', ASPHALT_FRAG_AO)
          .replace('#include <opaque_fragment>', ASPHALT_FRAG_SPLASH)
      }
      mat.customProgramCacheKey = () => 'apex-track-asphalt'
      return mat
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
    const INNER = this.compactMesh ? 3 : 33
    const cols = new Float32Array(INNER + 4)
    cols[0] = -(hw + VERGE + 0.5)
    cols[1] = -(hw + VERGE)
    for (let c = 0; c < INNER; c++)
      cols[c + 2] = (-1 + (2 * c) / (INNER - 1)) * hw
    cols[INNER + 2] = hw + VERGE
    cols[INNER + 3] = hw + VERGE + 0.5
    const cc = cols.length
    const rowIndices = this.compactMesh ? previewRoadRows(this) : undefined
    const rows = rowIndices?.length ?? n + 1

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
      const r = rowIndices?.[row] ?? row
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
  /**
   * Track edge lines. The pit lane owns its taper markings.
   */

  _buildLines(this: Circuit): THREE.Mesh {
    const n = this.samples.length
    const buf: RibbonBuffer = { pos: [], uv: [], col: [], idx: [], base: 0 }
    const tmp = new THREE.Vector3()

    /**
     * A painted stripe of `width` metres centred on `latAt(s)`; `rgb` may be a
     * function of (t, sm, lat) to modulate brightness along the lap.
     */
    const stripe = (
      sA: number,
      sB: number,
      latAt: (t: number, sm: Sample) => number,
      width: number,
      rgb:
        | readonly number[]
        | ((t: number, sm: Sample, lat: number) => readonly number[]),
      everySample = 1,
    ): void => {
      const iA = Math.round(this.wrapS(sA) / this.step)
      const span = Math.max(
        2,
        Math.round(
          ((this.wrapS(sB) - this.wrapS(sA) + this.length) % this.length) /
            this.step,
        ),
      )
      const rowsUsed: number[] = []
      for (let r = 0; r <= span; r += everySample) rowsUsed.push(r)
      if (rowsUsed[rowsUsed.length - 1] !== span) rowsUsed.push(span)

      for (const r of rowsUsed) {
        const sm = this.samples[(iA + r) % n]
        const s = (iA + r) * this.step
        const centre = latAt(r / span, sm)
        const ink = isFn(rgb) ? rgb(r / span, sm, centre) : rgb
        for (const side of [-0.5, 0.5]) {
          const lat = centre + side * width
          tmp.copy(sm.position).addScaledVector(sm.right, lat)
          tmp.y += this._crossSlope(sm, lat) + 0.006
          buf.pos.push(tmp.x, tmp.y, tmp.z)
          buf.uv.push(side + 0.5, s / 2)
          buf.col.push(ink[0], ink[1], ink[2])
        }
      }
      // Faces up whichever way the stripe runs.
      appendGridIndices(buf.idx, rowsUsed.length, 2, buf.base)
      buf.base += rowsUsed.length * 2
    }

    // Continuous edge lines with the outer edge exactly on the track limit;
    // ink fades where the racing line runs near it, as cars scrub paint back to tarmac.
    for (const side of [-1, 1]) {
      const ink = (_: number, sm: Sample): number[] => {
        const edge = side * (sm.width - 0.16)
        const crossed = smoothstep(2.8, 0.4, Math.abs(edge - sm.racing))
        const k = lerp(1, 0.66, crossed)
        return [k, k, k * 0.985]
      }
      // 16 cm inside the track limit, not 7: the kerb's inner lip lands at
      // `width - 0.04` and would cover the edge line.
      stripe(
        0,
        this.length - 0.001,
        (_, sm) => side * (sm.width - 0.16),
        0.14,
        ink,
        1,
      )
    }

    const g = ribbonGeometry(buf.pos, buf.uv, buf.col, buf.idx, {
      boundingSphere: true,
    })

    const mat = assets.material('track/line', () => {
      const maps = tiledMaps('track/lineMaps', () =>
        paintedLine.create(surfaceOptions.lines),
      )
      const mm = new THREE.MeshStandardMaterial({
        ...mapsToMaterial(maps),
        vertexColors: true,
        roughness: 1,
        metalness: 0,
        envMapIntensity: 0.7,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      })
      mm.normalScale.set(0.4, 0.4)
      return mm
    })

    const mesh = new THREE.Mesh(g, mat)
    mesh.name = 'TrackLines'
    mesh.receiveShadow = true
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
      const rows = 3,
        COLS = 13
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
      const ROWS = 11,
        COLS = 7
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
