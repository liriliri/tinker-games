/**
 * The pit lane, the gantries over the start line and the start lights.
 */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { asphalt } from 'tinker-share/textures/road/asphalt'
import { concrete } from 'tinker-share/textures/road/concrete'
import { brushedMetal } from 'tinker-share/textures/materials/brushedMetal'
import { makeRng, hashSeed } from 'tinker-share/textures/share/noise'
import { mapsToMaterial, setRepeat, cloneMaps } from 'tinker-share/textures/share/surface'

import { TEAMS } from '../../car/teams'
import { type EnvironmentCircuitSample, UP, _col, _fa, _fb, _m, _m2, _one, _q, _qb, _v, _v2, _v3 } from '../environmentCommon'

import {
  GARAGE_SIGN_ROWS,
  garageInteriorTexture,
  garageSignTexture,
} from '../environmentGarage'
import { Kit } from '../environmentKit'
import { breakTiling } from '../environmentShaders'
import {
  DISPLAY,
  boardMaterial,
  canvasTexture,
  fitFont,
} from '../environmentTextures'
import type { Environment } from '../environment'
export const pitlanePart = {
  _buildPitLane(this: Environment): THREE.Group {
    const c = this.circuit
    const group = new THREE.Group()
    group.name = 'PitLane'
    const hw = c.halfWidth

    const sStart = c.wrapS(-420)
    const laneLength = 640
    const steps = Math.ceil(laneLength / 5)
    const inner = -(hw + 3.4),
      outer = -(hw + 21.0)
    const pitY = (sm: EnvironmentCircuitSample, lat: number): number =>
      this._edgeY(sm, -(hw + 2.4)) + 0.03 - 0.012 * (Math.abs(lat) - (hw + 3.4))

    const cols = [outer, outer + 6, inner - 5.5, inner]
    const pos: number[] = [],
      uv: number[] = [],
      col: number[] = [],
      idx: number[] = []
    for (let i = 0; i <= steps; i++) {
      const s = sStart + (i / steps) * laneLength
      const sm = c.sampleAt(s)
      for (let k = 0; k < cols.length; k++) {
        const lat = cols[k]
        _v.copy(sm.position).addScaledVector(sm.right, lat)
        _v.y = pitY(sm, lat)
        pos.push(_v.x, _v.y, _v.z)
        uv.push(lat / 4, ((i / steps) * laneLength) / 4)
        // The garage apron was 1.16 on an 0xb0b4b8 base, which measured 0.205
        const apron = k <= 1 ? 1.0 : 0.88
        col.push(apron, apron, apron * 1.01)
      }
    }
    for (let i = 0; i < steps; i++) {
      for (let k = 0; k < cols.length - 1; k++) {
        const a = i * cols.length + k,
          bb = a + 1,
          d = a + cols.length,
          e = d + 1
        idx.push(a, bb, d, bb, e, d)
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    g.setIndex(idx)
    g.computeVertexNormals()

    const maps = assets.get('env/pitMaps', () =>
      setRepeat(cloneMaps(asphalt.create({ wear: 0.2, key: 'pit' })), 1, 1),
    )
    const laneMat = assets.material('env/pitlane', () =>
      breakTiling(
        new THREE.MeshStandardMaterial({
          ...mapsToMaterial(maps),
          vertexColors: true,
          color: 0xb0b4b8,
          roughness: 1,
          metalness: 0,
          envMapIntensity: 0.5,
          polygonOffset: true,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1,
        }),
        0.31,
        0.06,
        0.3,
      ),
    )
    const lane = new THREE.Mesh(g, laneMat)
    lane.name = 'PitSurface'
    lane.receiveShadow = true
    group.add(lane)

    const nBoxes = 10 // The garage row straddles the start/finish line, so it is in shot from the grid and the pit straight.
    const boxS = (i: number): number => sStart + 296 + i * 17

    {
      const lineMat = assets.material(
        'env/pitline',
        () =>
          new THREE.MeshStandardMaterial({
            color: 0xeeeee8,
            roughness: 0.6,
            metalness: 0,
            polygonOffset: true,
            polygonOffsetFactor: -3,
            polygonOffsetUnits: -3,
          }),
      )
      const lp: number[] = [],
        li: number[] = []
      let lb = 0
      for (const lat0 of [inner - 0.35, inner - 9.0]) {
        for (let i = 0; i <= steps; i++) {
          const s = sStart + (i / steps) * laneLength
          const sm = c.sampleAt(s)
          for (const lat of [lat0 - 0.12, lat0 + 0.12]) {
            _v.copy(sm.position).addScaledVector(sm.right, lat)
            _v.y = pitY(sm, lat) + 0.012
            lp.push(_v.x, _v.y, _v.z)
          }
        }
        for (let i = 0; i < steps; i++) {
          const a = lb + i * 2,
            bb = a + 1,
            d = a + 2,
            e = a + 3
          li.push(a, bb, d, bb, e, d)
        }
        lb += (steps + 1) * 2
      }
      const lg = new THREE.BufferGeometry()
      lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3))
      lg.setIndex(li)
      lg.computeVertexNormals()
      group.add(new THREE.Mesh(lg, lineMat))
    }

    /**
     * PIT BOXES. These were a 0.88-alpha plane of flat 0xecece6 — a solid,
     * untextured, near-white rectangle, and measured off `r3-world-grid.png` the
     * brightest thing in the entire frame. Ten sheets of paper laid on the
     * tarmac.
     *
     * A real pit box is a *worn* painted outline, not a filled slab: two thick
     * side lines and a stop line, the box number and team name stencilled
     * inside it. So the box is now an ALPHA-MAPPED decal — the tarmac shows
     * through the middle — with the paint itself at ~0.55 linear rather than 1.0.
     */
    const BOX_ROWS = 10
    const boxMat = assets.material('env/pitbox', () => {
      const tex = canvasTexture(
        'env/pitboxTex',
        512,
        256 * BOX_ROWS,
        (ctx, w, h) => {
          const RH = h / BOX_ROWS
          const rng = makeRng(hashSeed('pitbox'))
          for (let i = 0; i < BOX_ROWS; i++) {
            const t = TEAMS[i % TEAMS.length]
            const y0 = i * RH
            ctx.save()
            ctx.beginPath()
            ctx.rect(0, y0, w, RH)
            ctx.clip()
            ctx.translate(0, y0)
            ctx.fillStyle = 'rgba(196,198,192,0.20)'
            ctx.fillRect(w * 0.06, RH * 0.05, w * 0.88, RH * 0.9)
            const paint = '#c3c2ba'
            ctx.fillStyle = paint
            const lw = w * 0.055
            ctx.fillRect(w * 0.055, RH * 0.04, lw, RH * 0.92) // left line
            ctx.fillRect(w * 0.89, RH * 0.04, lw, RH * 0.92) // right line
            ctx.fillRect(w * 0.055, RH * 0.86, w * 0.89, RH * 0.1) // stop line
            ctx.fillStyle = t.primary
            ctx.globalAlpha = 0.62
            ctx.fillRect(w * 0.11, RH * 0.08, w * 0.78, RH * 0.055)
            ctx.globalAlpha = 1
            ctx.fillStyle = 'rgba(206,206,198,0.88)'
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            ctx.save()
            ctx.translate(w * 0.5, RH * 0.3)
            fitFont(ctx, t.name.toUpperCase(), w * 0.7, 800, RH * 0.115, 0.1)
            ctx.fillText(t.name.toUpperCase(), 0, 0)
            ctx.letterSpacing = '0px'
            ctx.restore()
            ctx.fillStyle = 'rgba(200,200,192,0.72)'
            ctx.font = `800 ${RH * 0.3}px ${DISPLAY}`
            ctx.fillText(String(i + 1), w * 0.5, RH * 0.52)
            ctx.globalCompositeOperation = 'destination-out'
            for (let k = 0; k < 260; k++) {
              ctx.globalAlpha = 0.05 + rng() * 0.45
              ctx.beginPath()
              ctx.arc(rng() * w, rng() * RH, 2 + rng() * 13, 0, Math.PI * 2)
              ctx.fill()
            }
            ctx.globalAlpha = 1
            ctx.globalCompositeOperation = 'source-over'
            ctx.restore()
          }
        },
        { wrapS: THREE.ClampToEdgeWrapping },
      )
      return new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        alphaTest: 0.02,
        color: 0xffffff,
        roughness: 0.86,
        metalness: 0,
        depthWrite: false,
        envMapIntensity: 0.4,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      })
    })
    const bp: number[] = [],
      buv: number[] = [],
      bidx: number[] = []
    for (let i = 0; i < nBoxes; i++) {
      const lat = inner - 4.8
      const v0 = 1 - (i + 1) / BOX_ROWS,
        v1 = 1 - i / BOX_ROWS
      const b = bp.length / 3
      for (const [dS, vv] of [
        [-3.7, v0],
        [3.7, v1],
      ]) {
        const smj = c.sampleAt(boxS(i) + dS)
        for (const [dL, uu] of [
          [-1.8, 0],
          [1.8, 1],
        ]) {
          _v.copy(smj.position).addScaledVector(smj.right, lat + dL)
          _v.y = pitY(smj, lat + dL) + 0.02
          bp.push(_v.x, _v.y, _v.z)
          buv.push(uu, vv)
        }
      }
      bidx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2)
    }
    const bg = new THREE.BufferGeometry()
    bg.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3))
    bg.setAttribute('uv', new THREE.Float32BufferAttribute(buv, 2))
    bg.setIndex(bidx)
    bg.computeVertexNormals()
    const boxes = new THREE.Mesh(bg, boxMat)
    boxes.name = 'PitBoxes'
    group.add(boxes)

    // ---------------------------------------------------------------------
    // ---------------------------------------------------------------------
    const GW = 17.0,
      GD = 15.0,
      GH = 7.4 // bay width (= bay pitch), depth, eaves
    const OW = 11.6,
      OH = 4.7 // door opening
    const BD = 7.2 // depth of the lit working bay
    const IW = OW + 1.0 // interior width

    const garageGeo = assets.geometry('env/garageShell', () => {
      const k = new Kit(0.4)
      const pw = (GW - OW) / 2
      for (const sx of [-1, 1]) {
        k.box(pw, GH, 0.55, {
          x: sx * (OW / 2 + pw / 2),
          y: GH / 2,
          z: -0.275,
          colour: 0xb7bdc3,
        })
      }
      k.box(OW, GH - OH, 0.55, {
        y: OH + (GH - OH) / 2,
        z: -0.275,
        colour: 0xaeb4ba,
      })
      k.box(OW - 1.2, GH - OH - 1.05, 0.14, {
        y: OH + (GH - OH) / 2 + 0.1,
        z: -0.62,
        colour: 0x9298a0,
      })
      k.box(GW, 0.2, 0.68, { y: OH + 0.86, z: -0.24, colour: 0xd4d9de })
      for (const sx of [-1, 1]) {
        k.box(1.15, GH, 0.34, {
          x: sx * (OW / 2 + 0.58),
          y: GH / 2,
          z: 0.17,
          colour: 0xe6eaee,
        })
        k.box(0.85, GH, 0.3, {
          x: sx * (GW / 2 - 0.43),
          y: GH / 2,
          z: 0.15,
          colour: 0xdde2e7,
        })
        k.box(0.34, OH, 0.62, {
          x: sx * (OW / 2 + 0.17),
          y: OH / 2,
          z: -0.31,
          colour: 0x8b9299,
        })
        k.box(0.32, GH, GD, {
          x: sx * (GW / 2 - 0.16),
          y: GH / 2,
          z: -GD / 2,
          colour: 0xd2d7dc,
        })
      }
      k.box(GW, 0.62, 0.72, { y: 0.31, z: -0.2, colour: 0x8f959b })
      k.box(GW, 0.1, 0.74, { y: 0.64, z: -0.21, colour: 0x767c82 })
      k.box(GW, 0.16, 0.62, { y: GH - 0.1, z: -0.2, colour: 0x7e848a })
      k.box(GW, GH, 0.35, { y: GH / 2, z: -GD + 0.175, colour: 0xd6dae0 })
      k.box(OW, 0.6, 0.55, { y: OH + 0.3, z: -0.34, colour: 0x2b3036 })
      k.cyl(0.27, OW - 0.3, 8, {
        y: OH + 0.34,
        z: -0.72,
        rz: Math.PI / 2,
        colour: 0x5a6067,
      })
      k.box(GW, 0.34, GD + 0.55, {
        y: GH + 0.17,
        z: -GD / 2 + 0.27,
        colour: 0xccd2d8,
      })
      k.box(GW, 0.2, 0.32, { y: GH + 0.06, z: 0.3, colour: 0x969ca2 })
      k.box(GW, 1.58, 0.26, { y: GH + 0.79, z: 0.13, colour: 0xc4cad0 })
      const uz = -GD / 2 - 1.4,
        ud = GD - 4.2
      k.box(GW, 3.0, ud, { y: GH + 1.85, z: uz, colour: 0xdadfe4 })
      k.box(GW - 1.0, 1.55, 0.22, {
        y: GH + 2.05,
        z: uz + ud / 2 + 0.1,
        colour: 0x39444d,
      })
      k.box(GW, 0.3, ud + 0.6, { y: GH + 3.45, z: uz, colour: 0xc8ced4 })
      const gz = uz + ud / 2 + 0.16
      k.box(GW - 1.0, 0.16, 0.3, { y: GH + 2.82, z: gz, colour: 0xe2e6ea }) // head
      k.box(GW - 1.0, 0.2, 0.34, { y: GH + 1.26, z: gz, colour: 0xd0d5da }) // cill
      for (let i = 0; i < 12; i++) {
        const x = -(GW - 1.2) / 2 + i * ((GW - 1.2) / 11)
        k.box(0.13, 1.55, 0.3, { x, y: GH + 2.05, z: gz, colour: 0xdbe0e5 })
      }
      k.box(GW - 1.2, 0.09, 0.27, { y: GH + 2.52, z: gz, colour: 0xb9c1c8 })
      k.box(GW - 1.2, 0.34, 0.26, {
        y: GH + 2.66,
        z: gz - 0.02,
        colour: 0x6d7d8c,
      })
      k.box(GW, 0.1, 0.1, {
        y: GH + 1.02,
        z: uz + ud / 2 + 1.5,
        colour: 0xc4cad0,
      })
      for (let i = 0; i < 8; i++) {
        k.box(0.09, 0.95, 0.09, {
          x: -GW / 2 + 0.6 + i * ((GW - 1.2) / 7),
          y: GH + 0.55,
          z: uz + ud / 2 + 1.5,
          colour: 0xb0b7bd,
        })
      }
      return k.build()
    })
    const concreteMaps = assets.get('env/concreteMaps', () =>
      setRepeat(cloneMaps(concrete.create({ stain: 0.55 })), 1, 1),
    )
    /**
     * APRON BOUNCE. The pit building faces the racing surface, which on the
     * morning `grid` shot means it faces AWAY from a 22-degree sun: the facade
     * gets no direct light at all and rendered at sRGB 3,14,31 — black. The IBL
     * is a PMREM of the SKY, so it knows nothing about the sunlit ground.
     * Measured: irradiance on the wall from a 0.2-albedo apron under this sun is
     * ~0.25, giving ~0.015 of wall radiance.
     *
     * This emissive term stands in for that one missing bounce. Calibrated by
     * measurement: 0.185 puts the shaded facade at sRGB 55-60, against 3 before
     * and 97 for the strip-lit interior behind the opening.
     */
    const garageMat = assets.material(
      'env/garage',
      () =>
        new THREE.MeshStandardMaterial({
          ...mapsToMaterial(concreteMaps),
          vertexColors: true,
          color: 0xffffff,
          roughness: 0.74,
          metalness: 0.04,
          envMapIntensity: 0.95,
          emissive: 0xa8a294,
          emissiveIntensity: 0.185,
        }),
    )
    const garages = new THREE.InstancedMesh(garageGeo, garageMat, nBoxes)
    garages.name = 'Garages'
    garages.castShadow = garages.receiveShadow = true

    const interiorGeo = assets.geometry('env/garageInterior', () => {
      const k = new Kit(1)
      const zc = -(BD / 2 + 0.55)
      const H: [number, number] = [0.5, 0.5]
      k.box(IW, 0.16, BD, { y: 0.08, z: zc, uv: H, uvo: [0, 0] }) // floor
      k.box(IW, 0.3, BD, { y: OH + 0.15, z: zc, uv: H, uvo: [0.5, 0] }) // ceiling
      k.box(IW, OH, 0.34, { y: OH / 2, z: -(BD + 0.55), uv: H, uvo: [0, 0.5] })
      for (const sx of [-1, 1]) {
        k.box(0.3, OH, BD, {
          x: sx * (IW / 2 + 0.15),
          y: OH / 2,
          z: zc,
          uv: H,
          uvo: [0.5, 0.5],
        })
      }
      return k.build()
    })
    const interiorMat = assets.material('env/garageInteriorMat', () => {
      const tex = garageInteriorTexture()
      const m = new THREE.MeshStandardMaterial({
        map: tex,
        emissive: 0xffffff,
        emissiveIntensity: 1.0,
        roughness: 0.86,
        metalness: 0.0,
        envMapIntensity: 0.5,
      })
      m.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `
            #include <emissivemap_fragment>
            totalEmissiveRadiance = diffuseColor.rgb * vec3( 0.142, 0.135, 0.118 )
                                  + vec3( 0.0140, 0.0128, 0.0106 );`,
        )
      }
      m.customProgramCacheKey = () => 'apex-garage-interior-fill'
      return m
    })
    const interiors = new THREE.InstancedMesh(interiorGeo, interiorMat, nBoxes)
    interiors.name = 'GarageInteriors'
    interiors.receiveShadow = true

    const fitGeo = assets.geometry('env/garageFitout', () => {
      const k = new Kit(0.7)
      k.box(IW - 0.4, 0.16, 0.3, { y: OH - 0.55, z: -2.6, colour: 0xaeb4ba })
      k.box(IW - 0.4, 0.16, 0.3, { y: OH - 0.55, z: -5.2, colour: 0xaeb4ba })
      for (const sx of [-1, 1])
        k.box(0.16, 0.9, 0.16, {
          x: sx * (IW / 2 - 0.6),
          y: OH - 1.0,
          z: -3.9,
          colour: 0x9ba1a7,
        })
      // Strip lights: the only genuinely bright thing in the room, and what
      for (const z of [-1.9, -4.4, -6.9])
        k.box(IW - 2.2, 0.1, 0.26, {
          y: OH - 0.16,
          z,
          colour: 0xffffff,
          mask: 1,
        })
      k.box(IW - 2.6, 0.1, 0.7, { y: 0.92, z: -BD - 0.05, colour: 0xc2c8ce })
      for (const sx of [-1, 0, 1])
        k.box(0.1, 0.9, 0.1, {
          x: sx * (IW / 2 - 1.7),
          y: 0.45,
          z: -BD + 0.15,
          colour: 0x8f959b,
        })
      k.box(1.05, 1.55, 0.62, {
        x: -IW / 2 + 0.9,
        y: 0.78,
        z: -5.9,
        colour: 0x5b626a,
      })
      k.box(1.05, 1.55, 0.62, {
        x: IW / 2 - 0.9,
        y: 0.78,
        z: -5.9,
        colour: 0x5b626a,
      })
      k.box(0.85, 0.95, 0.55, {
        x: IW / 2 - 1.1,
        y: 0.48,
        z: -2.3,
        colour: 0x6e757c,
      })
      for (let t = 0; t < 5; t++) {
        for (let u = 0; u < 4; u++) {
          k.cyl(0.35, 0.25, 10, {
            x: -IW / 2 + 0.55,
            y: 0.14 + u * 0.26,
            z: -2.2 - t * 0.78,
            colour: 0x4b4d50,
          })
        }
      }
      k.box(1.75, 0.42, 4.4, { y: 0.34, z: -4.2, colour: 0xbcc2c8 })
      k.box(1.05, 0.36, 2.2, { y: 0.68, z: -4.0, colour: 0xc8ced4 })
      k.box(1.55, 0.14, 0.7, { y: 0.24, z: -1.9, colour: 0xa8aeb4 })
      k.box(1.78, 0.09, 0.55, { y: 0.5, z: -4.2, colour: 0x8a9098 }) // seam over the sidepod
      for (const sx of [-1, 1]) {
        for (const z of [-2.9, -5.5])
          k.cyl(0.34, 0.34, 8, {
            x: sx * 0.78,
            y: 0.34,
            z,
            rz: Math.PI / 2,
            colour: 0x35383c,
          })
      }
      return k.build()
    })
    /**
     * INTERIOR FILL. `emissive` in three is a flat per-material constant, which
     * is why the previous attempt had to be set so low that it did nothing: one
     * value has to serve both a white car cover and a black tyre. Multiply it by
     * the surface's own albedo instead and it behaves like a room light — the
     * cover comes up to sRGB ~120, the tyres stay at ~35, and the strip lights
     * (`aMask`, 2.4x) are the brightest thing in the bay by a factor of four.
     */
    const fitMat = assets.material('env/garageFitout', () => {
      const m = new THREE.MeshStandardMaterial({
        color: 0xf2f4f6,
        vertexColors: true,
        roughness: 0.8,
        metalness: 0.15,
        emissive: 0xffffff,
        emissiveIntensity: 1.0,
        envMapIntensity: 0.4,
      })
      m.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            '#include <common>\nattribute float aMask;\nvarying float vApexLamp;',
          )
          .replace(
            '#include <color_vertex>',
            '#include <color_vertex>\nvApexLamp = aMask;',
          )
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            '#include <common>\nvarying float vApexLamp;',
          )
          .replace(
            '#include <emissivemap_fragment>',
            `
            #include <emissivemap_fragment>
            totalEmissiveRadiance = diffuseColor.rgb * vec3( 0.142, 0.135, 0.118 )
                                  * ( 1.0 + 3.0 * vApexLamp )
                                  + vec3( 0.0140, 0.0128, 0.0106 );`,
          )
      }
      m.customProgramCacheKey = () => 'apex-garage-fitout-fill'
      return m
    })
    const fitouts = new THREE.InstancedMesh(fitGeo, fitMat, nBoxes)
    fitouts.name = 'GarageFitout'
    fitouts.receiveShadow = true

    // carries its team's wordmark instead of a pastel swatch.
    const signMat = assets.material(
      'env/garageSign',
      () =>
        new THREE.MeshStandardMaterial({
          map: garageSignTexture(),
          roughness: 0.46,
          metalness: 0.03,
          envMapIntensity: 0.9,
          side: THREE.FrontSide,
        }),
    )
    const sp: number[] = [],
      suv: number[] = [],
      sidx: number[] = []

    for (let i = 0; i < nBoxes; i++) {
      const sm = c.sampleAt(boxS(i))
      const lat = outer - 0.6
      _v.copy(sm.position).addScaledVector(sm.right, lat)
      _v.y = pitY(sm, lat)
      this._alongTrack(sm, _q)
      _m.compose(_v, _q, _one)
      garages.setMatrixAt(i, _m)
      interiors.setMatrixAt(i, _m)
      fitouts.setMatrixAt(i, _m)

      const b = sp.length / 3
      const v0 = 1 - (i + 1) / GARAGE_SIGN_ROWS,
        v1 = 1 - i / GARAGE_SIGN_ROWS
      const yb = _v.y + GH + 0.2,
        yt = _v.y + GH + 1.46
      for (const [ex, u] of [
        [-GW / 2, 0],
        [GW / 2, 1],
      ]) {
        _v2
          .copy(_v)
          .addScaledVector(sm.tangent, ex)
          .addScaledVector(sm.right, 0.28)
        sp.push(_v2.x, yb, _v2.z, _v2.x, yt, _v2.z)
        suv.push(u, v0, u, v1)
      }
      sidx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3)

      const team = TEAMS[i % TEAMS.length]
      const kit = _col.set(team.secondary).getHex()
      const rngG = makeRng(hashSeed(`garage-${i}`))
      const place = (
        dS: number,
        dLat: number,
        pose: number,
        fill = 0,
      ): void => {
        const smj = c.sampleAt(boxS(i) + dS)
        _v3.copy(smj.position).addScaledVector(smj.right, dLat)
        _v3.y = pitY(smj, dLat) + (fill > 0 ? 0.18 : 0.02)
        this._person(
          _v3,
          this._faceTrack(smj, -1, new THREE.Quaternion()),
          rngG() < 0.3 ? kit : _col.set(team.primary).getHex(),
          pose,
          (rngG() - 0.5) * 2.4,
          1,
          fill,
        )
      }
      const BAG = [1, 1, 5, 5, 0, 4, 6, 7, 8, 3]
      const pick = () => BAG[Math.floor(rngG() * BAG.length)]
      for (let j = 0; j < 3; j++) {
        place(
          (j - 1) * 3.4 + (rngG() - 0.5) * 2,
          outer - 3.0 - rngG() * 3.4,
          [0, 4, 6, 8, 3][Math.floor(rngG() * 5)],
          0.19,
        )
      }
      for (const dS of [-2.6, 2.6, -2.6, 2.6]) {
        place(
          dS + (rngG() - 0.5) * 1.5,
          (rngG() < 0.5 ? inner - 3.2 : inner - 6.6) + (rngG() - 0.5) * 1.4,
          pick(),
        )
      }
      place(
        0.4 + (rngG() - 0.5) * 1.6,
        inner - 8.6 + (rngG() - 0.5) * 1.2,
        rngG() < 0.55 ? 2 : 7,
      )
      place(
        -7.0 + (rngG() - 0.5) * 2.4,
        outer + 4.2 + (rngG() - 0.5) * 2.0,
        pick(),
      )
      place(
        7.4 + (rngG() - 0.5) * 2.4,
        outer + 5.4 + (rngG() - 0.5) * 2.0,
        pick(),
      )
      if (rngG() < 0.6)
        place((rngG() - 0.5) * 12, outer + 2.0 + rngG() * 3.0, pick())
    }
    garages.instanceMatrix.needsUpdate = true
    interiors.instanceMatrix.needsUpdate = true
    fitouts.instanceMatrix.needsUpdate = true
    const sg = new THREE.BufferGeometry()
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3))
    sg.setAttribute('uv', new THREE.Float32BufferAttribute(suv, 2))
    sg.setIndex(sidx)
    sg.computeVertexNormals()
    const signs = new THREE.Mesh(sg, signMat)
    signs.name = 'GarageSigns'
    group.add(garages, interiors, fitouts, signs)

    const wallGeo = assets.geometry('env/pitwall', () =>
      new Kit(0.5)
        .box(6.1, 1.06, 0.44, { y: 0.53, colour: 0xe4e7ea })
        .box(6.1, 0.13, 0.54, { y: 1.11, colour: 0xbfc4c9 })
        .build(),
    )
    const wallMat = assets.material(
      'env/pitwall',
      () =>
        new THREE.MeshStandardMaterial({
          ...mapsToMaterial(concreteMaps),
          vertexColors: true,
          color: 0xffffff,
          roughness: 0.8,
          metalness: 0,
          envMapIntensity: 0.8,
        }),
    )
    const wallCount = Math.floor(laneLength / 6.1)
    const wall = new THREE.InstancedMesh(wallGeo, wallMat, wallCount)
    // instanced quad can only show the WHOLE texture, so every segment wore all
    const PW_PANELS = 8
    const pwAdMat = boardMaterial('env/pitwallAd', 'env/boardPitwall', {
      panels: PW_PANELS,
      aspect: 6.1 / 0.95,
      seed: 41,
      height: 176,
    })
    const apos: number[] = [],
      auv: number[] = [],
      aidx: number[] = []
    wall.castShadow = wall.receiveShadow = true
    for (let i = 0; i < wallCount; i++) {
      const sm = c.sampleAt(sStart + i * 6.1)
      const lat = -(hw + 1.6)
      _v.copy(sm.position).addScaledVector(sm.right, lat)
      _v.y = this._edgeY(sm, lat)
      this._alongTrack(sm, _q)
      _m.compose(_v, _q, _one)
      wall.setMatrixAt(i, _m)

      const smB = c.sampleAt(sStart + (i + 1) * 6.1)
      const u0 = (i % PW_PANELS) / PW_PANELS,
        u1 = u0 + 1 / PW_PANELS
      const b = apos.length / 3
      for (const [smj, u] of [
        [sm, u0],
        [smB, u1],
      ] as [EnvironmentCircuitSample, number][]) {
        _v2.copy(smj.position).addScaledVector(smj.right, lat + 0.24)
        const y = this._edgeY(smj, lat)
        apos.push(_v2.x, y + 0.08, _v2.z, _v2.x, y + 1.03, _v2.z)
        auv.push(u, 0, u, 1)
      }
      // Normal must face the racing surface (+right); winding follows.
      aidx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3)
    }
    wall.instanceMatrix.needsUpdate = true
    const pwG = new THREE.BufferGeometry()
    pwG.setAttribute('position', new THREE.Float32BufferAttribute(apos, 3))
    pwG.setAttribute('uv', new THREE.Float32BufferAttribute(auv, 2))
    pwG.setIndex(aidx)
    pwG.computeVertexNormals()
    group.add(wall, new THREE.Mesh(pwG, pwAdMat))

    const stackGeo = assets.geometry('env/pitstack', () => {
      const k = new Kit(0.8)
      for (let i = 0; i < 5; i++)
        k.cyl(0.34, 0.24, 10, { y: 0.13 + i * 0.25, colour: 0x1e1e20 })
      return k.build()
    })
    const trolleyGeo = assets.geometry('env/trolley', () => {
      const k = new Kit(0.8)
      k.box(1.52, 0.6, 0.66, { y: 0.52, colour: 0xc9ced3 })
      for (let d = 0; d < 4; d++)
        k.box(1.42, 0.025, 0.7, { y: 0.26 + d * 0.135, colour: 0x5c6268 })
      k.box(1.56, 0.09, 0.72, { y: 0.87, colour: 0x9aa0a6 }) // worktop
      k.box(1.3, 0.05, 0.54, { y: 0.925, colour: 0x3f454b }) // rubber mat
      k.box(1.44, 0.11, 0.1, { y: 0.795, z: -0.34, colour: 0xd8b23a }) // team band
      k.box(0.075, 0.46, 0.075, { x: -0.72, y: 1.1, colour: 0x8d9298 }) // handle stanchions
      k.box(0.075, 0.46, 0.075, { x: 0.72, y: 1.1, colour: 0x8d9298 })
      k.box(1.58, 0.065, 0.065, { y: 1.32, colour: 0xa8adb2 }) // handle bar
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          k.cyl(0.085, 0.055, 8, {
            x: sx * 0.6,
            y: 0.1,
            z: sz * 0.24,
            rz: Math.PI / 2,
            colour: 0x1c1e21,
          })
        }
      }
      return k.build()
    })
    const kitMat = assets.material(
      'env/pitkit',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          vertexColors: true,
          roughness: 0.88,
          metalness: 0.05,
          envMapIntensity: 0.65,
        }),
    )
    const blanketMat = assets.material('env/pitblanket', () => {
      const m = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.85,
        metalness: 0.02,
        envMapIntensity: 0.6,
      })
      m.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            '#include <common>\nattribute vec3 aBlanket;\nattribute float aMask;',
          )
          .replace(
            '#include <color_vertex>',
            '#include <color_vertex>\nvColor.xyz *= mix( vec3( 1.0 ), aBlanket, aMask );',
          )
      }
      m.customProgramCacheKey = () => 'apex-pit-blanket'
      return m
    })

    const blanketGeo = assets.geometry('env/tyreblanket', () => {
      const k = new Kit(0.8)
      for (let i = 0; i < 4; i++) {
        k.cyl(0.36, 0.3, 12, {
          x: (i - 1.5) * 0.34,
          y: 0.37,
          z: 0.02 * i,
          rx: Math.PI / 2,
          rz: 0.05 * (i % 2 ? 1 : -1),
          colour: i % 2 ? 0x2b2d31 : 0x232529,
        })
        k.cyl(0.365, 0.1, 12, {
          x: (i - 1.5) * 0.34,
          y: 0.37,
          z: 0.02 * i,
          rx: Math.PI / 2,
          rz: 0.05 * (i % 2 ? 1 : -1),
          colour: 0xd8dbdf,
          mask: 1,
        })
      }
      k.box(1.62, 0.07, 0.42, { y: 0.045, colour: 0x8d9298 }) // the rack
      return k.build()
    })
    const gunGeo = assets.geometry('env/wheelgun', () =>
      new Kit(0.8)
        .box(0.16, 0.17, 0.42, { y: 0.1, colour: 0xcf4a1e })
        .cyl(0.045, 0.3, 8, {
          y: 0.1,
          z: 0.32,
          rx: Math.PI / 2,
          colour: 0x6e747a,
        })
        .box(0.09, 0.1, 0.1, { y: 0.05, z: -0.24, colour: 0x2a2d31 })
        .cyl(0.02, 1.1, 6, {
          y: 0.02,
          z: -0.8,
          rx: Math.PI / 2,
          colour: 0x1c1e21,
        })
        .build(),
    )

    const stackM: THREE.Matrix4[] = [],
      trolleyM: THREE.Matrix4[] = [],
      blanketM: THREE.Matrix4[] = [],
      gunM: THREE.Matrix4[] = []
    const rng = this.rng
    for (let i = 0; i < nBoxes; i++) {
      const s = boxS(i)
      for (let j = 0; j < 3; j++) {
        const smj = c.sampleAt(s + (j - 1) * 2.3 + (rng() - 0.5) * 0.5)
        const lat = inner - 7.7 - rng() * 0.5
        _v.copy(smj.position).addScaledVector(smj.right, lat)
        _v.y = pitY(smj, lat) + 0.02
        this._alongTrack(smj, _q)
        _q.multiply(_qb.setFromAxisAngle(UP, (rng() - 0.5) * 0.26))
        _m.compose(_v, _q, _one)
        blanketM.push(_m.clone())
      }
      for (const [dS, dL] of [
        [-1.7, -1.5],
        [-1.7, 1.5],
        [1.9, -1.5],
        [1.9, 1.5],
      ]) {
        const smj = c.sampleAt(s + dS + (rng() - 0.5) * 0.6)
        const lat = inner - 4.8 + dL + (rng() - 0.5) * 0.5
        _v.copy(smj.position).addScaledVector(smj.right, lat)
        _v.y = pitY(smj, lat) + 0.02
        this._alongTrack(smj, _q)
        _q.multiply(_qb.setFromAxisAngle(UP, (rng() - 0.5) * 1.9))
        _m.compose(_v, _q, _one)
        gunM.push(_m.clone())
      }
      for (let j = 0; j < 6; j++) {
        const inBay = j >= 4
        const smj = c.sampleAt(
          s + (inBay ? (j === 4 ? -5.6 : 5.6) : j < 2 ? -5.2 : 5.2),
        )
        const lat = inBay ? outer - 6.4 : outer + 3.4 + (j % 2) * 1.05
        _v.copy(smj.position).addScaledVector(smj.right, lat)
        _v.y = pitY(smj, lat) + 0.02
        this._alongTrack(smj, _q)
        _m.compose(_v, _q, _one)
        stackM.push(_m.clone())
      }
      for (let j = 0; j < 2; j++) {
        const smj = c.sampleAt(s + (j ? 7.2 : -7.2))
        const lat = outer + 6.0
        _v.copy(smj.position).addScaledVector(smj.right, lat)
        _v.y = pitY(smj, lat) + 0.02
        this._alongTrack(smj, _q)
        _q.multiply(_qb.setFromAxisAngle(UP, (rng() - 0.5) * 0.5))
        _m.compose(_v, _q, _one)
        trolleyM.push(_m.clone())
      }
    }
    const stacks = new THREE.InstancedMesh(stackGeo, kitMat, stackM.length)
    stacks.castShadow = stacks.receiveShadow = true
    stackM.forEach((m, i) => stacks.setMatrixAt(i, m))
    stacks.instanceMatrix.needsUpdate = true
    const trolleys = new THREE.InstancedMesh(
      trolleyGeo,
      kitMat,
      trolleyM.length,
    )
    trolleys.castShadow = trolleys.receiveShadow = true
    trolleyM.forEach((m, i) => trolleys.setMatrixAt(i, m))
    trolleys.instanceMatrix.needsUpdate = true
    group.add(stacks, trolleys)
    const blankets = new THREE.InstancedMesh(
      blanketGeo,
      blanketMat,
      blanketM.length,
    )
    blankets.castShadow = blankets.receiveShadow = true
    const bc = new Float32Array(blanketM.length * 3)
    const bRng = makeRng(hashSeed('pit-blankets'))
    const COMPOUND = [0xc0392b, 0xd8c33a, 0xdadde0]
    blanketM.forEach((m, i) => {
      blankets.setMatrixAt(i, m)
      _col.setHex(
        COMPOUND[Math.floor(bRng() * COMPOUND.length)],
        THREE.SRGBColorSpace,
      )
      bc[i * 3] = _col.r
      bc[i * 3 + 1] = _col.g
      bc[i * 3 + 2] = _col.b
    })
    blankets.instanceMatrix.needsUpdate = true
    blankets.geometry.setAttribute(
      'aBlanket',
      new THREE.InstancedBufferAttribute(bc, 3),
    )
    const guns = new THREE.InstancedMesh(gunGeo, kitMat, gunM.length)
    guns.castShadow = guns.receiveShadow = true
    gunM.forEach((m, i) => guns.setMatrixAt(i, m))
    guns.instanceMatrix.needsUpdate = true
    group.add(blankets, guns)
    return group
  },
  _buildGantries(this: Environment): THREE.Group {
    const c = this.circuit
    const group = new THREE.Group()
    group.name = 'Gantries'
    const span = c.halfWidth * 2 + 22

    const gantryGeo = assets.geometry('env/gantry', () => {
      const k = new Kit(0.35)
      const legH = 9.8
      for (const dy of [-0.55, 0.55]) {
        for (const dz of [-0.5, 0.5])
          k.box(span, 0.2, 0.2, { y: legH + dy, z: dz })
      }
      const bays = 22
      for (let i = 0; i <= bays; i++) {
        const x = -span / 2 + (i * span) / bays
        k.box(0.13, 1.35, 0.13, {
          x,
          y: legH,
          z: -0.5,
          rz: 0.55 * (i % 2 ? 1 : -1),
        })
        k.box(0.13, 1.35, 0.13, {
          x,
          y: legH,
          z: 0.5,
          rz: 0.55 * (i % 2 ? -1 : 1),
        })
        if (i % 2 === 0) k.box(0.13, 0.13, 1.2, { x, y: legH + 0.55 })
      }
      for (const side of [-1, 1]) {
        const lx = side * (span / 2 - 0.6)
        for (const dz of [-0.55, 0.55]) {
          k.box(0.26, legH, 0.26, { x: lx, y: legH / 2, z: dz })
          k.box(0.26, legH, 0.26, { x: lx - side * 1.15, y: legH / 2, z: dz })
        }
        for (let i = 0; i < 7; i++) {
          k.box(1.55, 0.12, 0.12, {
            x: lx - side * 0.58,
            y: 0.9 + i * 1.35,
            z: -0.55,
          })
          k.box(1.55, 0.12, 0.12, {
            x: lx - side * 0.58,
            y: 0.9 + i * 1.35,
            z: 0.55,
          })
          k.box(0.12, 1.75, 0.12, {
            x: lx - side * 0.58,
            y: 1.5 + i * 1.35,
            z: -0.55,
            rz: 0.7 * (i % 2 ? 1 : -1),
          })
        }
        k.box(2.0, 0.4, 1.7, { x: lx - side * 0.58, y: 0.2, colour: 0xd0d4d8 })
      }
      return k.build()
    })
    const gantryMat = assets.material(
      'env/gantryMat',
      () =>
        new THREE.MeshStandardMaterial({
          ...mapsToMaterial(
            assets.get('env/railMaps', () =>
              setRepeat(cloneMaps(brushedMetal.create({ roughBase: 0.45 })), 1, 1),
            ),
          ),
          vertexColors: true,
          color: 0xd2d6da,
          roughness: 0.8,
          metalness: 0.85,
          envMapIntensity: 1.2,
        }),
    )
    const bannerW = span - 5,
      bannerH = 2.1
    const bannerMat = boardMaterial(
      'env/gantryBanner',
      'env/boardGantry',
      { panels: 8, aspect: bannerW / 8 / bannerH, seed: 88, height: 176 },
      { roughness: 0.5, side: THREE.DoubleSide, envMapIntensity: 0.9 },
    )
    const bannerGeo = new THREE.PlaneGeometry(bannerW, bannerH)

    const place = (
      s: number,
    ): {
      sm: EnvironmentCircuitSample
      q: THREE.Quaternion
      base: THREE.Vector3
    } => {
      const sm = c.sampleAt(s)
      const q = new THREE.Quaternion().setFromRotationMatrix(
        _m2.makeBasis(_fa.copy(sm.right), UP, _fb.copy(sm.tangent).negate()),
      )
      const base = sm.position.clone()
      base.y = this._edgeY(sm, 0) - 0.06
      const m = new THREE.Mesh(gantryGeo, gantryMat)
      m.position.copy(base)
      m.quaternion.copy(q)
      m.castShadow = true
      group.add(m)
      const b = new THREE.Mesh(bannerGeo, bannerMat)
      b.position.copy(base).addScaledVector(UP, 11.3)
      b.quaternion.copy(q)
      group.add(b)
      return { sm, q, base }
    }

    const sf = place(0)
    for (const z of c.drsZones) place(z.startS)

    const barGeo = assets.geometry('env/lightbar', () =>
      new Kit(0.5)
        .box(9.6, 1.8, 0.36, { colour: 0x0a0b0d })
        .box(10.0, 0.16, 0.5, { y: 0.98, colour: 0x2a2d31 })
        .box(10.0, 0.16, 0.5, { y: -0.98, colour: 0x2a2d31 })
        .build(),
    )
    const barMat = assets.material(
      'env/lightbarMat',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          vertexColors: true,
          roughness: 0.4,
          metalness: 0.2,
          envMapIntensity: 0.8,
        }),
    )
    const bar = new THREE.Mesh(barGeo, barMat)
    bar.position.copy(sf.base).addScaledVector(UP, 8.2)
    bar.quaternion.copy(sf.q)
    group.add(bar)

    const lightGeo = new THREE.SphereGeometry(0.26, 12, 8)
    // three folds `instanceColor` into `vColor`, and `vColor` only multiplies
    // `diffuseColor` — `totalEmissiveRadiance` never sees it. So `setStartLights`
    const lightMat = assets.material('env/startlight', () => {
      const m = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.25,
        metalness: 0.1,
        emissive: new THREE.Color(0xff1a06),
        emissiveIntensity: 3.6,
      })
      m.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\n\t#ifdef USE_COLOR\n\ttotalEmissiveRadiance *= vColor.rgb;\n\t#endif',
        )
      }
      m.customProgramCacheKey = () => 'apex-startlight-emissive'
      return m
    })
    const lights = new THREE.InstancedMesh(lightGeo, lightMat, 10)
    lights.instanceColor = new THREE.InstancedBufferAttribute(
      new Float32Array(30),
      3,
    )
    for (let i = 0; i < 10; i++) {
      _v.copy(sf.base)
        .addScaledVector(sf.sm.right, ((i % 5) - 2) * 1.8)
        .addScaledVector(UP, 8.2 + (i < 5 ? 0.44 : -0.44))
      _m.compose(_v, sf.q, _one)
      lights.setMatrixAt(i, _m)
    }
    lights.instanceMatrix.needsUpdate = true
    group.add(lights)
    this.startLights = lights
    this.setStartLights(2)
    return group
  },
  setStartLights(this: Environment, n: number): void {
    const inst = this.startLights
    if (!inst || !inst.instanceColor) return
    for (let i = 0; i < 10; i++) {
      const on = i % 5 < n
      _col.setRGB(on ? 1 : 0.055, on ? 0.09 : 0.014, on ? 0.05 : 0.014)
      inst.setColorAt(i, _col)
    }
    inst.instanceColor.needsUpdate = true
  },
}
