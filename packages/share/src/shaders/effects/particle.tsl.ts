import { AdditiveBlending, NormalBlending } from 'three'
import type * as THREE from 'three'
import { NodeMaterial, type Node } from 'three/webgpu'
import {
  Discard,
  Fn,
  If,
  abs,
  attribute,
  cameraProjectionMatrix,
  clamp,
  cos,
  dot,
  exp,
  float,
  floor,
  fract,
  length,
  max,
  min,
  mix,
  mod,
  modelViewMatrix,
  perspectiveDepthToViewZ,
  positionLocal,
  pow,
  reference,
  screenCoordinate,
  screenUV,
  select,
  sin,
  smoothstep,
  sqrt,
  uv,
  varying,
  varyingProperty,
  vec2,
  vec3,
  vec4,
  viewportDepthTexture,
  viewportSharedTexture,
} from 'three/tsl'
import { textureUniform } from '../../lib/shaders/textureUniform.tsl'
import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'

export interface ParticleUniforms {
  uMap: { value: THREE.Texture | null }
  uAtlas: { value: THREE.Vector2 }
  uFadeIn: { value: number }
  uFadeOut: { value: number }
  uOpacity: { value: number }
  uSpin: { value: number }
  uSunDir: { value: THREE.Vector3 }
  uSunColour: { value: THREE.Color }
  uAmbColour: { value: THREE.Color }
  uGroundColour: { value: THREE.Color }
  uDepth: { value: THREE.Texture | null }
  uRes: { value: THREE.Vector2 }
  uNear: { value: number }
  uFar: { value: number }
  uSoft: { value: number }
  uSoftOn: { value: number }
  uFogColour: { value: THREE.Color }
  uFogDensity: { value: number }
  uScene: { value: THREE.Texture | null }
  uRefract: { value: number }
  uTime: { value: number }
  uPixelScale: { value: number }
  uStretch: { value: number }
  uHalfRes: { value: THREE.Vector2 }
  uCamVel: { value: THREE.Vector3 }
  uCamRel: { value: number }
  uMaxStreak: { value: number }
  uMaxPx: { value: number }
}

export interface ParticleOptions {
  stretch?: boolean
  chip?: boolean
  erode?: boolean
  soft?: boolean
  lit?: boolean
  ember?: boolean
  refract?: boolean
  additive?: boolean
  useViewportTextures?: boolean
}

const luma = (c: Node<'vec3'>) => dot(c, vec3(0.2126, 0.7152, 0.0722))

/**
 * Instanced-quad particle material for WebGPU and WebGL 2.
 * Geometry should be an `InstancedBufferGeometry` from a unit `PlaneGeometry(1, 1)`
 * with instanced attributes: `aPos` (vec3), `aSize` (float), `aLife` (float),
 * `aColour` (vec3), `aSeed` (float), `aVel` (vec3), `aAlpha` (float).
 */
export function createParticleMaterial(
  uniforms: ParticleUniforms,
  options: ParticleOptions = {},
): NodeMaterial {
  const {
    stretch = false,
    chip = false,
    erode = false,
    soft = false,
    lit = false,
    ember = false,
    refract = false,
    additive = false,
    useViewportTextures = false,
  } = options

  const material = new NodeMaterial()
  material.name = 'Particle'
  material.transparent = true
  material.blending = additive ? AdditiveBlending : NormalBlending
  material.depthWrite = false
  material.toneMapped = false

  const aPos = attribute<'vec3'>('aPos', 'vec3')
  const aSize = attribute<'float'>('aSize', 'float')
  const aLife = attribute<'float'>('aLife', 'float')
  const aColour = attribute<'vec3'>('aColour', 'vec3')
  const aSeed = attribute<'float'>('aSeed', 'float')
  const aVel = attribute<'vec3'>('aVel', 'vec3')
  const aAlpha = attribute<'float'>('aAlpha', 'float')

  const uPixelScale = reference('value', 'float', uniforms.uPixelScale)
  const uStretch = reference('value', 'float', uniforms.uStretch)
  const uHalfRes = reference('value', 'vec2', uniforms.uHalfRes)
  const uCamVel = reference('value', 'vec3', uniforms.uCamVel)
  const uCamRel = reference('value', 'float', uniforms.uCamRel)
  const uMaxStreak = reference('value', 'float', uniforms.uMaxStreak)
  const uMaxPx = reference('value', 'float', uniforms.uMaxPx)

  const sampleMap = textureUniform(uniforms.uMap, true)
  const sampleDepth = textureUniform(uniforms.uDepth, false)
  const sampleScene = textureUniform(uniforms.uScene, true)
  const uAtlas = reference('value', 'vec2', uniforms.uAtlas)
  const uFadeIn = reference('value', 'float', uniforms.uFadeIn)
  const uFadeOut = reference('value', 'float', uniforms.uFadeOut)
  const uOpacity = reference('value', 'float', uniforms.uOpacity)
  const uSpin = reference('value', 'float', uniforms.uSpin)
  const uSunDir = reference('value', 'vec3', uniforms.uSunDir)
  const uSunColour = reference('value', 'color', uniforms.uSunColour)
  const uAmbColour = reference('value', 'color', uniforms.uAmbColour)
  const uGroundColour = reference('value', 'color', uniforms.uGroundColour)
  const uRes = reference('value', 'vec2', uniforms.uRes)
  const uNear = reference('value', 'float', uniforms.uNear)
  const uFar = reference('value', 'float', uniforms.uFar)
  const uSoft = reference('value', 'float', uniforms.uSoft)
  const uSoftOn = reference('value', 'float', uniforms.uSoftOn)
  const uFogColour = reference('value', 'color', uniforms.uFogColour)
  const uFogDensity = reference('value', 'float', uniforms.uFogDensity)
  const uRefract = reference('value', 'float', uniforms.uRefract)
  const uTime = reference('value', 'float', uniforms.uTime)

  const vUv = varying(uv(), 'vUv')
  const vLife = varyingProperty('float', 'vLife')
  const vColour = varyingProperty('vec3', 'vColour')
  const vSeed = varyingProperty('float', 'vSeed')
  const vAlpha = varyingProperty('float', 'vAlpha')
  const vRadius = varyingProperty('float', 'vRadius')
  const vViewZ = varyingProperty('float', 'vViewZ')
  const vBig = varyingProperty('float', 'vBig')
  const vSizePx = varyingProperty('float', 'vSizePx')
  const vLenPx = varyingProperty('float', 'vLenPx')
  const vDir = varyingProperty('vec2', 'vDir')

  material.vertexNode = Fn(() => {
    vLife.assign(aLife)
    vColour.assign(aColour)
    vSeed.assign(aSeed)
    vAlpha.assign(aAlpha)
    vRadius.assign(aSize)

    const mv = modelViewMatrix.mul(vec4(aPos, 1.0))
    const cH = cameraProjectionMatrix.mul(mv).toVar()
    vViewZ.assign(mv.z.negate())

    const lenPx = float(0.0).toVar()
    const dir = vec2(0.0, 1.0).toVar()

    if (stretch) {
      const sVel = aVel.sub(uCamVel.mul(uCamRel))
      const mvT = modelViewMatrix.mul(vec4(aPos.sub(sVel.mul(uStretch)), 1.0))
      const cT = cameraProjectionMatrix.mul(mvT)
      const d = cH.xy
        .div(max(cH.w, 1e-4))
        .sub(cT.xy.div(max(cT.w, 1e-4)))
        .mul(uHalfRes)
      const rawLen = min(length(d), uMaxStreak)
      const active = rawLen.greaterThan(0.75)
      lenPx.assign(select(active, rawLen, float(0.0)))
      dir.assign(select(active, d.div(max(rawLen, 1e-4)), vec2(0.0, 1.0)))
    }

    const rawPx = aSize.mul(uPixelScale).div(max(mv.z.negate(), 0.35))
    const capOn = uMaxPx.greaterThan(0.0)
    const bigFactor = select(
      capOn,
      clamp(uMaxPx.mul(1.75).sub(rawPx).div(uMaxPx.mul(0.75)), 0.0, 1.0),
      float(1.0),
    )
    const cappedPx = select(capOn, min(rawPx, uMaxPx.mul(1.75)), rawPx)
    const sizePx = clamp(
      stretch ? cappedPx.add(lenPx.mul(2.0)) : cappedPx,
      1.0,
      1024.0,
    )

    vBig.assign(bigFactor)
    vSizePx.assign(sizePx)
    vLenPx.assign(lenPx)
    vDir.assign(dir)

    // Expand the unit quad [-0.5, 0.5] in clip space so its pixel size matches sizePx.
    const offsetNdc = positionLocal.xy.mul(sizePx).div(max(uHalfRes, vec2(1.0)))
    cH.xy.addAssign(offsetNdc.mul(cH.w))

    return select(aLife.greaterThanEqual(1.0), vec4(2.0, 2.0, 2.0, 1.0), cH)
  })()

  material.fragmentNode = Fn(() => {
    If(vLife.greaterThanEqual(1.0), () => {
      Discard()
    })

    const q = vUv.sub(0.5)

    const alpha = float(0.0).toVar()
    const albedo = vec3(1.0, 1.0, 1.0).toVar()
    const thick = float(0.0).toVar()
    const nz = float(0.0).toVar()
    const hotMask = float(0.0).toVar()
    const sampleUv = vec2(0.0, 0.0).toVar()

    if (stretch) {
      const p = q.mul(vSizePx)
      const along = dot(p, vDir)
      const across = dot(p, vec2(vDir.y.negate(), vDir.x))
      const L = vLenPx
      const t = clamp(along, L.negate(), 0.0)
      const dist = length(vec2(along.sub(t), across))
      const R = max(0.75, vSizePx.sub(vLenPx.mul(2.0)).mul(0.5))
      const core = clamp(float(1.0).sub(dist.div(R)), 0.0, 1.0)
      const head = clamp(float(1.0).add(along.div(max(L, 1.0))), 0.0, 1.0)
      const glow = exp(dist.div(clamp(R.mul(1.4), 1.15, 3.2)).negate())
      const head2 = head.mul(head)
      alpha.assign(
        pow(core, 1.6)
          .mul(mix(0.05, 1.0, head2))
          .add(glow.mul(0.2).mul(mix(0.02, 1.0, head2))),
      )
      hotMask.assign(pow(core, 3.5).mul(head))
      const c2 = core.mul(core)
      const c4 = c2.mul(c2)
      albedo.assign(vec3(1.0).add(vec3(0.35).mul(c4.mul(c4)).mul(head)))
      nz.assign(sqrt(max(0.0, float(1.0).sub(core))))
    } else {
      const atlasCells = uAtlas.x.mul(uAtlas.y)
      const cellIdx = min(floor(vSeed.mul(atlasCells)), atlasCells.sub(1.0))
      const spinSeed = chip ? fract(vSeed.mul(atlasCells)) : vSeed
      const ang = spinSeed
        .mul(Math.PI * 2)
        .add(uSpin.mul(vLife).mul(spinSeed.sub(0.5)).mul(5.0))
      const ca = cos(ang)
      const sa = sin(ang)
      const r = vec2(
        ca.mul(q.x).sub(sa.mul(q.y)),
        sa.mul(q.x).add(ca.mul(q.y)),
      ).add(0.5)
      If(
        r.x
          .lessThan(0.0)
          .or(r.x.greaterThan(1.0))
          .or(r.y.lessThan(0.0))
          .or(r.y.greaterThan(1.0)),
        () => {
          Discard()
        },
      )
      const cell = vec2(mod(cellIdx, uAtlas.x), floor(cellIdx.div(uAtlas.x)))
      sampleUv.assign(cell.add(r).div(uAtlas))
      const tex = sampleMap(sampleUv).toVar()
      alpha.assign(tex.a)
      thick.assign(tex.r)
      const rr = min(1.0, dot(q.mul(2.0), q.mul(2.0)))
      nz.assign(sqrt(float(1.0).sub(rr)))

      if (chip) {
        albedo.assign(vec3(float(0.55).add(tex.r.mul(0.7))))
        alpha.assign(smoothstep(0.3, 0.62, alpha))
        thick.assign(0.1)
      }

      if (erode) {
        const erosion = mix(tex.g, tex.b, 0.45)
        const late = smoothstep(0.35, 1.0, vLife)
        const erodeMask = smoothstep(
          late.mul(0.68),
          late.mul(0.68).add(0.34),
          erosion.mul(0.9).add(alpha.mul(0.4)),
        )
        alpha.mulAssign(mix(1.0, erodeMask, late))
      }
    }

    If(alpha.lessThanEqual(0.0), () => {
      Discard()
    })

    const fade = smoothstep(0.0, uFadeIn, vLife)
      .mul(float(1.0).sub(smoothstep(uFadeOut, 1.0, vLife)))
      .mul(vBig)
      .toVar()

    if (soft) {
      const fadeByDepth = (sceneD: Node<'float'>) => {
        const sceneZ = perspectiveDepthToViewZ(sceneD, uNear, uFar).negate()
        const myZ = vViewZ.sub(nz.mul(vRadius))
        const s = clamp(sceneZ.sub(myZ).div(uSoft), 0.0, 1.0)
        fade.mulAssign(s.mul(s).mul(float(3.0).sub(s.mul(2.0))))
      }
      if (useViewportTextures) {
        fadeByDepth(viewportDepthTexture().r)
      } else {
        If(uSoftOn.greaterThan(0.5), () => {
          fadeByDepth(sampleDepth(screenCoordinate.xy.div(uRes)).x)
        })
      }
    }

    if (lit) {
      const n = vec3(q.mul(2.0), nz)
      const ndl = dot(n, uSunDir)
      const wrap = max(0.0, ndl.mul(0.6).add(0.4))
      const trans = pow(max(0.0, ndl.mul(-0.7).add(0.3)), 3.0)
      const shadow = mix(1.0, 0.3, thick)
      const litCol = uAmbColour
        .mul(float(0.62).add(nz.mul(0.38)))
        .add(uGroundColour.mul(float(0.3).sub(nz.mul(0.22))))
        .add(uSunColour.mul(wrap).mul(shadow))
        .add(
          uSunColour
            .mul(trans)
            .mul(0.85)
            .mul(float(1.0).sub(thick.mul(0.55))),
        )
      albedo.mulAssign(litCol)
    }

    if (ember) {
      const k = pow(vLife, float(0.9).mul(float(0.72).add(vSeed.mul(0.62))))
      const hot = vec3(9.0, 4.6, 1.3)
      const mid = vec3(4.4, 1.35, 0.2)
      const cool = vec3(1.5, 0.22, 0.03)
      const body = select(
        k.lessThan(0.45),
        mix(hot, mid, k.div(0.45)),
        mix(mid, cool, k.sub(0.45).div(0.55)),
      )
      const chill = float(1.0).sub(smoothstep(0.06, 0.42, vLife))
      const lum = luma(body)
      const whiteHot = mix(body, vec3(lum), 0.86).mul(2.5)
      albedo.mulAssign(mix(body, whiteHot, hotMask.mul(chill)))
    }

    const out = vec4(0.0).toVar()
    if (refract && !stretch) {
      const sub = sampleMap(
        fract(
          sampleUv
            .mul(1.6)
            .add(vec2(uTime.mul(0.11).add(vSeed), uTime.mul(0.27))),
        ),
      ).rg.sub(0.5)
      const amp = alpha
        .mul(vAlpha)
        .mul(float(1.0).sub(abs(vLife.mul(2.0).sub(1.0))))
      const suv = clamp(
        (useViewportTextures ? screenUV : screenCoordinate.xy.div(uRes)).add(
          sub.mul(uRefract).mul(amp),
        ),
        0.002,
        0.998,
      )
      const bg = (
        useViewportTextures ? viewportSharedTexture(suv) : sampleScene(suv)
      ).rgb
      out.assign(
        vec4(bg.mul(vColour), alpha.mul(fade).mul(uOpacity).mul(vAlpha)),
      )
    } else {
      const fogF = float(1.0).sub(
        exp(vViewZ.mul(vViewZ).mul(uFogDensity).mul(uFogDensity).negate()),
      )
      if (additive) {
        fade.mulAssign(float(1.0).sub(fogF))
      } else {
        albedo.assign(mix(albedo, uFogColour, fogF.mul(0.9)))
      }
      const a = alpha.mul(fade).mul(uOpacity).mul(vAlpha)
      If(a.lessThan(0.0035), () => {
        Discard()
      })
      out.assign(vec4(albedo.mul(vColour), a))
    }

    return out
  })()

  return material
}

export const particle = defineShader({
  ...shaders.particle,
  previewRenderers: tslRenderers,
  createMaterial: createParticleMaterial,
})

export default shaders.particle
