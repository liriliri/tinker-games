import type { Node } from 'three/webgpu'
import {
  attribute,
  cameraPosition,
  cameraProjectionMatrix,
  cameraViewMatrix,
  cameraWorldMatrix,
  float,
  Fn,
  mat2,
  mix,
  positionLocal,
  positionWorld,
  reference,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { textureUniform } from '../../lib/shaders/textureUniform.tsl'
import { NodeMaterial } from 'three/webgpu'
import {
  DoubleSide,
  type IUniform,
  type Texture,
  type Vector2,
  type Vector3,
} from 'three'
import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'
export interface SeaUniforms {
  uTime: IUniform<number>
  uShore: IUniform<number>
  uQuayHalf: IUniform<number>
  uCornerR: IUniform<number>
  uSunDir: IUniform<Vector3>
  uSandMap: IUniform<Texture>
  uSandRepeat: IUniform<Vector2>
  uSeaSize: IUniform<number>
  uBeachSnow: IUniform<number>
  uSky: IUniform<Texture>
  uDetail: IUniform<Texture>
}
export function createSeaMaterial(uniforms: SeaUniforms, hasBed = false) {
  const time = reference('value', 'float', uniforms.uTime)
  const shore = reference('value', 'float', uniforms.uShore)
  const quayHalf = reference('value', 'float', uniforms.uQuayHalf)
  const corner = reference('value', 'float', uniforms.uCornerR)
  const sun = reference('value', 'vec3', uniforms.uSunDir)
  const sandMap = textureUniform(uniforms.uSandMap)
  const repeat = reference('value', 'vec2', uniforms.uSandRepeat)
  const size = reference('value', 'float', uniforms.uSeaSize)
  const snow = reference('value', 'float', uniforms.uBeachSnow)
  const sky = textureUniform(uniforms.uSky)
  const detail = textureUniform(uniforms.uDetail)
  const p = positionWorld.xz
  const inner = quayHalf.sub(corner.min(quayHalf.mul(0.45)))
  const a = p.abs()
  const warp = p
    .dot(vec2(0.62, 0.41))
    .sin()
    .mul(0.38)
    .add(
      p.dot(vec2(1.28, -0.92)).sin().mul(0.24),
      p.dot(vec2(2.15, 1.65)).sin().mul(0.14),
      p.dot(vec2(3.4, -2.8)).sin().mul(0.08),
    )
  const distance = a.x
    .greaterThan(inner)
    .and(a.y.greaterThan(inner))
    .select(inner.add(a.sub(inner).length()), a.x.max(a.y))
    .sub(warp, shore)
    .toVar()
  const open = distance.smoothstep(-0.55, 3.1)
  const wind = detail(p.mul(0.014).sub(time.mul(vec2(0.004, 0.006))), 4).a
  const crosswind = detail(
    p.yx.mul(0.019).add(time.mul(vec2(-0.007, 0.003))),
    4,
  ).a
  const primary = wind.smoothstep(0.31, 0.69).mul(0.74).add(0.56)
  const secondary = crosswind.smoothstep(0.31, 0.69).mul(0.74).add(0.56)
  const drift = vec2(wind, crosswind).sub(0.5).mul(1.35)
  const swell = (
    at: typeof p,
    k: Node<'vec2'>,
    speed: number,
    amplitude: Node<'float'>,
  ) => {
    const phase = k.dot(at).sub(time.mul(speed))
    const horizontal = phase.cos().mul(amplitude)
    const offset = k.normalize().mul(horizontal, 0.64)
    return {
      offset: vec3(offset.x, phase.sin().mul(amplitude), offset.y),
      slope: k.mul(horizontal),
    }
  }
  const waves = [
    swell(p.add(drift), vec2(0.84, 1.86), 1.93, primary.mul(0.115)),
    swell(p.sub(drift.yx), vec2(1.98, 1.37), 2.12, primary.mul(0.069)),
    swell(p.add(drift.yx), vec2(-1.79, 1.09), 1.84, secondary.mul(0.082)),
    swell(p.sub(drift), vec2(-0.64, 3.18), 2.53, secondary.mul(0.045)),
    swell(p, vec2(3.57, -1.08), 2.76, float(0.026)),
  ]
  const offset = waves.reduce<Node<'vec3'>>(
    (sum, wave) => sum.add(wave.offset),
    vec3(0),
  )
  const world = positionWorld.add(offset.mul(open)).toVar()
  const waveHeight = varying(positionLocal.y.add(offset.y.mul(open)))
  const worldPosition = varying(world)
  const shoreDistance = varying(distance)
  const waveSlope = varying(
    waves
      .reduce<Node<'vec2'>>((sum, wave) => sum.add(wave.slope), vec2(0))
      .mul(open),
  )
  const depthAtVertex = hasBed
    ? positionLocal.y
        .add(offset.y.mul(open))
        .sub(attribute<'float'>('bedHeight', 'float'))
    : distance.mul(0.22).clamp(0, 0.45).add(positionLocal.y.add(offset.y.mul(open)))
  const depthVarying = varying(depthAtVertex)
  const material = new NodeMaterial()
  material.setValues({
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  })
  material.name = 'Sea'
  material.vertexNode = cameraProjectionMatrix.mul(
    cameraViewMatrix.mul(vec4(world, 1)),
  )
  material.fragmentNode = Fn(() => {
    const p = worldPosition.xz
    const turn = mat2(0.8, -0.6, 0.6, 0.8)
    const a = detail(p.mul(0.112).add(time.mul(vec2(-0.009, 0.021)))).rgb
    const b = detail(
      turn
        .mul(p)
        .mul(0.217)
        .add(time.mul(vec2(0.013, -0.028)), a.rg.mul(0.018)),
    ).rgb
    const slope = waveSlope.add(
      a.rg.sub(0.5).mul(0.62),
      b.rg.sub(0.5).mul(turn).mul(0.4),
    )
    const normal = vec3(slope.x.negate(), 1, slope.y.negate()).normalize()
    const perspectiveView = cameraPosition.sub(worldPosition).normalize()
    const orthographicView = cameraWorldMatrix.mul(vec4(0, 0, 1, 0)).xyz
    const view = cameraProjectionMatrix
      .mul(vec4(0, 0, 0, 1))
      .w.equal(1)
      .select(orthographicView, perspectiveView)
    const reflected = view.negate().reflect(normal)
    const facing = normal.dot(view).clamp()
    const depth = depthVarying.sub(waveHeight.mul(0.91)).max(0)
    const offshore = shoreDistance.smoothstep(1.4, 7.8)
    const absorption = depth
      .smoothstep(0, 0.56)
      .mul(0.62)
      .add(offshore.mul(0.38))
    const shallow = mix(vec3(0.019, 0.235, 0.32), vec3(0.04, 0.16, 0.28), snow)
    const water = mix(shallow, vec3(0.004, 0.042, 0.18), absorption).mul(
      normal.dot(sun).mul(0.32).add(0.78, waveHeight.mul(1.28)),
    )
    const sandUV = p.div(size).add(0.5).mul(repeat).add(slope.mul(depth, 0.13))
    const sand = sandMap(sandUV)
      .rgb.mul(mix(vec3(0.82, 0.85, 0.65), vec3(0.82, 0.9, 1), snow))
      .mul(a.b.add(b.b).mul(0.34).add(0.86))
    const bottom = depth.smoothstep(0, 0.56).oneMinus().mul(offshore.oneMinus())
    const sunReflection = reflected.dot(sun).max(0)
    const color = mix(
      mix(water, sand, bottom.mul(0.55)),
      sky(vec2(reflected.y, 0.5)).rgb,
      facing.oneMinus().pow(5).mul(0.8).add(0.045),
    ).add(
      vec3(1, 0.94, 0.82).mul(
        sunReflection.pow(12).mul(0.25).add(sunReflection.pow(110).mul(0.78)),
      ),
    )
    const bubbles = detail(
      p.mul(0.24).add(slope.mul(0.044), time.mul(vec2(0.018, -0.024))),
    ).a
    const wash = detail(turn.mul(p).mul(0.052).add(time.mul(0.008))).a
    const front = depthVarying.sub(
      0.058,
      wash.sub(0.5).mul(0.09),
      a.r.sub(0.5).mul(0.037),
    )
    const edge = front.abs().smoothstep(0, 0.052).oneMinus()
    const foam = bubbles
      .add(wash.mul(0.31))
      .smoothstep(0.24, 0.86)
      .mul(
        edge
          .mul(0.63)
          .add(depthVarying.smoothstep(0, 0.21).oneMinus().mul(0.31)),
        offshore.oneMinus(),
      )
    const alpha = mix(mix(float(0.96), 0.34, bottom), 0.98, foam).mul(
      depthVarying.smoothstep(0, 0.033),
    )
    return vec4(mix(color, vec3(0.82, 0.96, 1), foam), alpha)
  })()
  return material
}
export const sea = defineShader({
  ...shaders.sea,
  previewRenderers: tslRenderers,
  createMaterial: createSeaMaterial,
})
export default shaders.sea
