/**
 * Track surfaces: asphalt, painted lines and the start/finish line.
 */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { asphalt } from 'tinker-share/textures/road/asphalt'
import { paintedLine } from 'tinker-share/textures/road/paintedLine'
import {
  cloneMaps,
  mapsToMaterial,
  setRepeat,
} from 'tinker-share/textures/share/surface'
import { clamp, lerp, smoothstep } from 'tinker-share/lib/math'

import { UP, VERGE } from './layout'
import {
  ASPHALT_FRAG_AO,
  ASPHALT_FRAG_MAIN,
  ASPHALT_FRAG_MAP,
  ASPHALT_FRAG_NORMAL,
  ASPHALT_FRAG_ROUGH,
  ASPHALT_VERT_BEGIN,
  ASPHALT_VERT_HEAD,
} from './shaders'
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
export const circuitSurfacePart = {
  _trackMaterial(this: Circuit): THREE.MeshStandardMaterial {
    return assets.material('track/asphalt', () => {
      const maps = assets.get('track/asphaltMaps', () => {
        // 2048, NOT 1024. `coarse: 2.1` asks for 300 chippings across the 4 m
        // tile = a 13 mm SMA surface course. At 1024 that chip is 3.3 texels —
        // below what a worley cell can resolve, so the aggregate mipped away to
        // a flat grey felt and there was no visible surface texture at all three
        // metres from the lens. At 2048 it is 6.6 texels and reads.
        const m = cloneMaps(
          asphalt.create({
            size: 2048,
            wear: 0.24,
            coarse: 2.1,
            key: 'track/asphalt-race',
          }),
        )
        setRepeat(m, 1, 1)
        return m
      })
      const detail = assets.texture('track/detail', asphaltDetail.create)

      const mat = new THREE.MeshStandardMaterial({
        ...mapsToMaterial(maps),
        vertexColors: true,
        roughness: 1,
        metalness: 0,
        envMapIntensity: 0.8,
        dithering: true,
      })
      mat.normalScale.set(0.9, 0.9)

      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uDetail = { value: detail }
        shader.uniforms.uDetailScale = { value: 1 / DETAIL_WORLD_SIZE }
        // Hue drift now lives in the macro block (`age`), so the global tint is
        // only a nudge; anything stronger here fights it.
        shader.uniforms.uTint = { value: new THREE.Color(0.965, 1.0, 1.045) }
        // Tile-average albedo in LINEAR space — the centre the hex-tiling blend
        // restores variance around. `procedural.js` measures it at bake time.
        shader.uniforms.uMeanAlbedo = {
          value: (
            maps.meanColor ?? new THREE.Vector3(0.02, 0.02, 0.02)
          ).clone(),
        }
        // Arc-length window of the resurfaced section, metres (see _buildRoad).
        shader.uniforms.uRepave = {
          value: new THREE.Vector2(this._repaveA ?? 0, this._repaveB ?? 0),
        }

        shader.vertexShader = shader.vertexShader
          .replace('void main() {', ASPHALT_VERT_HEAD)
          .replace('#include <begin_vertex>', ASPHALT_VERT_BEGIN)

        shader.fragmentShader = shader.fragmentShader
          .replace('void main() {', ASPHALT_FRAG_MAIN)
          // Two rotated, differently scaled samples of the same asphalt tile,
          // cross-faded by world-space noise. Kills the 4 m periodicity that
          // otherwise reads as a chequerboard down a straight.
          .replace('#include <map_fragment>', ASPHALT_FRAG_MAP)
          .replace('#include <roughnessmap_fragment>', ASPHALT_FRAG_ROUGH)
          .replace('#include <normal_fragment_maps>', ASPHALT_FRAG_NORMAL)
          // THE AO CHANNEL WAS THE DIAMOND CROSSHATCH.
          //
          // `aoMap` is the same ORM texture as `roughnessMap`, but three samples
          // it in its own chunk with a PLAIN `texture2D( aoMap, vAoMapUv )` — no
          // LOD bias, no stochastic tiling, none of the care the albedo and the
          // normal get here. The AO channel is the deepest-contrast thing in the
          // whole tile (it goes to 0.66 in the voids between chippings) and it is
          // periodic at the 13 mm chip pitch, so from a broadcast tower it beat
          // against the pixel grid into a regular diamond lattice about a metre
          // across, painted over the tarmac, the racing line and everything else
          // on the road. It survived a flat albedo, a flat normal, a constant
          // roughness and `receiveShadow = false`, which is how it went three
          // rounds being blamed on the aggregate.
          //
          // Route it through the same hex-tiled, LOD-biased tap as the rest.
          .replace('#include <aomap_fragment>', ASPHALT_FRAG_AO)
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

    // The relaid section: 15 % of the lap, a different asphalt age. Read by the
    // shader as a uniform in metres of arc length; must not straddle s = 0.
    this._repaveA = L * 0.4
    this._repaveB = L * 0.55

    // 33 columns across the paved envelope, a verge column each side, and an
    // OVERHANG column 0.5 m further out sloping 4.5 cm down.
    //
    // The overhang exists to kill the 1-2 px olive line that ran along the whole
    // outboard track edge: the environment's run-off apron picks the surface up
    // at exactly hw + VERGE, and any sub-pixel disagreement between the two
    // ribbons there let the green verge behind them show through on the
    // highest-contrast edge in the frame. Tucking my own asphalt under theirs
    // means the worst case is asphalt-on-asphalt, never grass.
    const INNER = 33
    const cols = new Float32Array(INNER + 4)
    cols[0] = -(hw + VERGE + 0.5)
    cols[1] = -(hw + VERGE)
    for (let c = 0; c < INNER; c++)
      cols[c + 2] = (-1 + (2 * c) / (INNER - 1)) * hw
    cols[INNER + 2] = hw + VERGE
    cols[INNER + 3] = hw + VERGE + 0.5
    const cc = cols.length
    const rows = n + 1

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
    for (let r = 0; r < rows; r++) {
      const sm = this.samples[r % n]
      const s = r * this.step
      const w = sm.width
      const bk = brake[r % n]

      // Signed arc-length distance from the start/finish line, so the launch
      // rubber the whole grid lays down every start can be placed on it.
      const ds = s > L * 0.5 ? s - L : s
      const launch = smoothstep(-182, -140, ds) * smoothstep(78, 34, ds)

      for (let c = 0; c < cc; c++) {
        const lat = cols[c]
        const al = Math.abs(lat)
        tmp.copy(sm.position).addScaledVector(sm.right, lat)
        // The verge matches the run-off apron's own drop profile so there is no
        // step where environment.js picks the surface up; the overhang column
        // continues past it, deliberately lower so it always loses the depth
        // test to whatever the environment lays on top.
        const droop =
          clamp(VERGE / 22, 0, 1) * 0.85 * clamp((al - hw) / VERGE, 0, 1) +
          (al > hw + VERGE ? 0.045 : 0)
        tmp.y += this._crossSlope(sm, lat) - droop
        pos[pi++] = tmp.x
        pos[pi++] = tmp.y
        pos[pi++] = tmp.z
        uv[ui++] = lat / 4
        uv[ui++] = s / 4

        const dRacing = Math.abs(lat - sm.racing)
        // Rubber: a tight glossy core on the line, widening into a fan under
        // braking where twenty cars lock up in the same forty metres.
        // 2.4 m half-width, not 3.3: a 6.6 m band is wider than the racing
        // surface either side of the line, so it washed the whole road instead
        // of reading as a laid-in strip you could point at.
        const core = smoothstep(2.4, 0.5, dRacing)
        const fan = smoothstep(5.2, 1.2, dRacing) * bk
        const onSurface = smoothstep(w + 0.7, w - 0.6, al)
        const rub =
          clamp(core * 0.82 + fan * 0.85 + launch * 0.55, 0, 1) * onSurface

        // TRACK-WEAR CONTRAST IS A NARROW BAND, NOT A PAINT JOB.
        //
        // Only the rubber band is carried in vertex colour, and only because it
        // is 2.4-5.2 m wide — six to twelve columns, which Gouraud can actually
        // interpolate. `dust` (marbles) and `shoulder` used to live here too, on
        // ramps 0.4 m wide against a 0.42 m column pitch: one vertex resolved
        // the whole transition, so what should have been a soft dusty strip came
        // out as a razor-straight tonal STEP running diagonally across the road
        // just inboard of the white line. Both now come off `vWear.w` in the
        // fragment shader, where the ramp is exact at any distance.
        //
        // A photograph of an off-line strip is maybe 8-12 % lighter than the
        // rubbered-in line and a lot DULLER, so most of that contrast is
        // roughness, not albedo.
        // A GENTLE gate, not the effect. Round 4 baked the whole 34 % of the
        // racing line's contrast into vertex colour across a 0.42 m column
        // pitch, which is why it came out as a soft tonal gradient nobody could
        // point at — six columns cannot resolve an edge. The band's shape and
        // contrast are now built per pixel off `aWear.z` (see _trackMaterial);
        // this only carries the part that has to know about the mesh: where the
        // paved surface actually is, and the launch box off the start line.
        const shade = lerp(1, 0.88, rub)
        col[ci++] = shade
        col[ci++] = shade
        col[ci++] = shade * (1 + rub * 0.04)
        // aWear: x = rubber build-up, y = braking-zone intensity (lock-up
        // streaks), z = the racing line's own lateral offset / 8 (so the streaks
        // can be scattered about it), w = signed metres outboard of the track
        // limit — used for the analytic edge line AND the marble band.
        wear[wi++] = rub
        wear[wi++] = bk * onSurface
        wear[wi++] = sm.racing / 8
        wear[wi++] = al - w
      }
    }
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cc - 1; c++) {
        const a = r * cc + c,
          b = a + 1,
          d = a + cc,
          e = d + 1
        // Columns run along +right, rows along +tangent, right x tangent = +up,
        // so this is the winding that makes the road face the sky.
        idx.push(a, b, d, b, e, d)
      }
    }

    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    g.setAttribute('aWear', new THREE.BufferAttribute(wear, 4))
    g.setIndex(idx)
    g.computeVertexNormals()
    g.computeBoundingSphere()

    const mesh = new THREE.Mesh(g, this._trackMaterial())
    mesh.name = 'TrackSurface'
    mesh.receiveShadow = true
    mesh.castShadow = false
    mesh.matrixAutoUpdate = false
    return mesh
  },
  /**
   * Every flat painted marking except the grid: both edge lines, the pit entry
   * taper and the blue pit-exit line, merged into one mesh.
   */

  _buildLines(this: Circuit): THREE.Mesh {
    const n = this.samples.length
    const buf: RibbonBuffer = { pos: [], uv: [], col: [], idx: [], base: 0 }
    const tmp = new THREE.Vector3()

    /**
     * A painted stripe of `width` metres whose centre follows `latAt(s)`.
     * `rgb` may be a function (t, sm, lat) -> [r,g,b] so brightness can be
     * modulated along the lap.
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
        const ink = typeof rgb === 'function' ? rgb(r / span, sm, centre) : rgb
        for (const side of [-0.5, 0.5]) {
          const lat = centre + side * width
          tmp.copy(sm.position).addScaledVector(sm.right, lat)
          tmp.y += this._crossSlope(sm, lat) + 0.006
          buf.pos.push(tmp.x, tmp.y, tmp.z)
          buf.uv.push(side + 0.5, s / 2)
          buf.col.push(ink[0], ink[1], ink[2])
        }
      }
      for (let r = 0; r < rowsUsed.length - 1; r++) {
        const i0 = buf.base + r * 2,
          i1 = i0 + 1,
          i2 = i0 + 2,
          i3 = i0 + 3
        // Faces up whichever way the stripe runs; both windings are emitted for
        // the two-triangle quad by ordering on the +right column.
        buf.idx.push(i0, i1, i2, i1, i3, i2)
      }
      buf.base += rowsUsed.length * 2
    }

    const WHITE = [1, 1, 1]
    const BLUE = [0.2, 0.36, 0.86]

    // Continuous edge lines, their outer edge exactly on the track limit.
    //
    // WHITE PAINT IS NOT ONE VALUE. Where the racing line runs out to the track
    // limit — every corner exit — twenty cars a lap drive across the paint and
    // scrub it back toward the tarmac; everywhere else it stays bright. Driving
    // the ink off the racing line's own proximity to the edge gets that for free
    // and puts the variation in the right places on any layout.
    for (const side of [-1, 1]) {
      const ink = (_: number, sm: Sample): number[] => {
        const edge = side * (sm.width - 0.16)
        const crossed = smoothstep(2.8, 0.4, Math.abs(edge - sm.racing))
        const k = lerp(1, 0.66, crossed)
        return [k, k, k * 0.985]
      }
      // 16 cm in from the track limit, not 7: the kerb's inner lip lands at
      // `width - 0.04`, so at the old offset the kerb covered the edge line
      // completely and every kerbed corner had a kerb growing straight out of
      // bare tarmac with no track-limit line anywhere near it.
      stripe(
        0,
        this.length - 0.001,
        (_, sm) => side * (sm.width - 0.16),
        0.14,
        ink,
        1,
      )
    }

    // Pit entry: the racing surface's edge line peels away to the pit lane,
    // which environment.js starts at s = -420 and lat = -(halfWidth + 4).
    const entryA = this.wrapS(-640),
      entryB = this.wrapS(-430)
    stripe(
      entryA,
      entryB,
      (t, sm) =>
        lerp(-(sm.width - 0.07), -(this.halfWidth + 4.0), smoothstep(0, 1, t)),
      0.16,
      WHITE,
      1,
    )
    // Hatching between the two: three chevron-ish stripes.
    for (let hI = 0; hI < 3; hI++) {
      const a = this.wrapS(-620 + hI * 62)
      stripe(
        a,
        this.wrapS(a + 44),
        (t, sm) =>
          lerp(
            -(sm.width - 0.4),
            -(this.halfWidth + 3.0),
            smoothstep(0, 1, (hI + t) / 3.4),
          ),
        0.1,
        WHITE,
        1,
      )
    }
    // Pit exit: the blue line cars must not cross on their way back out.
    stripe(
      this.wrapS(150),
      this.wrapS(360),
      (t, sm) =>
        lerp(-(this.halfWidth + 4.0), -(sm.width + 0.4), smoothstep(0, 1, t)),
      0.18,
      BLUE,
      1,
    )

    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uv, 2))
    g.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3))
    g.setIndex(buf.idx)
    g.computeVertexNormals()
    g.computeBoundingSphere()

    const mat = assets.material('track/line', () => {
      const maps = assets.get('track/lineMaps', () => {
        const m = cloneMaps(
          paintedLine.create({
            size: 512,
            wear: 0.58,
            edgeDirt: 1,
            key: 'track/line-worn',
          }),
        )
        setRepeat(m, 1, 1)
        return m
      })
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

    // The line itself: a 0.6 m band across the full racing surface. It is
    // shorter than the sample step, so it has to be sampled continuously.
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
      for (let r = 0; r < rows - 1; r++) {
        for (let c = 0; c < COLS - 1; c++) {
          const a = r * COLS + c,
            b = a + 1,
            d = a + COLS,
            e = d + 1
          idx.push(a, b, d, b, e, d)
        }
      }
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
      geo.setIndex(idx)
      geo.computeVertexNormals()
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

    // Painted grid boxes, one atlas cell per slot, merged into a single mesh.
    //
    // ROWS MUST ADVANCE WITH s. They used to run the other way (`slot.s - along`
    // with `along` increasing), which reversed the triangle winding against the
    // road's, so all twenty boxes faced DOWN into the tarmac and were back-face
    // culled: the grid shot had twenty cars sitting on completely unmarked
    // asphalt. v is flipped instead, since v = 0 is the ahead end of the cell.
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
        for (let r = 0; r < ROWS - 1; r++) {
          for (let c = 0; c < COLS - 1; c++) {
            const a = base + r * COLS + c,
              b = a + 1,
              d = a + COLS,
              e = d + 1
            idx.push(a, b, d, b, e, d)
          }
        }
        base += ROWS * COLS
      }
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
      geo.setIndex(idx)
      geo.computeVertexNormals()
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
