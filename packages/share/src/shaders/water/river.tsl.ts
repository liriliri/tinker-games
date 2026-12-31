import { textureUniform } from '../../lib/shaders/textureUniform.tsl'
import {
  cameraProjectionMatrix,
  cameraViewMatrix,
  float,
  Fn,
  Loop,
  mat2,
  mix,
  positionWorld,
  reference,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { NodeMaterial } from 'three/webgpu'
import type { IUniform, Texture, Vector3 } from 'three'
import type { Node } from 'three/webgpu'
import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'
export interface RiverUniforms {
  uTime: IUniform<number>
  uSunDir: IUniform<Vector3>
  uEye: IUniform<Vector3>
  uRiverMask: IUniform<Texture | null>
  uMaskScale: IUniform<number>
  uRiverCut: IUniform<number>
}
const hash = Fn(([p]: [Node<'vec2'>]) =>
  p.dot(vec2(127.1, 311.7)).sin().mul(43758.5453123).fract(),
)
const noise = Fn(([p]: [Node<'vec2'>]) => {
  const i = p.floor()
  const f = p.fract()
  const w = f.mul(f).mul(f.mul(-2).add(3))
  return mix(
    mix(hash(i), hash(i.add(vec2(1, 0))), w.x),
    mix(hash(i.add(vec2(0, 1))), hash(i.add(1)), w.x),
    w.y,
  )
    .mul(2)
    .sub(1)
})
const octave = Fn(([uv, choppy]: [Node<'vec2'>, Node<'float'>]) => {
  const p = uv.add(noise(uv))
  const waves = p.sin().abs().oneMinus()
  const crests = waves.add(p.cos().abs().sub(waves).mul(waves))
  return crests.x.mul(crests.y).pow(0.65).oneMinus().pow(choppy)
})
export function createRiverMaterial(uniforms: RiverUniforms) {
  const time = reference('value', 'float', uniforms.uTime)
  const light = reference('value', 'vec3', uniforms.uSunDir).normalize()
  const eyePosition = reference('value', 'vec3', uniforms.uEye)
  const mask = textureUniform(uniforms.uRiverMask)
  const scale = reference('value', 'float', uniforms.uMaskScale)
  const cut = reference('value', 'float', uniforms.uRiverCut)
  const height = Fn(([p]: [Node<'vec2'>]) => {
    const uv = p.mul(vec2(0.75, 1)).toVar()
    const freq = float(5.2).toVar()
    const amp = float(0.017).toVar()
    const choppy = float(2.2).toVar()
    const sum = float(0).toVar()
    const drift = time.mul(0.88)
    Loop(3, () => {
      sum.addAssign(
        octave(uv.add(drift).mul(freq), choppy)
          .add(octave(uv.sub(drift).mul(freq), choppy))
          .mul(amp),
      )
      uv.assign(uv.mul(mat2(1.6, -1.2, 1.2, 1.6)))
      freq.mulAssign(1.9)
      amp.mulAssign(0.22)
      choppy.assign(mix(choppy, 1, 0.2))
    })
    return sum
  })
  const h = height(positionWorld.xz).toVar()
  const world = positionWorld.add(vec3(0, h, 0))
  const p = varying(world)
  const crest = varying(h.div(0.017).clamp())
  const normal = varying(
    vec3(
      h.sub(height(positionWorld.xz.add(vec2(0.05, 0)))),
      0.05,
      h.sub(height(positionWorld.xz.add(vec2(0, 0.05)))),
    ).normalize(),
  ).normalize()
  const material = new NodeMaterial()
  material.setValues({
    transparent: true,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  })
  material.name = 'River'
  material.vertexNode = cameraProjectionMatrix.mul(
    cameraViewMatrix.mul(vec4(world, 1)),
  )
  material.fragmentNode = Fn(() => {
    const uv = p.xz.mul(scale).add(0.5)
    cut.lessThan(0.5).or(mask(uv).r.lessThan(0.5)).discard()
    const texel = scale.mul(0.05)
    const north = mask(uv.add(vec2(0, texel))).r
    const south = mask(uv.sub(vec2(0, texel))).r
    const east = mask(uv.add(vec2(texel, 0))).r
    const west = mask(uv.sub(vec2(texel, 0))).r
    const rim = north.min(south).min(east).min(west).step(0.5).oneMinus()
    const eye = p.sub(eyePosition).normalize()
    const slope = normal.y.oneMinus().clamp()
    const shade = crest
      .mul(0.4)
      .sub(slope)
      .add(normal.dot(light).mul(0.4).add(0.6).pow(18).sub(0.55).mul(0.4))
    const band = octave(p.xz.mul(3.4).add(time.mul(0.35)), float(2.2)).mul(
      mix(float(0.65), 1, octave(p.zx.mul(4.2).sub(time.mul(0.28)), float(2))),
    )
    const fresnel = normal.dot(eye.negate()).max(0).oneMinus().pow(3).mul(0.08)
    const sky = vec3(0.04, 0.07, 0.12).mul(
      eye.reflect(normal).y.max(0).mul(0.35).add(0.4),
    )
    const base = vec3(0.02, 0.04, 0.08)
    const water = vec3(0.04, 0.09, 0.18)
    const color = mix(
      mix(
        base.add(water.mul(shade.add(0.75))),
        base.mul(1.5).add(water.mul(0.52)),
        0.7,
      ),
      sky,
      fresnel,
    ).mul(mix(float(0.71), 1.03, band), 0.65)
    const spec = normal.dot(light.sub(eye).normalize()).max(0).pow(220)
    const reflectedLight = light.mul(vec3(-1, 1, 1)).normalize()
    const specL = normal
      .dot(reflectedLight.sub(eye).normalize())
      .max(0)
      .pow(170)
    const sparkle = noise(p.xz.mul(34).add(time.mul(vec2(1.85, -1.35))))
      .clamp()
      .pow(15)
      .add(
        noise(p.xz.mul(52).add(time.mul(vec2(-2.3, 1.65)), 8))
          .clamp()
          .pow(20),
      )
      .mul(
        normal.y.smoothstep(0.5, 0.95),
        slope.mul(1.25).add(0.32),
        mix(float(0.44), 1, crest),
      )
    const glitter = vec3(0.92, 0.94, 0.96).mul(
      spec.mul(0.42).add(specL.mul(0.32), sparkle.mul(0.78)),
    )
    const thread = octave(
      p.xz.mul(72).add(time.mul(vec2(2.4, -1.7))),
      float(3.4),
    )
    const foam = rim.mul(thread.smoothstep(0.78, 0.95), 0.4)
    return vec4(
      mix(color.add(glitter), vec3(0.98, 1.05, 1.12), foam.mul(0.55)),
      mix(float(0.88), 0.92, foam),
    )
  })()
  return material
}
export const river = defineShader({
  ...shaders.river,
  previewRenderers: tslRenderers,
  createMaterial: createRiverMaterial,
})
export default shaders.river
