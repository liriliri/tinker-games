import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'
import type { MeshStandardMaterialParameters } from 'three'
import { MeshStandardNodeMaterial, type Node } from 'three/webgpu'
import {
  Continue,
  Fn,
  If,
  Loop,
  cameraViewMatrix,
  float,
  materialColor,
  materialNormal,
  materialRoughness,
  positionWorld,
  reference,
  specularColor,
  uniformArray,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import type * as THREE from 'three'
import { textureUniform } from '../../lib/shaders/textureUniform.tsl'

export const MAX_TANK_RIPPLES = 20
export const MAX_TRACK_MARKS = 32

/** How long a tread-watermark batch lingers (whole trail fades together). */
export const TRACK_MARK_LIFE = 1.85
export const SNOW_TRACK_MARK_LIFE = 1.15

export interface WetUniforms {
  uTime: { value: number }
  uWetG: { value: number }
  uMask: { value: THREE.Texture }
  uMaskScale: { value: number }
  /** Nearest cell mask — 1 punches a hole in the arena over river tiles. */
  uRiverMask: { value: THREE.Texture }
  uRiverCut: { value: number }
  /** Snow coverage — fades the wet ground under the drift bank. */
  uSnowMask: { value: THREE.Texture | null }
  /** 1 while uSnowMask is bound (0 = stage without snow). */
  uSnowCover: { value: number }
  /** xy = world XZ, z = birth time (sec), w = strength (0 = unused). */
  uRipples: { value: THREE.Vector4[] }
  /** xy = world XZ, z = birth, w = strength. */
  uTrackMarks: { value: THREE.Vector4[] }
  /** xy = forward on XZ; z = 1 snow / 0 wet; w = print scale vs full-size kit. */
  uTrackMarkDir: { value: THREE.Vector4[] }
}

export function createWetConcreteMaterial(
  parameters: MeshStandardMaterialParameters,
  uniforms: WetUniforms,
) {
  const material = new MeshStandardNodeMaterial(parameters)
  const time = reference('value', 'float', uniforms.uTime)
  const wetness = reference('value', 'float', uniforms.uWetG)
  const scale = reference('value', 'float', uniforms.uMaskScale)
  const cut = reference('value', 'float', uniforms.uRiverCut)
  const snowCover = reference('value', 'float', uniforms.uSnowCover)
  const mask = textureUniform(uniforms.uMask)
  const river = textureUniform(uniforms.uRiverMask)
  const snow = textureUniform(uniforms.uSnowMask, true)
  const ripples = uniformArray<'vec4'>(uniforms.uRipples.value, 'vec4')
  const tracks = uniformArray<'vec4'>(uniforms.uTrackMarks.value, 'vec4')
  const directions = uniformArray<'vec4'>(uniforms.uTrackMarkDir.value, 'vec4')
  const xz = positionWorld.xz
  const scaled = xz.mul(scale)
  const uv = scaled.add(0.5)
  material.maskNode = cut.lessThanEqual(0.5).or(river(uv).r.lessThanEqual(0.5))

  const grain = mask(scaled.mul(2.7).add(0.13))
    .r.mul(0.45)
    .add(
      mask(scaled.mul(7.1).add(0.41)).r.mul(0.35),
      mask(scaled.mul(18).add(0.07)).r.mul(0.2),
    )
  const snowCoverage = snowCover.greaterThan(0.5).select(snow(uv).r, float(0))
  const dryness = snowCoverage.smoothstep(0.3, 0.95).mul(0.9)
  const height = dryness.mix(mask(uv).r.add(grain.sub(0.5).mul(0.035)), 0.56)
  const basin = height.smoothstep(0.3, 0.5).oneMinus()
  const puddle = basin.smoothstep(0.42, 0.8).mul(wetness)
  const soak = basin.smoothstep(0.2, 0.48).mul(puddle.oneMinus(), wetness)
  const damp = basin
    .smoothstep(0.05, 0.26)
    .mul(puddle.add(soak).oneMinus(), 0.42, wetness)
  const waterDepth = puddle.smoothstep(0.25, 0.7)

  const marks = Fn(() => {
    const wetMark = float(0).toVar()
    const snowMark = float(0).toVar()
    Loop(MAX_TRACK_MARKS, ({ i }) => {
      const mark = tracks.element(i)
      const direction = directions.element(i)
      const isSnow = direction.z.greaterThan(0.5)
      const life = isSnow.select(
        float(SNOW_TRACK_MARK_LIFE),
        float(Number(TRACK_MARK_LIFE.toFixed(1))),
      )
      const age = time.sub(mark.z)
      If(
        mark.w.lessThan(0.01).or(age.lessThan(0)).or(age.greaterThan(life)),
        () => {
          Continue()
        },
      )
      const delta = xz.sub(mark.xy)
      const side = vec2(direction.y, direction.x.negate())
      const across = delta.dot(side).abs()
      const along = delta.dot(direction.xy).abs()
      const size = direction.w.max(0.35)
      const alongLo = direction.z.mix(0.1, 0.055).mul(size)
      const alongHi = direction.z.mix(0.22, 0.12).mul(size)
      const print = across
        .smoothstep(size.mul(0.045), size.mul(0.09))
        .oneMinus()
        .mul(
          along.smoothstep(alongLo, alongHi).oneMinus(),
          mark.w,
          age.div(life).oneMinus().smoothstep(0, 1),
        )
      If(isSnow, () => {
        snowMark.addAssign(print)
      }).Else(() => {
        wetMark.addAssign(print)
      })
    })
    return vec2(wetMark.clamp(), snowMark.clamp())
  })().toVar()

  const wave = Fn(() => {
    const brightness = float(1).toVar()
    const slope = vec2(0).toVar()
    If(waterDepth.greaterThan(0.02), () => {
      const k1 = vec2(5.2, 3.1)
      const k2 = vec2(-3.6, 5.8)
      const k3 = vec2(7.4, -4.2)
      const p1 = xz.dot(k1).add(time.mul(1.8))
      const p2 = xz.dot(k2).sub(time.mul(1.35))
      const p3 = xz.dot(k3).add(time.mul(2.2))
      const amplitude = p1
        .sin()
        .mul(0.5)
        .add(p2.sin().mul(0.32), p3.sin().mul(0.18))
      slope.assign(
        k1
          .mul(p1.cos(), 0.5)
          .add(k2.mul(p2.cos(), 0.32), k3.mul(p3.cos(), 0.18))
          .mul(waterDepth, 0.04),
      )
      brightness.addAssign(amplitude.mul(waterDepth, 0.1))
      const wake = float(0).toVar()
      const wakeSlope = vec2(0).toVar()
      const size = waterDepth.mix(0.45, 1)
      Loop(MAX_TANK_RIPPLES, ({ i }) => {
        const ripple = ripples.element(i)
        const age = time.sub(ripple.z)
        If(
          ripple.w.lessThan(0.01).or(age.lessThan(0)).or(age.greaterThan(1.35)),
          () => {
            Continue()
          },
        )
        const delta = xz.sub(ripple.xy)
        const distance = delta.length()
        const x0 = distance
          .sub(age.mul(0.85, size))
          .div(age.mul(0.025).add(0.045))
        const x1 = distance
          .sub(age.mul(0.58, size))
          .div(age.mul(0.018).add(0.035))
        const ring = x0
          .mul(x0.pow2().negate().exp(), 2.2)
          .add(x1.mul(x1.pow2().negate().exp(), 1.5 * 0.55))
        const amount = ring.mul(
          ripple.w,
          age.div(1.35).oneMinus().pow2(),
          waterDepth.pow2(),
        )
        wake.addAssign(amount)
        wakeSlope.addAssign(delta.div(distance.max(1e-4)).mul(amount))
      })
      slope.addAssign(wakeSlope.mul(0.12))
      brightness.mulAssign(wake.clamp(-1, 1).mul(0.32).add(1))
    })
    return vec3(slope, brightness)
  })().toVar()

  const base = materialColor.rgb.mul(damp.mix(1, 0.82), soak.mix(1, 0.55))
  const depth = puddle.pow2()
  const bed = base
    .mul(depth.mix(0.78, 0.36))
    .add(vec3(0.008, 0.01, 0.012).mul(depth))
  const color = puddle
    .mul(0.72)
    .mix(base, bed)
    .mul(marks.x.mul(0.42).oneMinus())
  material.colorNode = vec4(
    marks.y
      .mul(0.72)
      .mix(color, vec3(0.94, 0.97, 1))
      .mul(wave.z),
    material.map ? (materialColor as unknown as Node<'vec4'>).a : 1,
  )
  const wetRough = soak.mix(damp.mix(0.72, 0.36), 0.12).clamp(0.1, 1)
  const markedRough = marks.x.mul(0.55).mix(puddle.mix(wetRough, 0.04), 0.22)
  material.roughnessNode = damp
    .mul(0.7)
    .add(soak.mul(0.85), puddle)
    .clamp()
    .mix(materialRoughness, marks.y.mul(0.65).mix(markedRough, 0.88))
  const offset = cameraViewMatrix.mul(
    vec4(wave.x.negate(), 0, wave.y.negate(), 0),
  ).xyz
  material.normalNode = materialNormal.add(offset).normalize()

  const setupSpecular = material.setupSpecular.bind(material)
  material.setupSpecular = () => {
    setupSpecular()
    specularColor.assign(
      puddle.max(soak.mul(0.4)).mix(specularColor, vec3(0.22)),
    )
  }
  return material
}

export const wetConcrete = defineShader({
  ...shaders.wetConcrete,
  previewRenderers: tslRenderers,
  createMaterial: createWetConcreteMaterial,
})
