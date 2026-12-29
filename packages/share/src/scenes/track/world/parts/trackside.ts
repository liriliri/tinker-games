import { hoardBackTexture } from '../environment/staticTextures'
import { boardOptions, trackBoardKeys } from '../../textures/boardOptions'
/** Barriers, hoardings, catch fence and tyre walls along the run-off edge. */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import {
  ARMCO_PROFILE,
  CONCRETE_WALL_PROFILE,
} from 'tinker-share/models/environments/trackside/share/barrierProfiles'
import { tracksidePostParts } from 'tinker-share/models/environments/trackside/share/tracksidePost'
import {
  TECPRO_BLOCK_PITCH,
  tecProBlockGeometry,
  tecProMaterial,
} from 'tinker-share/models/environments/trackside/tecProBlock'
import { tyreStackPart } from 'tinker-share/models/environments/trackside/tyreStack'
import { mapsToMaterial } from 'tinker-share/lib/textures/surface'
import { concreteMaps, railMaps } from 'tinker-share/lib/models/surfaces'

import { clamp, lerp, smoothstep } from 'tinker-share/lib/math'
import { decimateSpan } from '../../layout'
import {
  type EmitColumn,
  type MeshBucket,
  type RailPostPlacement,
  type TecproPlacement,
  type TrackRibbonRow,
  type TracksidePost,
  CHUNKS,
  FENCE_POST_SPACING,
  FENCE_TILE,
  HOARD_H,
  HOARD_REPEAT,
  TECPRO,
  TYRES,
  WALL,
  instancedMesh,
  _col,
  _m,
  _one,
  _q,
  _qb,
  _v,
  _v2,
} from '../environment/common'
import { UP } from '../../circuit/layout'
import { appendGridIndices, ribbonGeometry } from '../geometry'

import { boardMaterial, fenceTexture } from '../environment/textures'
import { laneLength, pitStart, pitTaper } from './pitlane'
import type { Environment } from '../environment'

const PIT_FENCE_SETBACK = 40 // distance beyond the racing surface, behind the garages

const TECPRO_INSET = 0.56
const TYRE_INSET = 0.56
const TYRE_ROW_SPACING = 0.74
const TYRE_BELT_CLEARANCE = 0.06
const TYRE_FRONT_INSET = TYRE_INSET + TYRE_ROW_SPACING
const TYRE_FRONT_STAGGER = 0.38
const _railNext = new THREE.Vector3()

const TYRE_DETAIL_DISTANCE = 90
const TYRE_LOD_CHUNK_LENGTH = 24

function addTyreLod(
  parent: THREE.Group,
  stacks: readonly THREE.Matrix4[],
  name: string,
  bands?: {
    name: string
    matrices: readonly THREE.Matrix4[]
    colours: readonly number[]
  },
) {
  const lod = new THREE.LOD()
  const bounds = new THREE.Box3()
  const position = new THREE.Vector3()
  for (const matrix of stacks) {
    bounds.expandByPoint(position.setFromMatrixPosition(matrix))
  }
  bounds.getCenter(lod.position)

  const localize = (matrices: readonly THREE.Matrix4[]) =>
    matrices.map((matrix) =>
      matrix
        .clone()
        .setPosition(position.setFromMatrixPosition(matrix).sub(lod.position)),
    )
  const localStacks = localize(stacks)
  const shadow = { name, castShadow: true, receiveShadow: true }
  const low = new THREE.Group()
  const high = new THREE.Group()
  const minimal = tyreStackPart('minimal')
  const detailed = tyreStackPart(bands ? 'detailedUnpaintedTyres' : 'detailed')
  low.add(
    instancedMesh(minimal.geometry, minimal.material, localStacks, shadow),
  )
  high.add(
    instancedMesh(detailed.geometry, detailed.material, localStacks, shadow),
  )
  if (bands) {
    const band = tyreStackPart('band')
    const paintedTyre = tyreStackPart('detailedPaintedTyre')
    const options = {
      name: bands.name,
      castShadow: true,
      receiveShadow: true,
      colours: bands.colours,
    }
    low.add(
      instancedMesh(
        band.geometry,
        band.material,
        localize(bands.matrices),
        options,
      ),
    )
    high.add(
      instancedMesh(
        paintedTyre.geometry,
        paintedTyre.material,
        localStacks,
        options,
      ),
    )
  }
  lod.addLevel(high, 0)
  lod.addLevel(low, TYRE_DETAIL_DISTANCE, 0.1)
  high.visible = false
  parent.add(lod)
}

/** Align a module to the same segment as the rail, including changes in setback. */
function placeBarrierModule(
  env: Environment,
  i: number,
  side: number,
  along: number,
  inset: number,
): void {
  const c = env.circuit
  const direction = along < 0 ? -1 : 1
  const j = (i + direction + c.samples.length) % c.samples.length
  const a = c.samples[i]
  const b = c.samples[j]
  const latA = side * env._outerBarrierWidth(i, side)
  const latB = side * env._outerBarrierWidth(j, side)
  _v.copy(a.position).addScaledVector(a.right, latA)
  _railNext.copy(b.position).addScaledVector(b.right, latB)
  const dx = (_railNext.x - _v.x) * direction
  const dz = (_railNext.z - _v.z) * direction
  const length = Math.hypot(dx, dz)
  const t = Math.min(1, Math.abs(along) / c.step)
  _v.lerp(_railNext, t)
  _v.x += (dz / length) * side * inset
  _v.z -= (dx / length) * side * inset
  _v.y = lerp(env._vergeY(i, side, latA), env._vergeY(j, side, latB), t)
  _q.setFromAxisAngle(UP, Math.atan2(dz * side, -dx * side))
}

function barrierFaceOffset(type: number): number {
  // The collision edge already has 18 cm of padding.
  if (type === TYRES) return TYRE_FRONT_INSET + TYRE_BELT_CLEARANCE + 0.25
  if (type === TECPRO) return TECPRO_INSET + 0.11
  return 0
}

export const tracksidePart = {
  /** Innermost barrier/pit-wall lateral offset from the centreline on `side`. */
  barrierLimit(this: Environment, s: number, side: number): number {
    const c = this.circuit
    const n = this.corr.n
    const f = c.wrapS(s) / c.step
    const i0 = Math.floor(f) % n
    const i1 = (i0 + 1) % n
    const inner = (i: number): number => {
      const ix = this._ci(i, side)
      // Pit wall sits along -(hw + 1.6) with a 0.27 m contact radius.
      if (this.corr.skip[ix]) return c.halfWidth + 1.33
      return (
        this._outerBarrierWidth(i, side) - barrierFaceOffset(this.corr.type[ix])
      )
    }
    return Math.min(inner(i0), inner(i1))
  },
  _outerBarrierWidth(this: Environment, i: number, side: number): number {
    const c = this.circuit
    const width = this.corr.barrier[this._ci(i, side)]
    if (side > 0) return width
    const pitDistance = c.wrapS(c.samples[i].s - pitStart + pitTaper)
    const pitShift =
      smoothstep(0, pitTaper, pitDistance) *
      (1 -
        smoothstep(
          laneLength + pitTaper,
          laneLength + 2 * pitTaper,
          pitDistance,
        ))
    return lerp(width, c.halfWidth + PIT_FENCE_SETBACK, pitShift)
  },
  _buildTrackside(this: Environment): THREE.Group {
    const c = this.circuit
    const n = c.samples.length
    const group = new THREE.Group()
    group.name = 'Trackside'

    const wallMat = assets.material(
      'env/barrierConcrete',
      () =>
        new THREE.MeshStandardMaterial({
          ...mapsToMaterial(concreteMaps()),
          color: 0xc6cbd0,
          roughness: 1,
          metalness: 0,
          envMapIntensity: 0.55,
          side: THREE.DoubleSide,
        }),
    )
    const railMat = assets.material('env/armco', () => {
      const m = new THREE.MeshStandardMaterial({
        map: railMaps().map,
        vertexColors: true,
        // Galvanised W-beam, not chrome: it must not be the brightest thing in frame.
        color: 0xaab1b8,
        roughness: 0.62,
        metalness: 0.68,
        envMapIntensity: 0.62,
        /**
         * Double sided: an elevated camera outside a corner sees the near-side
         * barrier from behind, where back-face culling would leave only the fence masts.
         */
        side: THREE.DoubleSide,
      })
      // Each panel joint is a 20 mm dark line plus a lap shadow; without them the ribbon has no rhythm.
      m.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
          // Filter before wrapping the phase. Conserve the average darkness
          // of subpixel seams and bolts instead of switching them on and off.
          float railMark(float phase, float width) {
            float span = max(width, fwidth(phase));
            float d = abs(fract(phase + 0.5) - 0.5);
            float mark = (1.0 - smoothstep(0.0, span, d)) * width / span;
            return mix(mark, width, smoothstep(0.25, 0.5, span));
          }`,
          )
          .replace(
            '#include <map_fragment>',
            `
            // Brush along the rail. Its cross-section already supplies the normals.
            vec3 brushed = texture2D(map, vMapUv.yx * vec2(0.36, 0.24)).rgb;
            diffuseColor.rgb *= mix(vec3(0.60), brushed, 0.18);
            float joint = railMark(vMapUv.x / 6.4, 0.0095);
            float bolt = railMark(vMapUv.x * 1.25, 0.04);
            float row = railMark(vMapUv.y * 0.539 - 0.30, 0.03);
            diffuseColor.rgb *= (1.0 - 0.41 * joint) * (1.0 - 0.26 * bolt * row);
            // W-beam panels weather at different rates and the bottom 300 mm
            // stays soiled by runoff. vMapUv.y is metres * 3.2 from the ground;
            // vMapUv.x is metres * 1.6 along the run.
            float apexPnl = floor( vMapUv.x / 6.4 );
            float apexAge = fract( sin( apexPnl * 12.9898 ) * 43758.5453 );
            diffuseColor.rgb *= 0.88 + 0.20 * apexAge;
            float apexSoil = 1.0 - smoothstep( 0.35, 1.35, vMapUv.y );
            float apexStreak = 0.62 + 0.15 * apexAge;
            diffuseColor.rgb = mix( diffuseColor.rgb,
              diffuseColor.rgb * vec3( 0.62, 0.58, 0.52 ), apexSoil * 0.80 * apexStreak );
            float apexRust = smoothstep( 0.90, 1.0, apexAge )
              * railMark(vMapUv.x * 1.25, 0.14) * ( 1.0 - smoothstep( 1.4, 2.8, vMapUv.y ) );
            diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.26, 0.16, 0.10 ), apexRust * 0.26 );`,
          )
      }
      m.customProgramCacheKey = () => 'apex-armco-joints-weather'
      return m
    })
    const hoardMaterials = trackBoardKeys.map((key) =>
      boardMaterial(`${key}/material`, key, boardOptions[key]),
    )
    const sponsorSamples = Math.max(1, Math.round(72 / c.step))
    const hoardBackMat = assets.material('env/hoardingBack', () => {
      const t = hoardBackTexture()
      t.repeat.set(HOARD_REPEAT / 1.2, 1)
      return new THREE.MeshStandardMaterial({
        map: t,
        color: 0xffffff,
        roughness: 0.78,
        metalness: 0.25,
        envMapIntensity: 0.6,
        side: THREE.BackSide,
      })
    })
    const fenceTex = fenceTexture()
    // The fence must be blended, not alpha-tested: coverage is ~22 %, so lower mips
    // average to alpha ≈ 0.22, and any alphaTest either erases it past ~15 m or
    // turns them into a solid grey wall.
    const fenceMat = assets.material('env/fenceMat', () => {
      const m = new THREE.MeshStandardMaterial({
        // Alpha is wire coverage; green is its colour (~0.2 after sRGB decode).
        map: fenceTex,
        alphaTest: 0.012,
        transparent: true,
        depthWrite: false,
        opacity: 1.0,
        side: THREE.DoubleSide,
        roughness: 0.66,
        metalness: 0.35,
        // The wire must stay low-contrast against grass and sky; at 22 % coverage
        // over grass it blends to under 2 %.
        color: 0x4a5056,
        envMapIntensity: 0.3,
      })
      // `fwidth(vMapUv) * CELLS_PER_TILE` is how many 50 mm apertures a pixel
      // covers, self-antialiased in focus. A distance-only ramp (5..34 m) cannot
      // work: it returns the tile's area average (~0.18), whereas a real fence becomes ~0.75.
      m.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            '#include <common>\nvarying vec3 vApexNrm;\nvarying vec3 vApexView;',
          )
          .replace(
            '#include <project_vertex>',
            '#include <project_vertex>\nvApexView = -mvPosition.xyz;\n' +
              'vApexNrm = normalize( normalMatrix * normal );',
          )
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            '#include <common>\nvarying vec3 vApexNrm;\nvarying vec3 vApexView;',
          )
          .replace(
            '#include <alphatest_fragment>',
            `
            float apexCells = max( fwidth( vMapUv.x ), fwidth( vMapUv.y ) ) * 16.0;
            float apexCov = diffuseColor.a;
            apexCov *= smoothstep( 0.028, 0.150, apexCells );
            float apexObl = 1.0 / max( 0.26, abs( dot( normalize( vApexView ), normalize( vApexNrm ) ) ) );
            float apexFar = 1.0 + 2.1 * smoothstep( 0.50, 3.20, apexCells );
            float apexLayers = clamp( apexObl * apexFar, 1.0, 7.0 );
            diffuseColor.a = 1.0 - pow( max( 0.0, 1.0 - apexCov ), apexLayers );
            #include <alphatest_fragment>`,
          )
      }
      m.customProgramCacheKey = () => 'apex-catchfence-footprint'
      return m
    })
    const fenceRailMat = assets.material(
      'env/fenceRail',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0x676d73,
          roughness: 0.58,
          metalness: 0.8,
          envMapIntensity: 0.55,
          side: THREE.DoubleSide,
        }),
    )

    const per = Math.ceil(n / CHUNKS)
    const ground = { height: 0, grass: 0, gravel: 0 }
    const posts: TracksidePost[] = [],
      tec: TecproPlacement[] = [],
      rails: RailPostPlacement[] = []

    for (let ch = 0; ch < CHUNKS; ch++) {
      const i0 = ch * per
      const i1 = Math.min(n, i0 + per)
      const concrete: MeshBucket = { pos: [], uv: [], idx: [], base: 0 }
      if (i0 >= i1) break
      const rail: MeshBucket = { pos: [], uv: [], col: [], idx: [], base: 0 }
      const ads = hoardMaterials.map((): MeshBucket => ({
        pos: [],
        uv: [],
        idx: [],
        base: 0,
      }))
      const fen: MeshBucket = { pos: [], uv: [], idx: [], base: 0 }
      const frail: MeshBucket = { pos: [], uv: [], col: [], idx: [], base: 0 }

      for (const side of [-1, 1]) {
        const rows: TrackRibbonRow[] = []
        for (let i = i0; i <= i1; i++) {
          const idx = i % n
          const ix = this._ci(idx, side)
          const sm = c.samples[idx]
          // The exterior fence stays closed while the separate pit divider leaves
          // room to turn into and out of the lane at its ends.
          const width = this._outerBarrierWidth(idx, side)
          const pitShifted = width > this.corr.barrier[ix]
          const lat = side * width
          _v.copy(sm.position).addScaledVector(sm.right, lat)
          if (pitShifted) {
            this.sampleDrivingGround(sm.s, lat, ground)
            _v.y = ground.height - 0.04
          } else {
            _v.y = this._vergeY(idx, side, lat)
          }
          rows.push({
            p: _v.clone(),
            r: sm.right,
            s: (i - i0) * c.step,
            sa: i * c.step,
            type: pitShifted ? WALL : this.corr.type[ix],
            i: idx,
          })
        }

        const previewRows = (
          list: TrackRibbonRow[],
          mustKeep?: Set<TrackRibbonRow>,
        ): TrackRibbonRow[] => {
          if (this.circuit.detail !== 'low' || list.length <= 2) return list
          const maxSpan = Math.max(1, Math.floor(24 / c.step))
          return decimateSpan(list.length - 1, maxSpan, (start, k, end) => {
            const a = list[start]
            const b = list[end]
            const row = list[k]
            if (mustKeep?.has(row)) return Infinity
            const span = b.sa - a.sa
            const t = span > 1e-6 ? (row.sa - a.sa) / span : 0
            const posError = Math.hypot(
              row.p.x - lerp(a.p.x, b.p.x, t),
              row.p.z - lerp(a.p.z, b.p.z, t),
            )
            const heightError = Math.abs(row.p.y - lerp(a.p.y, b.p.y, t))
            const dirError = Math.hypot(
              row.r.x - lerp(a.r.x, b.r.x, t),
              row.r.z - lerp(a.r.z, b.r.z, t),
            )
            return Math.max(
              posError / 0.15,
              heightError / 0.05,
              dirError / 0.04,
            )
          }).map((k) => list[k])
        }

        const emit = (
          target: MeshBucket,
          rows: TrackRibbonRow[],
          colsFor: (row: TrackRibbonRow) => EmitColumn[],
          withColour: boolean,
          mustKeep?: Set<TrackRibbonRow>,
        ): void => {
          rows = previewRows(rows, mustKeep)
          if (rows.length < 2) return
          const b0 = target.base
          const nc = colsFor(rows[0]).length
          for (const row of rows) {
            const cols = colsFor(row)
            const outward = _v2.copy(row.r).multiplyScalar(side)
            for (let k = 0; k < nc; k++) {
              const [o, h, u, vv, abs] = cols[k]
              _v.copy(row.p).addScaledVector(outward, o)
              _v.y = row.p.y + h
              target.pos.push(_v.x, _v.y, _v.z)
              target.uv.push((abs ? row.sa : row.s) * u, vv)
              if (withColour) {
                // Corrugation AO must darken the valleys: a W-beam's troughs sit in their own shadow.
                const tone =
                  (0.72 + 0.34 * clamp(o / 0.11, 0, 1)) *
                  (h < 0.24 ? 0.86 : 1.0)
                target.col!.push(tone, tone, tone * 1.01)
              }
            }
          }
          // Columns run along +right, so this winding faces -right; flip it on the left-hand side.
          appendGridIndices(target.idx, rows.length, nc, b0, side < 0)
          target.base += rows.length * nc
        }

        for (let i = 1; i < rows.length; i++) {
          const a = rows[i - 1]
          const b = rows[i]
          const aOffset = -side * barrierFaceOffset(a.type)
          const bOffset = -side * barrierFaceOffset(b.type)
          this.barrierContacts.add(
            a.p.x + a.r.x * aOffset,
            a.p.z + a.r.z * aOffset,
            b.p.x + b.r.x * bOffset,
            b.p.z + b.r.z * bOffset,
            0.18,
          )
        }
        // Split at the midpoint between different barrier types. Keep the
        // full W profile right up to the square concrete terminal.
        const wall = CONCRETE_WALL_PROFILE
        const [back, top] = wall[wall.length - 1]
        const [lip, lipHeight] = wall[wall.length - 2]
        const steel: EmitColumn[] = this.circuit.detail === 'low'
          ? [
              [0.11, -0.12, 1.6, 0, true],
              [0.11, 1.19, 1.6, 1.19 * 3.2, true],
            ]
          : ARMCO_PROFILE.map(([o, h], k) => [
              o,
              k === 0 ? -0.12 : h,
              1.6,
              h * 3.2,
              true,
            ])
        const face: EmitColumn[] = this.circuit.detail === 'low'
          ? [
              [0.0, -0.12, 0.5, 0, true],
              [lip, lipHeight, 0.5, lipHeight * 0.5, true],
            ]
          : wall
              .slice(0, -1)
              .map(([o, h], k) => [o, k === 0 ? -0.12 : h, 0.5, h * 0.5, true])
        const terminal: EmitColumn[] = face.map(([, h, u, v, abs]) => [
          0,
          h,
          u,
          v,
          abs,
        ])
        const cap = (row: TrackRibbonRow) => {
          const base = concrete.base
          for (const o of [0, back]) {
            for (const h of [-0.12, o === 0 ? lipHeight : top]) {
              _v.copy(row.p).addScaledVector(row.r, side * o)
              concrete.pos.push(_v.x, row.p.y + h, _v.z)
              concrete.uv.push(o * 0.5, h * 0.5)
            }
          }
          appendGridIndices(concrete.idx, 2, 2, base)
          concrete.base += 4
        }
        let run = [rows[0]]
        const ends = new Set<TrackRibbonRow>()
        const flush = () => {
          if (run[0].type !== WALL) {
            emit(rail, run, () => steel, true)
            return
          }
          emit(
            concrete,
            run,
            (row) => (ends.has(row) ? terminal : face),
            false,
            ends,
          )
          // Duplicate the top corners for a crisp break in the normals.
          emit(
            concrete,
            run,
            (row) => [
              [ends.has(row) ? 0 : lip, lipHeight, 0.5, 0, true],
              [back, top, 0.5, 0.22, true],
            ],
            false,
            ends,
          )
          emit(
            concrete,
            run,
            () => [
              [back, top, 0.5, top * 0.5, true],
              [back, -0.12, 0.5, -0.06, true],
            ],
            false,
          )
        }
        for (let j = 1; j < rows.length; j++) {
          const a = rows[j - 1],
            b = rows[j]
          if ((a.type === WALL) !== (b.type === WALL)) {
            const at = (t: number): TrackRibbonRow => ({
              ...a,
              p: a.p.clone().lerp(b.p, t),
              r: a.r.clone().lerp(b.r, t).normalize(),
              sa: lerp(a.sa, b.sa, t),
            })
            const joint = at(0.5)
            const inset = Math.min(0.4, 0.3 / a.p.distanceTo(b.p))
            ends.add(joint)
            cap(joint)
            if (a.type === WALL) run.push(at(0.5 - inset))
            run.push(joint)
            flush()
            run = [{ ...joint, type: b.type }]
            ends.add(run[0])
            if (b.type === WALL) run.push(at(0.5 + inset))
          }
          run.push(b)
        }
        flush()
        // Keep the boards in front of the rail profile, with readable UVs on both sides.
        const uAd = (side > 0 ? -1 : 1) / HOARD_REPEAT
        const boardBottom = 0.16
        const boardOffset = -0.035
        for (let start = 0; start < rows.length - 1;) {
          const section = Math.floor(rows[start].i / sponsorSamples)
          let end = start + 1
          while (
            end < rows.length - 1 &&
            Math.floor(rows[end].i / sponsorSamples) === section
          ) {
            end++
          }
          // Leave roughly half the barrier runs as bare Armco/wall instead of wall-to-wall hoardings.
          if (this.seedFor(`hoarding-${side}-${section}`) % 100 < 45) {
            emit(
              ads[section % ads.length],
              rows.slice(start, end + 1),
              () => [
                [boardOffset, boardBottom, uAd, 0, true],
                [boardOffset, boardBottom + HOARD_H, uAd, 1, true],
              ],
              false,
            )
          }
          start = end
        }
        const uF = 1 / FENCE_TILE
        const y0 = 1.14
        emit(
          fen,
          rows,
          () => [
            [0.61, y0, uF, y0 / FENCE_TILE],
            [0.61, 4.62, uF, 4.62 / FENCE_TILE],
            [-0.01, 5.92, uF, 6.3 / FENCE_TILE],
          ],
          false,
        )
        // Each is a 45 mm chamfered ribbon standing 30 mm proud of the mesh.
        for (const [ho, hy] of [
          [0.62, y0 + 0.05],
          [0.62, 4.6],
          [0.015, 5.88],
        ]) {
          emit(
            frail,
            rows,
            () => [
              [ho, hy - 0.024, 1.0, 0, true],
              [ho + 0.03, hy, 1.0, 0.5, true],
              [ho, hy + 0.024, 1.0, 1, true],
            ],
            false,
          )
        }

        for (const row of rows.slice(0, -1)) {
          const sArc = row.i * c.step
          if (sArc % FENCE_POST_SPACING < c.step) {
            const postPos = row.p.clone()
            // Clear the wall and the back of the channel posts with the base plate.
            postPos.addScaledVector(row.r, side * 0.65)
            posts.push({ p: postPos, sm: c.samples[row.i], side })
          }
          // Armco line posts on a 2 m pitch in one InstancedMesh; `gate` marks the
          // marshal opening every ~34 m, since a real run is broken by gates.
          if (row.type !== WALL && sArc % 2.0 < c.step) {
            rails.push({
              p: row.p,
              sm: c.samples[row.i],
              side,
              k: row.i,
              gate: (row.i * c.step) % 34 < c.step,
            })
          }
          if (row.type === TECPRO && row.s < (i1 - i0) * c.step) {
            const start = sArc - c.step / 2
            const end = sArc + c.step / 2
            // Assign each module to the nearest track sample without changing its pitch.
            for (
              let block = Math.ceil(start / TECPRO_BLOCK_PITCH);
              block * TECPRO_BLOCK_PITCH < end;
              block++
            ) {
              tec.push({
                i: row.i,
                side,
                k: block,
                along: block * TECPRO_BLOCK_PITCH - sArc,
              })
            }
          }
        }
      }

      const mk = (
        t: MeshBucket,
        mat: THREE.Material,
        colour: boolean,
        name: string,
        shadow: boolean,
        alsoMat: THREE.Material | null = null,
      ): void => {
        if (!t.idx.length) return
        const g = ribbonGeometry(t.pos, t.uv, colour ? t.col! : null, t.idx)
        const mesh = new THREE.Mesh(g, mat)
        mesh.name = name
        mesh.castShadow = shadow
        mesh.receiveShadow = shadow
        group.add(mesh)
        if (alsoMat) {
          const back = new THREE.Mesh(g, alsoMat)
          back.receiveShadow = shadow
          back.name = `${name}Back`
          group.add(back)
        }
      }
      mk(rail, railMat, true, 'Barrier', true)
      mk(concrete, wallMat, false, 'ConcreteBarrier', true)
      ads.forEach((ad, i) =>
        mk(ad, hoardMaterials[i], false, 'Hoarding', true, hoardBackMat),
      )
      mk(fen, fenceMat, false, 'CatchFence', false)
      mk(frail, fenceRailMat, false, 'CatchFenceRails', false)
    }

    group.add(this._fencePosts(posts))
    group.add(this._railPosts(rails))
    group.add(this._tecpro(tec))
    return group
  },
  /**
   * Armco line posts: 150 mm channel section on a 2 m pitch, behind the beam
   * with a blockout spacer and bolt boss; dark, so they read as a shadow rhythm
   * along the run.
   */

  _railPosts(this: Environment, list: RailPostPlacement[]): THREE.Group {
    const detail = this.circuit.detail ?? 'high'
    const { geometry: geo, material: mat } = tracksidePostParts({
      type: 'armco',
      detail,
    })
    const { geometry: gateGeo } = tracksidePostParts({ type: 'armco-gate', detail })
    const group = new THREE.Group()
    group.name = 'BarrierPosts'
    const line = list.filter((o) => !o.gate)
    const gates = list.filter((o) => o.gate)
    const emit = (
      src: RailPostPlacement[],
      g: THREE.BufferGeometry,
      name: string,
    ): void => {
      if (!src.length) return
      const inst = new THREE.InstancedMesh(g, mat, src.length)
      inst.castShadow = true
      inst.receiveShadow = true
      for (let i = 0; i < src.length; i++) {
        const o = src[i]
        this._faceTrack(o.sm, o.side, _q)
        // Clear both the 270 mm toe and the rear of the corrugations.
        // Random lateral jitter used to push the spacer through the beam.
        _v.copy(o.p).addScaledVector(
          o.sm.right,
          o.side * (o.gate ? 0.35 : 0.33),
        )
        _m.compose(_v, _q, _one)
        inst.setMatrixAt(i, _m)
      }
      inst.instanceMatrix.needsUpdate = true
      inst.name = name
      group.add(inst)
    }
    emit(line, geo, 'BarrierPosts')
    emit(gates, gateGeo, 'BarrierGates')
    return group
  },
  /**
   * Debris-fence line posts: a 90 mm galvanised RHS on a 12 m pitch with a
   * cranked head, dark, slim and sparse rather than a picket fence.
   */

  _fencePosts(this: Environment, list: TracksidePost[]): THREE.InstancedMesh {
    const { geometry: geo, material: mat } = tracksidePostParts({
      type: 'debris-fence',
      detail: this.circuit.detail ?? 'high',
    })
    const inst = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length))
    inst.castShadow = true
    inst.receiveShadow = true
    for (let i = 0; i < list.length; i++) {
      const o = list[i]
      // The fence post is authored with its brace along local +Z, away from the track.
      this._faceTrack(o.sm, -o.side, _q)
      _m.compose(o.p, _q, _one)
      inst.setMatrixAt(i, _m)
    }
    inst.count = list.length
    inst.instanceMatrix.needsUpdate = true
    inst.name = 'FencePosts'
    return inst
  },
  _tecpro(this: Environment, list: TecproPlacement[]): THREE.InstancedMesh {
    const geo = this.circuit.detail === 'low'
      ? tecProBlockGeometry('low')
      : assets.geometry('env/tecpro', () => tecProBlockGeometry('high'))
    const mat = assets.material('env/tecproMat', tecProMaterial)
    const inst = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length))
    const tecCol = new Float32Array(Math.max(1, list.length) * 3)
    inst.castShadow = true
    inst.receiveShadow = true
    const rng = this.rngFor('tecpro')
    for (let i = 0; i < list.length; i++) {
      const o = list[i]
      placeBarrierModule(this, o.i, o.side, o.along, TECPRO_INSET)
      _m.compose(_v, _q, _one)
      inst.setMatrixAt(i, _m)
      // Each block is sun-bleached by its own amount; colour runs in ~6 m batches
      // like real blocks.
      _col.setHex(Math.floor(o.k / 6) % 2 ? 0xba3f42 : 0xc8c8c5)
      _col.offsetHSL(0, -0.16 * rng(), (rng() - 0.5) * 0.09)
      tecCol[i * 3] = _col.r
      tecCol[i * 3 + 1] = _col.g
      tecCol[i * 3 + 2] = _col.b
    }
    geo.setAttribute('aTec', new THREE.InstancedBufferAttribute(tecCol, 3))
    inst.count = list.length
    inst.instanceMatrix.needsUpdate = true
    inst.name = 'TecPro'
    return inst
  },
  _buildTyreWalls(this: Environment): THREE.Group {
    const c = this.circuit
    const n = c.samples.length
    const group = new THREE.Group()
    group.name = 'TyreWalls'

    const { geometry: beltGeo, material: beltMat } = tyreStackPart('belt')

    const belts: THREE.Matrix4[] = [],
      beltCols: number[] = []
    const beltRng = this.rngFor('tyrebelt')
    const BELT = [0xd8dbd6, 0x2f63b0, 0xc23a3c, 0xd8dbd6, 0x2f63b0]
    for (const side of [-1, 1]) {
      let chunk = -1
      let stacks: THREE.Matrix4[] = []
      for (let i = 0; i < n; i++) {
        const nextChunk = Math.floor((i * c.step) / TYRE_LOD_CHUNK_LENGTH)
        if (nextChunk !== chunk) {
          if (stacks.length) addTyreLod(group, stacks, 'TyreWalls')
          stacks = []
          chunk = nextChunk
        }
        const ix = this._ci(i, side)
        if (this.corr.type[ix] !== TYRES) continue
        // A tyre wall is stacks touching, so fill each sample step end to end:
        // `nPer` rounds `c.step / 0.76`, about 3 stacks per 2 m.
        const nPer = Math.max(1, Math.round(c.step / 0.76))
        for (let t = 0; t < nPer; t++) {
          const along = (t - (nPer - 1) / 2) * (c.step / nPer)
          for (let row = 0; row < 2; row++) {
            placeBarrierModule(
              this,
              i,
              side,
              along + row * TYRE_FRONT_STAGGER,
              TYRE_INSET + row * TYRE_ROW_SPACING,
            )
            _m.compose(_v, _q, _one)
            stacks.push(_m.clone())
          }
          // Match the front stack's arc position so its belt follows the same
          // segment through changes in barrier angle and height.
          const parity = belts.length & 1
          placeBarrierModule(
            this,
            i,
            side,
            along + TYRE_FRONT_STAGGER,
            TYRE_FRONT_INSET + TYRE_BELT_CLEARANCE + parity * 0.006,
          )
          // The belt mesh sits on local -Z. Turn it toward the racing surface.
          _q.multiply(_qb.setFromAxisAngle(UP, Math.PI))
          _m.compose(_v, _q, _v2.set(1, 1 + parity * 0.004, 1 + parity * 0.02))
          belts.push(_m.clone())
          _col.setHex(
            BELT[Math.floor(i / 5) % BELT.length],
            THREE.SRGBColorSpace,
          )
          _col.offsetHSL(0, -0.1 * beltRng(), (beltRng() - 0.5) * 0.06)
          beltCols.push(_col.r, _col.g, _col.b)
        }
      }
      if (stacks.length) addTyreLod(group, stacks, 'TyreWalls')
    }

    if (belts.length) {
      // `instanceColor`, not a custom attribute: the belt geometry's only vertex attribute is colour.
      const inst = instancedMesh(beltGeo, beltMat, belts, {
        name: 'TyreWalls',
        castShadow: true,
        receiveShadow: true,
        colours: beltCols,
      })
      group.add(inst)
    }
    group.add(this._stagedTyres())
    return group
  },
  _stagedTyres(this: Environment): THREE.Group {
    const c = this.circuit
    const group = new THREE.Group()
    group.name = 'StagedTyres'
    const rng = this.rngFor('staged-tyres')

    const stacks: THREE.Matrix4[] = []
    const belts: THREE.Matrix4[] = []
    const cols: number[] = []
    const BELT = [0x2a568f, 0x9e3335, 0xb9bcb8, 0xb3872a]
    const PITCH = 88 // metres between clumps
    const q = new THREE.Quaternion()
    for (const side of [-1, 1]) {
      for (let s = 0; s < c.length; s += PITCH) {
        const sj = c.wrapS(
          s + (side > 0 ? PITCH * 0.5 : 0) + (rng() - 0.5) * 22,
        )
        const i = c.sampleIndex(sj)
        const ix = this._ci(i, side)
        if (
          this.corr.skip[ix] ||
          this.corr.type[ix] === WALL ||
          this.corr.tail[ix] < 3.5
        )
          continue
        const sm = c.samples[i]
        this._faceTrack(sm, side, q)
        const cell = Math.floor(rng() * BELT.length)
        const rows = 2,
          per = 3 + Math.floor(rng() * 3)
        for (let r = 0; r < rows; r++) {
          for (let k = 0; k < per; k++) {
            const lat = side * (this.corr.barrier[ix] + 1.05 + r * 0.78)
            const along = (k - (per - 1) / 2) * 0.78 + (rng() - 0.5) * 0.06
            _v.copy(sm.position)
              .addScaledVector(sm.right, lat)
              .addScaledVector(sm.tangent, along + r * 0.34)
            if (!this.isSiteClear(_v.x, _v.z, 0.4, 0.3)) continue
            _v.y = this._vergeY(i, side, lat)
            _qb.copy(q).multiply(_q.setFromAxisAngle(UP, (rng() - 0.5) * 0.1))
            _m.compose(_v, _qb, _one)
            stacks.push(_m.clone())
            _v.y += (rng() - 0.5) * 0.3
            _m.compose(_v, _qb, _one)
            belts.push(_m.clone())
            _col.setHex(
              BELT[(cell + k + r) % BELT.length],
              THREE.SRGBColorSpace,
            )
            _col.offsetHSL(0, -0.14 * rng(), (rng() - 0.5) * 0.07)
            cols.push(_col.r, _col.g, _col.b)
          }
        }
      }
    }
    if (stacks.length) {
      // Batch all spare tyre clumps so chunkWorld buckets them by sceneryLod's 240 m cell size
      // instead of emitting one LOD group (4 draw calls) per clump.
      const minimal = tyreStackPart('minimal')
      group.add(
        instancedMesh(minimal.geometry, minimal.material, stacks, {
          name: 'StagedTyreStacks',
          castShadow: true,
          receiveShadow: true,
        }),
      )
      const band = tyreStackPart('band')
      group.add(
        instancedMesh(band.geometry, band.material, belts, {
          name: 'StagedTyreBands',
          castShadow: true,
          receiveShadow: true,
          colours: cols,
        }),
      )
    }
    return group
  },
}
