import * as THREE from 'three'
import type { MeshStandardNodeMaterial, Node } from 'three/webgpu'
import {
  Fn,
  abs,
  cameraPosition,
  cameraViewMatrix,
  clamp,
  cos,
  dot,
  float,
  floor,
  fract,
  fwidth,
  length,
  materialColor,
  max,
  mix,
  normalView,
  positionWorld,
  pow,
  reference,
  select,
  sign,
  sin,
  smoothstep,
  texture,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'

export interface TurfGradeOptions {
  shadow?: THREE.ColorRepresentation
  mid?: THREE.ColorRepresentation
  dry?: THREE.ColorRepresentation
  dirt?: THREE.ColorRepresentation
  stripeMetres?: number
  stripeAxis?: number
  stripeAmount?: number
  uvPerMetre?: number
  stripeWorld?: boolean
  stripeAngle?: number
  macroA?: number
  macroB?: number
  parcelMetres?: number
  parcelAmount?: number
  fine?: number
  albedoRetention?: number
  groundPatchAmount?: number
  stochasticTiling?: boolean
  key?: string
}

const turfHash = Fn(([i]: [Node<'vec2'>]) =>
  fract(sin(dot(i, vec2(127.1, 311.7))).mul(43758.5453)),
)

const turfNoise = Fn(([p]: [Node<'vec2'>]) => {
  const i = floor(p)
  const f = fract(p).toVar()
  f.assign(f.mul(f).mul(float(3.0).sub(f.mul(2.0))))
  const h = fract(
    sin(
      vec4(
        dot(i, vec2(127.1, 311.7)),
        dot(i.add(vec2(1.0, 0.0)), vec2(127.1, 311.7)),
        dot(i.add(vec2(0.0, 1.0)), vec2(127.1, 311.7)),
        dot(i.add(vec2(1.0, 1.0)), vec2(127.1, 311.7)),
      ),
    ).mul(43758.5453),
  )
  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y)
})

const turfTileOffset = Fn(([cell]: [Node<'vec2'>]) =>
  fract(
    sin(
      vec2(dot(cell, vec2(127.1, 311.7)), dot(cell, vec2(269.5, 183.3))),
    ).mul(43758.5453),
  ),
)

export function applyTurfGrade<T extends MeshStandardNodeMaterial>(
  mat: T,
  o: TurfGradeOptions = {},
): T {
  const shadow = new THREE.Color(o.shadow ?? 0x37402a)
  const mid = new THREE.Color(o.mid ?? 0x636c49)
  const dry = new THREE.Color(o.dry ?? 0x9c9d78)
  const dirt = new THREE.Color(o.dirt ?? 0x6d5f45)
  const stripeM = o.stripeMetres ?? 0
  const stripeAxis = o.stripeAxis ?? 0
  const stripeAmt = o.stripeAmount ?? 0.11
  const uvPerMetre = o.uvPerMetre ?? 1 / 3
  const stripeWorld = !!o.stripeWorld
  const stripeAngle = o.stripeAngle ?? 0.0
  const macroA = o.macroA ?? 0.0135
  const macroB = o.macroB ?? 0.0018
  const parcelM = o.parcelMetres ?? 0
  const parcelAmt = o.parcelAmount ?? 0.0
  const fine = o.fine ?? 0.1
  const albedoRetention = THREE.MathUtils.clamp(o.albedoRetention ?? 0, 0, 1)
  const stochastic = o.stochasticTiling ?? false
  const groundPatches = THREE.MathUtils.clamp(o.groundPatchAmount ?? 0, 0, 1)

  const uShadow = reference('value', 'color', { value: shadow })
  const uMid = reference('value', 'color', { value: mid })
  const uDry = reference('value', 'color', { value: dry })
  const uDirt = reference('value', 'color', { value: dirt })

  const baseColor = (mat.colorNode ?? materialColor) as Node<'vec3'>
  const map = mat.map
  const mapUv = map
    ? uv().mul(vec2(map.repeat.x, map.repeat.y))
    : uv()

  mat.colorNode = Fn(() => {
    const src = (
      stochastic && map
        ? (() => {
            const grid = vec2(
              mapUv.x,
              mapUv.x.mul(-0.57735).add(mapUv.y.mul(1.154701)),
            ).mul(1.45)
            const cell = floor(grid)
            const f = fract(grid)
            const third = float(1.0).sub(f.x).sub(f.y)
            const upper = third.lessThan(0.0)
            const corner = cell.add(select(upper, vec2(1.0), vec2(0.0)))
            const wRaw = select(
              upper,
              vec3(third.negate(), float(1.0).sub(f.y), float(1.0).sub(f.x)),
              vec3(third, f.x, f.y),
            )
            const w2 = wRaw.mul(wRaw)
            const w = w2.div(dot(w2, vec3(1.0)))
            return texture(map, mapUv.add(turfTileOffset(corner)))
              .rgb.mul(w.x)
              .add(
                texture(
                  map,
                  mapUv.add(turfTileOffset(cell.add(vec2(1.0, 0.0)))),
                ).rgb.mul(w.y),
              )
              .add(
                texture(
                  map,
                  mapUv.add(turfTileOffset(cell.add(vec2(0.0, 1.0)))),
                ).rgb.mul(w.z),
              )
          })()
        : baseColor
    ).toVar()

    const lumaWeights = vec3(0.32, 0.55, 0.13)
    const turfL = dot(src, lumaWeights).toVar()
    if (!stochastic && map) {
      turfL.assign(
        mix(turfL, dot(texture(map, mapUv.mul(0.173)).rgb, lumaWeights), 0.42),
      )
      turfL.mulAssign(
        float(0.8).add(
          dot(texture(map, mapUv.mul(0.041)).rgb, lumaWeights).mul(1.2),
        ),
      )
    }

    const t = clamp(float(0.5).add(turfL.sub(0.092).mul(4.6)), 0.0, 1.0)
    const turf = select(
      t.lessThan(0.5),
      mix(uShadow, uMid, t.mul(2.0)),
      mix(uMid, uDry, t.sub(0.5).mul(2.0)),
    ).toVar()

    const m1 = turfNoise(positionWorld.xz.mul(macroA))
    const m2 = turfNoise(positionWorld.xz.mul(macroB).add(31.7))
    const m3 = turfNoise(positionWorld.xz.mul(0.115).add(7.3))
    const mm = clamp(m1.mul(0.58).add(m2.mul(0.42)), 0.0, 1.0)
    turf.assign(mix(turf, uDry, smoothstep(0.54, 0.96, mm).mul(0.72)))
    turf.assign(
      mix(turf, uShadow, float(1.0).sub(smoothstep(0.06, 0.46, mm)).mul(0.58)),
    )
    turf.mulAssign(float(0.88).add(m3.mul(0.24)))

    const turfFar = float(1.0).sub(
      smoothstep(130.0, 260.0, length(positionWorld.sub(cameraPosition))),
    )
    const fr = vec2(
      positionWorld.x.mul(0.802).sub(positionWorld.z.mul(0.597)),
      positionWorld.x.mul(0.597).add(positionWorld.z.mul(0.802)),
    )
    const f1 = turfNoise(fr.mul(1.7).add(4.1))
    const f2 = turfNoise(fr.yx.mul(0.52).add(19.3))
    turf.mulAssign(
      float(1.0)
        .add(f1.sub(0.5).mul(fine * 2.0))
        .add(f2.sub(0.5).mul(fine * 1.6)),
    )

    if (parcelM > 0) {
      const pq = positionWorld.xz.div(parcelM)
      const pi = floor(pq)
      const ph = turfHash(pi)
      const ph2 = turfHash(pi.add(71.3))
      const ph3 = turfHash(pi.mul(1.37).add(11.9))
      const pf = abs(fract(pq).sub(0.5))
      const edgeSoft = float(1.0).sub(smoothstep(0.36, 0.5, max(pf.x, pf.y)))
      const amt = mix(0.55, 1.0, edgeSoft).mul(parcelAmt)
      const plough = smoothstep(0.7, 0.97, ph2)
      turf.assign(mix(turf, uDry, amt.mul(smoothstep(0.38, 1.0, ph))))
      turf.assign(mix(turf, uDirt, amt.mul(plough).mul(0.95)))
      turf.mulAssign(float(1.0).add(amt.mul(ph2.sub(0.5)).mul(0.5)))
      const pang = ph3.mul(Math.PI)
      const ppitch = mix(4.6, 9.0, ph)
      const cord = sin(
        dot(positionWorld.xz, vec2(cos(pang), sin(pang)))
          .mul(Math.PI * 2)
          .div(ppitch),
      )
      turf.mulAssign(
        float(1.0).add(
          amt.mul(mix(0.052, 0.105, plough)).mul(cord).mul(turfFar),
        ),
      )
      const hedge = smoothstep(0.4885, 0.499, max(pf.x, pf.y))
      turf.assign(mix(turf, uShadow.mul(0.66), hedge.mul(0.8)))
      const bh = turfNoise(
        positionWorld.xz.mul(1 / (parcelM * 4.2)).add(5.7),
      )
      turf.mulAssign(float(0.9).add(bh.mul(0.22)))
    }

    const out = mix(turf, src, albedoRetention).toVar()

    if (groundPatches > 0) {
      const patchFade = float(1.0).sub(
        smoothstep(85.0, 220.0, length(positionWorld.sub(cameraPosition))),
      )
      const patchField = m3.mul(0.54).add(f2.mul(0.29)).add(f1.mul(0.17))
      const thinning = smoothstep(0.49, 0.77, patchField)
      const worldUpInView = (
        cameraViewMatrix.mul(vec4(0.0, 1.0, 0.0, 0.0)) as Node<'vec4'>
      ).xyz
      const slope = float(1.0).sub(abs(dot(normalView.normalize(), worldUpInView)))
      const exposed = smoothstep(
        0.025,
        0.21,
        slope.add(patchField.sub(0.5).mul(0.1)),
      )
      const patchGrain = float(0.87).add(f1.mul(0.26))
      const patchColor = mix(uDry, uDirt, exposed).mul(patchGrain)
      out.assign(
        mix(out, patchColor, patchFade.mul(thinning).mul(groundPatches)),
      )
    }

    if (stripeM > 0) {
      const sAxis = stripeWorld
        ? dot(
            positionWorld.xz,
            vec2(Math.cos(stripeAngle), Math.sin(stripeAngle)),
          )
        : (stripeAxis ? mapUv.x : mapUv.y).div(uvPerMetre)
      const sp = sin(sAxis.mul(Math.PI / stripeM))
      const lit = sign(sp).mul(pow(abs(sp), 0.42))
      // hotlap-style fwidth anti-moiré fade so mowed stripes never shimmer far away.
      const stripeAA = float(1.0).sub(smoothstep(0.4, 1.4, fwidth(sAxis)))
      out.mulAssign(
        float(1.0).add(
          lit
            .mul(stripeAmt)
            .mul(stripeAA)
            .mul(stripeWorld ? turfFar : 1.0),
        ),
      )
    }

    return out
  })()

  mat.needsUpdate = true
  return mat
}

export const turfGrade = defineShader({
  ...shaders.turfGrade,
  previewRenderers: tslRenderers,
  apply: applyTurfGrade,
})

export default shaders.turfGrade
