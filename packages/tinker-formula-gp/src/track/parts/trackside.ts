/**
 * Barriers, hoardings, catch fence and tyre walls along the edge of the run-off.
 */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { brushedMetal } from 'tinker-share/textures/materials/brushedMetal'
import { makeRng, hashSeed } from 'tinker-share/textures/share/noise'
import { mapsToMaterial, setRepeat, cloneMaps } from 'tinker-share/textures/share/surface'

import { clamp, lerp } from 'tinker-share/lib/math'
import { type EmitColumn, type MeshBucket, type RailPostPlacement, type TecproPlacement, type TrackRibbonRow, type TracksidePost, CHUNKS, FENCE_POST_SPACING, FENCE_TILE, HOARD_H, HOARD_PANELS, HOARD_REPEAT, TECPRO, TECPRO_PITCH, TYRES, UP, WALL, _col, _m, _one, _q, _q2, _qb, _v, _v2 } from '../environmentCommon'

import { Kit } from '../environmentKit'
import {
  boardMaterial,
  canvasTexture,
  fenceTexture,
} from '../environmentTextures'
import type { Environment } from '../environment'
export const tracksidePart = {
  _buildTrackside(this: Environment): THREE.Group {
    const c = this.circuit
    const n = c.samples.length
    const group = new THREE.Group()
    group.name = 'Trackside'

    const armco = [
      [0.27, 0.0],
      [0.27, 0.19],
      [0.13, 0.22],
    ]
    for (let k = 0; k < 3; k++) {
      const b0 = 0.3 + k * 0.29
      armco.push(
        [0.11, b0 - 0.02],
        [0.02, b0 + 0.03],
        [0.05, b0 + 0.12],
        [0.02, b0 + 0.21],
        [0.11, b0 + 0.26],
      )
    }
    armco.push([0.11, 1.19])
    const wallSrc = [
      [0.3, 0.0],
      [0.26, 0.16],
      [0.18, 0.22],
      [0.11, 0.3],
      [0.03, 0.74],
      [0.0, 1.04],
      [0.0, 1.14],
      [0.22, 1.16],
    ]
    const wall: number[][] = []
    for (let k = 0; k < armco.length; k++) {
      const f = (k / (armco.length - 1)) * (wallSrc.length - 1)
      const a = wallSrc[Math.floor(f)],
        b = wallSrc[Math.min(wallSrc.length - 1, Math.ceil(f))]
      const t = f - Math.floor(f)
      wall.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t)])
    }

    const railMaps = assets.get('env/railMaps', () =>
      setRepeat(cloneMaps(brushedMetal.create({ roughBase: 0.45 })), 1, 1),
    )
    const railMat = assets.material('env/armco', () => {
      const m = new THREE.MeshStandardMaterial({
        ...mapsToMaterial(railMaps),
        vertexColors: true,
        // Galvanised W-beam, not chrome: it must not be the brightest thing in
        color: 0xb8bdc2,
        roughness: 1,
        metalness: 1,
        envMapIntensity: 0.85,
        /**
         * DOUBLE SIDED, and this is the other half of "the catch fence renders
         * as bare poles". An elevated camera on the OUTSIDE of a corner looks at
         * the near-side barrier from behind, where the Armco and the hoarding
         * were back-face culled and only the fence masts survived. An Armco run
         * is a physical object with a back, so it renders from both sides.
         */
        side: THREE.DoubleSide,
      })
      // is a 20 mm dark line plus a lap shadow — without them the ribbon has no
      m.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <map_fragment>',
          `
            #include <map_fragment>
            float apexPanel = abs( fract( vMapUv.x / 6.4 ) - 0.5 ) * 2.0;
            diffuseColor.rgb *= mix( 1.0, 0.34, smoothstep( 0.955, 1.0, apexPanel ) );
            float apexBolt = abs( fract( vMapUv.x * 1.25 ) - 0.5 ) * 2.0;
            float apexRow = abs( fract( vMapUv.y * 0.539 - 0.30 ) - 0.5 ) * 2.0;
            diffuseColor.rgb *= mix( 1.0, 0.74,
              smoothstep( 0.86, 1.0, apexBolt ) * smoothstep( 0.80, 1.0, apexRow ) );
            /**
             * DIRT AND AGE. A galvanised W-beam run is anything but uniform — rain
             * sheets off the beam onto the footing, so the bottom 300 mm is
             * permanently soiled, and every panel weathers at its own rate
             * because they are replaced piecemeal after contact. Both are cheap
             * here: vMapUv.y is metres * 3.2 from the ground and vMapUv.x is
             * metres * 1.6 along the run, so a per-panel hash and a height ramp
             * are two lines.
             */
            float apexPnl = floor( vMapUv.x / 6.4 );
            float apexAge = fract( sin( apexPnl * 12.9898 ) * 43758.5453 );
            diffuseColor.rgb *= 0.88 + 0.20 * apexAge;
            float apexSoil = 1.0 - smoothstep( 0.35, 1.35, vMapUv.y );
            float apexStreak = 0.55 + 0.45 * fract( sin( floor( vMapUv.x * 3.1 ) * 78.233 ) * 43758.5453 );
            diffuseColor.rgb = mix( diffuseColor.rgb,
              diffuseColor.rgb * vec3( 0.62, 0.58, 0.52 ), apexSoil * 0.80 * apexStreak );
            float apexRust = smoothstep( 0.90, 1.0, apexAge )
              * smoothstep( 0.72, 1.0, apexBolt ) * ( 1.0 - smoothstep( 1.4, 2.8, vMapUv.y ) );
            diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.26, 0.16, 0.10 ), apexRust * 0.26 );`,
        )
      }
      m.customProgramCacheKey = () => 'apex-armco-joints-weather'
      return m
    })
    // the 4:1 texture panels land unstretched. `1 / HOARD_REPEAT` is the only u
    const hoardMat = boardMaterial('env/hoardingMat', 'env/boardTrack', {
      panels: HOARD_PANELS,
      aspect: 4,
      seed: 7,
      height: 192,
      mix: 0.17,
    })
    // artwork would read mirrored) and cannot be nothing (the barrier would
    const hoardBackMat = assets.material('env/hoardingBack', () => {
      const t = canvasTexture(
        'env/hoardBack',
        128,
        128,
        (ctx, w, h) => {
          ctx.fillStyle = '#8e9399'
          ctx.fillRect(0, 0, w, h)
          ctx.fillStyle = '#767c82'
          ctx.fillRect(6, 0, 10, h) // stiffener
          ctx.fillRect(0, h * 0.46, w, 9) // mid rail
          ctx.fillStyle = 'rgba(48,54,60,0.35)'
          ctx.fillRect(16, 0, 4, h)
          /**
           * From an elevated shot OUTSIDE a corner this sheet is a continuous band
           * across the bottom third of frame, and a single flat grey is exactly
           * the "bare grey concrete band" logged against `wide`. A real backing
           * sheet is a bolted composite: panel joints, weather staining and rust
           * bleed off the fixings.
           */
          const r = makeRng(hashSeed('hoard-back', 5))
          ctx.fillStyle = 'rgba(30,34,39,0.55)'
          ctx.fillRect(0, 0, 2, h) // panel joint
          for (let i = 0; i < 26; i++) {
            const x = r() * w
            ctx.fillStyle = `rgba(${(44 + r() * 40) | 0},${(48 + r() * 38) | 0},${(52 + r() * 36) | 0},${0.06 + r() * 0.16})`
            ctx.fillRect(x, r() * h * 0.5, 1 + r() * 3, h * (0.4 + r() * 0.6))
          }
          for (let i = 0; i < 7; i++) {
            const y = 8 + r() * (h - 30)
            const g2 = ctx.createLinearGradient(0, y, 0, y + 26)
            g2.addColorStop(0, 'rgba(122,74,42,0.42)')
            g2.addColorStop(1, 'rgba(122,74,42,0)')
            ctx.fillStyle = g2
            ctx.fillRect(7 + r() * 12, y, 5, 26)
          }
          ctx.fillStyle = 'rgba(255,255,255,0.10)'
          ctx.fillRect(0, h * 0.46 - 3, w, 3) // rail highlight
        },
        { wrapT: THREE.RepeatWrapping },
      )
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
    // The fence has to be BLENDED, not alpha-tested. The mesh's coverage is ~22 %,
    // so every mip below the top one averages to alpha ≈ 0.22: an alphaTest above
    // that erases the fence entirely past ~15 m, and an alphaTest below it turns
    // those same mips into a SOLID grey wall. Blending is the only mapping that
    const fenceMat = assets.material('env/fenceMat', () => {
      const m = new THREE.MeshStandardMaterial({
        // green channel is the wire's *colour* (~0.2 after sRGB decode), so
        map: fenceTex,
        alphaTest: 0.012,
        transparent: true,
        depthWrite: false,
        opacity: 1.0,
        side: THREE.DoubleSide,
        roughness: 0.66,
        metalness: 0.35,
        // air. 0x6e747a at 22 % coverage over grass is under 2 % contrast.
        color: 0x4a5056,
        envMapIntensity: 0.3,
      })
      // are the same quantity: how many 50 mm apertures a single pixel covers.
      // `fwidth(vMapUv) * CELLS_PER_TILE` is exactly that — free, self-
      // behind it — in focus. A distance-only ramp (5..34 m) was wrong for the
      // returns the AREA average of the tile, ~0.18, and stops. A real fence
      // becomes ~0.75.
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
    const posts: TracksidePost[] = [],
      tec: TecproPlacement[] = [],
      rails: RailPostPlacement[] = []

    for (let ch = 0; ch < CHUNKS; ch++) {
      const i0 = ch * per
      const i1 = Math.min(n, i0 + per)
      const rail: MeshBucket = { pos: [], uv: [], col: [], idx: [], base: 0 }
      const ad: MeshBucket = { pos: [], uv: [], idx: [], base: 0 }
      const fen: MeshBucket = { pos: [], uv: [], idx: [], base: 0 }
      const frail: MeshBucket = { pos: [], uv: [], col: [], idx: [], base: 0 }

      for (const side of [-1, 1]) {
        const runs: TrackRibbonRow[][] = []
        let cur: TrackRibbonRow[] | null = null
        let arc = 0
        for (let i = i0; i <= i1; i++) {
          const idx = i % n
          const ix = this._ci(idx, side)
          const sm = c.samples[idx]
          if (this.corr.skip[ix]) {
            cur = null
            arc += c.step
            continue
          }
          const lat = side * this.corr.barrier[ix]
          _v.copy(sm.position).addScaledVector(sm.right, lat)
          _v.y = this._vergeY(idx, side, lat)
          const row = {
            p: _v.clone(),
            t: sm.tangent,
            r: sm.right,
            s: arc,
            sa: idx * c.step,
            type: this.corr.type[ix],
            i: idx,
          }
          if (!cur) runs.push((cur = []))
          cur.push(row)
          arc += c.step
        }

        const emit = (
          target: MeshBucket,
          rows: TrackRibbonRow[],
          colsFor: (row: TrackRibbonRow) => EmitColumn[],
          withColour: boolean,
        ): void => {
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
                // Corrugation AO. The term must DARKEN the valleys: a W-beam's
                const tone =
                  (row.type === WALL ? 1.24 : 1.0) *
                  (0.72 + 0.34 * clamp(o / 0.11, 0, 1)) *
                  (h < 0.24 ? 0.86 : 1.0)
                target.col!.push(tone, tone, tone * 1.01)
              }
            }
          }
          for (let r = 0; r < rows.length - 1; r++) {
            for (let k = 0; k < nc - 1; k++) {
              const a = b0 + r * nc + k,
                bb = a + 1,
                d = a + nc,
                e = d + 1
              // so this winding faces -right; flip it on the left-hand side.
              if (side > 0) target.idx.push(a, bb, d, bb, e, d)
              else target.idx.push(a, d, bb, bb, d, e)
            }
          }
          target.base += rows.length * nc
        }

        for (const rows of runs) {
          emit(
            rail,
            rows,
            (row: TrackRibbonRow) => {
              const src = row.type === WALL ? wall : armco
              return src.map((p) => [p[0], p[1], 1.6, p[1] * 3.2])
            },
            true,
          )
          // along -tangent, i.e. u must DECREASE with s. The left-hand barrier
          // is the mirror case and takes +u. Winding/FrontSide only decides
          const uAd = (side > 0 ? -1 : 1) / HOARD_REPEAT
          emit(
            ad,
            rows,
            () => [
              [-0.03, 1.16, uAd, 0, true],
              [0.05, 1.16 + HOARD_H, uAd, 1, true],
            ],
            false,
          )
          const uF = 1 / FENCE_TILE
          const y0 = 1.16 + HOARD_H
          emit(
            fen,
            rows,
            () => [
              [0.09, y0, uF, y0 / FENCE_TILE],
              [0.09, 4.62, uF, 4.62 / FENCE_TILE],
              [-0.62, 5.92, uF, 6.3 / FENCE_TILE],
            ],
            false,
          )
          // Each is a 45 mm chamfered ribbon standing 30 mm proud of the mesh.
          for (const [ho, hy] of [
            [0.115, y0 + 0.05],
            [0.115, 4.6],
            [-0.6, 5.88],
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

          for (const row of rows) {
            const sArc = row.i * c.step
            if (sArc % FENCE_POST_SPACING < c.step)
              posts.push({ p: row.p, sm: c.samples[row.i], side })
            // Armco line posts on a 2 m pitch — one InstancedMesh, and the only
            // `gate` marks the marshal opening every ~34 m: a real run is broken
            if (row.type !== WALL && sArc % 2.0 < c.step) {
              rails.push({
                p: row.p,
                sm: c.samples[row.i],
                side,
                k: row.i,
                gate: (row.i * c.step) % 34 < c.step,
              })
            }
            /**
             * TECPRO PITCH. `sArc % 1.04 < c.step` looked like a 1.04 m pitch
             * and was in fact "every sample": `c.step` is 2.0 m, so the modulo
             * (always < 1.04) always passed. One 1.02 m element every 2.0 m is
             * a row of isolated bollards with a metre of daylight between them,
             * which is exactly how the `wide` foreground read. A TecPro wall is
             * a CONTINUOUS interlocking run, so step along the row instead and
             * lay elements end to end at their own width.
             */
            if (row.type === TECPRO) {
              const nPer = Math.max(1, Math.round(c.step / TECPRO_PITCH))
              for (let t = 0; t < nPer; t++) {
                tec.push({
                  p: row.p,
                  sm: c.samples[row.i],
                  side,
                  k: row.i,
                  along: (t - (nPer - 1) / 2) * (c.step / nPer),
                })
              }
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
        const g = new THREE.BufferGeometry()
        g.setAttribute('position', new THREE.Float32BufferAttribute(t.pos, 3))
        g.setAttribute('uv', new THREE.Float32BufferAttribute(t.uv, 2))
        if (colour)
          g.setAttribute('color', new THREE.Float32BufferAttribute(t.col!, 3))
        g.setIndex(t.idx)
        g.computeVertexNormals()
        const mesh = new THREE.Mesh(g, mat)
        mesh.name = name
        mesh.castShadow = shadow
        mesh.receiveShadow = shadow
        group.add(mesh)
        if (alsoMat) {
          const back = new THREE.Mesh(g, alsoMat)
          back.name = `${name}Back`
          group.add(back)
        }
        if (colour) this.barriers.push(mesh)
      }
      mk(rail, railMat, true, 'Barrier', true)
      mk(ad, hoardMat, false, 'Hoarding', true, hoardBackMat)
      mk(fen, fenceMat, false, 'CatchFence', false)
      mk(frail, fenceRailMat, false, 'CatchFenceRails', false)
    }

    group.add(this._fencePosts(posts))
    group.add(this._railPosts(rails))
    group.add(this._tecpro(tec))
    return group
  },
  /**
   * Armco line posts. 150 mm channel section on a 2 m pitch, standing behind
   * the beam with a blockout spacer, plus the bolt boss. Dark, so it reads as a
   * shadow rhythm along the run.
   */

  _railPosts(this: Environment, list: RailPostPlacement[]): THREE.Group {
    const geo = assets.geometry('env/railpost', () =>
      new Kit(0.8)
        .box(0.15, 1.24, 0.075, { y: 0.62, colour: 0x6e747a })
        .box(0.055, 1.16, 0.075, { y: 0.6, z: -0.075, colour: 0x5a6066 })
        .box(0.13, 0.24, 0.09, { y: 0.72, z: 0.08, colour: 0x878d93 })
        .box(0.1, 0.1, 0.06, { y: 0.44, z: 0.075, colour: 0x878d93 })
        .build(),
    )
    const mat = assets.material(
      'env/railpost',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0x9aa0a6,
          vertexColors: true,
          roughness: 0.72,
          metalness: 0.85,
          envMapIntensity: 0.55,
        }),
    )
    const gateGeo = assets.geometry('env/railgate', () =>
      new Kit(0.8)
        .box(0.19, 1.62, 0.11, { y: 0.81, colour: 0x767c82 })
        .box(0.075, 1.54, 0.11, { y: 0.79, z: -0.095, colour: 0x5a6066 })
        .box(0.15, 0.26, 0.13, { y: 0.74, z: 0.09, colour: 0x9299a0 })
        .box(0.205, 0.17, 0.145, { y: 1.34, colour: 0xd8b02a })
        .box(0.205, 0.085, 0.15, { y: 1.42, colour: 0x24262a })
        .box(0.1, 0.1, 0.52, { y: 1.02, z: 0.3, colour: 0x878d93 }) // hinge arm
        .build(),
    )
    const group = new THREE.Group()
    group.name = 'BarrierPosts'
    const line = list.filter((o) => !o.gate)
    const gates = list.filter((o) => o.gate)
    const rng = makeRng(hashSeed('railpost'))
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
        _qb.copy(_q).multiply(_q2.setFromAxisAngle(UP, (rng() - 0.5) * 0.06))
        _v.copy(o.p)
          .addScaledVector(o.sm.right, o.side * (0.155 + (rng() - 0.5) * 0.035))
          .addScaledVector(o.sm.tangent, (rng() - 0.5) * 0.14)
        _m.compose(_v, _qb, _one)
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
   * Debris-fence line posts. A real one is a 90 mm galvanised RHS on a 12 m pitch
   * with a cranked head — dark, slim and sparse. The previous version was a
   * 140 mm post every 3.9 m with a near-white raking strut: a picket fence.
   */

  _fencePosts(this: Environment, list: TracksidePost[]): THREE.InstancedMesh {
    const geo = assets.geometry('env/fencepost', () =>
      new Kit(0.6)
        .box(0.09, 4.62, 0.075, { y: 2.31 }) // mast
        .box(0.075, 1.42, 0.065, { y: 5.28, z: -0.3, rx: -0.46 }) // cranked head
        .box(0.2, 0.06, 0.09, { y: 4.58, colour: 0xb4b8bc }) // head bracket
        .box(0.26, 0.16, 0.26, { y: 0.08, colour: 0x9a9d9f }) // base plate
        .box(0.055, 0.62, 0.055, { y: 1.44, z: 0.3, rx: 0.72 }) // rear stay
        .box(0.045, 0.045, 0.3, { y: 2.6, z: 0.14 }) // rail cleats
        .box(0.045, 0.045, 0.3, { y: 4.1, z: 0.14 })
        .build(),
    )
    const mat = assets.material(
      'env/fencepost',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0x5c6268,
          vertexColors: true,
          roughness: 0.66,
          metalness: 0.75,
          envMapIntensity: 0.55,
        }),
    )
    const inst = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length))
    inst.castShadow = true
    inst.receiveShadow = true
    for (let i = 0; i < list.length; i++) {
      const o = list[i]
      this._faceTrack(o.sm, o.side, _q)
      _m.compose(o.p, _q, _one)
      inst.setMatrixAt(i, _m)
    }
    inst.count = list.length
    inst.instanceMatrix.needsUpdate = true
    inst.name = 'FencePosts'
    return inst
  },
  /**
   * TecPro. These were unweathered primary red and blue at full saturation,
   * evenly spaced and yaw-aligned — the most saturated objects in an otherwise
   * desaturated frame, reading as toy building blocks.
   *
   * Fixed three ways: the base colours are pulled ~28 % out of saturation and
   * down in value; a grime ramp on the vertex colour darkens the bottom third
   * and scuffs the leading corners; and each block takes ±0.15 m of spacing
   * jitter and ±3 degrees of yaw. The black strap and bolt line that runs
   * across a real stack is on the geometry as its own darker band.
   */

  _tecpro(this: Environment, list: TecproPlacement[]): THREE.InstancedMesh {
    const geo = assets.geometry('env/tecpro', () => {
      const k = new Kit(0.5)
      const grime = (y: number): number =>
        0.6 + 0.4 * clamp((y - 0.1) / 0.55, 0, 1)
      for (const y of [0.32, 0.88]) {
        k.cyl(0.3, 1.02, 12, { y, rz: Math.PI / 2, colour: 0xffffff, mask: 1 })
        k.cyl(0.302, 0.34, 12, {
          y: y - 0.13,
          rz: Math.PI / 2,
          colour: _col.setScalar(grime(y - 0.13)).getHex(),
          mask: 1,
        })
      }
      for (const y of [0.32, 0.88]) {
        k.cyl(0.305, 0.16, 12, {
          x: 0.44,
          y,
          rz: Math.PI / 2,
          colour: 0xb8bab8,
        })
      }
      k.box(1.06, 0.075, 0.68, { y: 1.2, colour: 0xd6d8da })
      k.box(1.06, 0.055, 0.3, { y: 1.185, colour: 0x2a2d31 })
      k.box(1.06, 0.11, 0.64, { y: 0.6, colour: 0x2a2d31 })
      k.box(0.1, 0.3, 0.72, { x: -0.53, y: 0.6, colour: 0x9ba1a7 })
      k.box(0.1, 0.3, 0.72, { x: 0.53, y: 0.6, colour: 0x9ba1a7 })
      return k.build()
    })
    const mat = assets.material('env/tecproMat', () => {
      const m = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.62,
        metalness: 0.0,
        envMapIntensity: 0.7,
      })
      m.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            '#include <common>\nattribute vec3 aTec;\nattribute float aMask;',
          )
          .replace(
            '#include <color_vertex>',
            '#include <color_vertex>\nvColor.xyz *= mix( vec3( 1.0 ), aTec, aMask );',
          )
      }
      m.customProgramCacheKey = () => 'apex-tecpro-mask'
      return m
    })
    const inst = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length))
    const tecCol = new Float32Array(Math.max(1, list.length) * 3)
    inst.castShadow = true
    inst.receiveShadow = true
    const rng = makeRng(hashSeed('tecpro'))
    for (let i = 0; i < list.length; i++) {
      const o = list[i]
      this._faceTrack(o.sm, o.side, _q)
      _q.multiply(_qb.setFromAxisAngle(UP, (rng() - 0.5) * 0.055))
      _v.copy(o.p)
        .addScaledVector(o.sm.right, -o.side * (0.44 + (rng() - 0.5) * 0.055))
        // top has to stay inside the 20 mm interlock.
        .addScaledVector(o.sm.tangent, (o.along ?? 0) + (rng() - 0.5) * 0.045)
      _m.compose(_v, _q, _one)
      inst.setMatrixAt(i, _m)
      // sun-bleached by its own amount. Colour runs in blocks of ~6 m, which is
      _col.setHex(Math.floor(o.k / 6) % 2 ? 0xba3f42 : 0x2b5ba6)
      _col.offsetHSL(0, -0.16 * rng(), (rng() - 0.5) * 0.09)
      tecCol[i * 3] = _col.r
      tecCol[i * 3 + 1] = _col.g
      tecCol[i * 3 + 2] = _col.b
    }
    geo.setAttribute('aTec', new THREE.InstancedBufferAttribute(tecCol, 3))
    inst.count = list.length
    inst.instanceMatrix.needsUpdate = true
    inst.name = 'TecPro'
    this.barriers.push(inst)
    return inst
  },
  _buildTyreWalls(this: Environment): THREE.Group {
    const c = this.circuit
    const n = c.samples.length
    const group = new THREE.Group()
    group.name = 'TyreWalls'

    const geo = assets.geometry('env/tyrestack', () => {
      const k = new Kit(1.2)
      for (let i = 0; i < 4; i++) {
        k.cyl(0.365, 0.155, 12, {
          y: 0.09 + i * 0.25,
          colour: i % 2 ? 0x2c2c2e : 0x232326,
        })
        k.cyl(0.315, 0.105, 12, { y: 0.215 + i * 0.25, colour: 0x18191c })
      }
      return k.build()
    })
    const mat = assets.material(
      'env/tyrewall',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          vertexColors: true,
          roughness: 0.93,
          metalness: 0.0,
          envMapIntensity: 0.55,
        }),
    )
    const beltGeo = assets.geometry('env/tyrebelt', () =>
      new Kit(0.5)
        .box(0.84, 1.1, 0.06, { y: 0.56, z: -0.4, colour: 0xf2f3f0 })
        .build(),
    )
    const beltMat = assets.material(
      'env/tyrebeltMat',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          vertexColors: true,
          roughness: 0.7,
          metalness: 0.0,
          envMapIntensity: 0.8,
        }),
    )

    const stacks: THREE.Matrix4[] = [],
      belts: THREE.Matrix4[] = [],
      beltCols: number[] = []
    const beltRng = makeRng(hashSeed('tyrebelt'))
    const BELT = [0xd8dbd6, 0x2f63b0, 0xc23a3c, 0xd8dbd6, 0x2f63b0]
    for (const side of [-1, 1]) {
      for (let i = 0; i < n; i++) {
        const ix = this._ci(i, side)
        if (this.corr.type[ix] !== TYRES) continue
        const sm = c.samples[i]
        const lat = side * this.corr.barrier[ix]
        _v.copy(sm.position).addScaledVector(sm.right, lat)
        _v.y = this._vergeY(i, side, lat)
        const p = _v.clone()
        this._faceTrack(sm, side, _q)
        // never true, because `c.step` is 2 m. A tyre wall is stacks touching
        const nPer = Math.max(1, Math.round(c.step / 0.76))
        for (let t = 0; t < nPer; t++) {
          const along = (t - (nPer - 1) / 2) * (c.step / nPer)
          for (let row = 0; row < 2; row++) {
            _v.copy(p)
              .addScaledVector(sm.right, -side * (0.44 + row * 0.74))
              .addScaledVector(sm.tangent, along + (row ? 0.38 : 0))
            _m.compose(_v, _q, _one)
            stacks.push(_m.clone())
          }
          _v.copy(p)
            .addScaledVector(sm.right, -side * 0.44)
            .addScaledVector(sm.tangent, along)
          _m.compose(_v, _q, _one)
          belts.push(_m.clone())
          _col.setHex(
            BELT[Math.floor(i / 5) % BELT.length],
            THREE.SRGBColorSpace,
          )
          _col.offsetHSL(0, -0.1 * beltRng(), (beltRng() - 0.5) * 0.06)
          beltCols.push(_col.r, _col.g, _col.b)
        }
      }
    }

    if (stacks.length) {
      const inst = new THREE.InstancedMesh(geo, mat, stacks.length)
      inst.castShadow = inst.receiveShadow = true
      stacks.forEach((m, i) => inst.setMatrixAt(i, m))
      inst.instanceMatrix.needsUpdate = true
      group.add(inst)
      this.barriers.push(inst)
    }
    if (belts.length) {
      const inst = new THREE.InstancedMesh(beltGeo, beltMat, belts.length)
      inst.castShadow = inst.receiveShadow = true
      belts.forEach((m, i) => inst.setMatrixAt(i, m))
      inst.instanceMatrix.needsUpdate = true
      // `instanceColor`, not a custom attribute: the belt geometry's only vertex
      inst.instanceColor = new THREE.InstancedBufferAttribute(
        new Float32Array(beltCols),
        3,
      )
      inst.instanceColor.needsUpdate = true
      group.add(inst)
    }
    group.add(this._stagedTyres(geo, mat))
    return group
  },
  _stagedTyres(
    this: Environment,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
  ): THREE.Group {
    const c = this.circuit
    const group = new THREE.Group()
    group.name = 'StagedTyres'
    const rng = makeRng(hashSeed('staged-tyres'))

    const bandGeo = assets.geometry('env/tyreband', () =>
      new Kit(1.0)
        .cyl(0.378, 0.145, 12, { y: 0.585, colour: 0xffffff })
        .build(),
    )
    const bandMat = assets.material(
      'env/tyrebandMat',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          vertexColors: true,
          roughness: 0.78,
          metalness: 0.0,
          envMapIntensity: 0.55,
        }),
    )
    const BELT = [0x2a568f, 0x9e3335, 0xb9bcb8, 0xb3872a]
    const stacks: THREE.Matrix4[] = [],
      belts: THREE.Matrix4[] = [],
      cols: number[] = []
    const PITCH = 88 // metres between clumps
    for (const side of [-1, 1]) {
      for (let s = 0; s < c.length; s += PITCH) {
        const sj = c.wrapS(
          s + (side > 0 ? PITCH * 0.5 : 0) + (rng() - 0.5) * 22,
        )
        const i = c.sampleIndex(sj)
        const ix = this._ci(i, side)
        if (this.corr.skip[ix] || this.corr.type[ix] === WALL) continue
        const sm = c.samples[i]
        const q = this._faceTrack(sm, side, new THREE.Quaternion())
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
      const inst = new THREE.InstancedMesh(geo, mat, stacks.length)
      inst.castShadow = inst.receiveShadow = true
      inst.name = 'StagedTyreStacks'
      stacks.forEach((m, i) => inst.setMatrixAt(i, m))
      inst.instanceMatrix.needsUpdate = true
      group.add(inst)
    }
    if (belts.length) {
      const inst = new THREE.InstancedMesh(bandGeo, bandMat, belts.length)
      inst.castShadow = inst.receiveShadow = true
      inst.name = 'StagedTyreBands'
      belts.forEach((m, i) => inst.setMatrixAt(i, m))
      inst.instanceMatrix.needsUpdate = true
      inst.instanceColor = new THREE.InstancedBufferAttribute(
        new Float32Array(cols),
        3,
      )
      inst.instanceColor.needsUpdate = true
      group.add(inst)
    }
    return group
  },
}
