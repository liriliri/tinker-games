import type { Node } from 'three/webgpu'
import {
  attribute,
  cameraProjectionMatrix,
  float,
  Fn,
  If,
  mix,
  modelViewMatrix,
  positionLocal,
  reference,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { NodeMaterial } from 'three/webgpu'
import type { IUniform, Vector3 } from 'three'
import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'
export interface ExplosionUniforms {
  uSunV: IUniform<Vector3>
  uTime: IUniform<number>
}
const hash = Fn(([p]: [Node<'vec2'>]) => {
  const q = p.mul(vec2(123.34, 456.21)).fract().toVar()
  q.addAssign(q.dot(q.add(45.32)))
  return q.x.mul(q.y).fract()
})
const noise = Fn(([p]: [Node<'vec2'>]) => {
  const i = p.floor()
  const f = p.fract()
  const w = f.mul(f).mul(f.mul(-2).add(3))
  return mix(
    mix(hash(i), hash(i.add(vec2(1, 0))), w.x),
    mix(hash(i.add(vec2(0, 1))), hash(i.add(1)), w.x),
    w.y,
  )
})
const fbm = Fn(([p]: [Node<'vec2'>]) =>
  noise(p)
    .mul(0.5)
    .add(
      noise(p.mul(2.03).add(1.7)).mul(0.3),
      noise(p.mul(4.01).add(3.1)).mul(0.2),
    ),
)
export function createExplosionMaterial(uniforms: ExplosionUniforms) {
  const material = new NodeMaterial()
  material.setValues({ transparent: true, depthWrite: false })
  material.name = 'Explosion'
  const color = varying(attribute<'vec4'>('iCol', 'vec4'))
  const misc = varying(attribute<'vec4'>('iMisc', 'vec4'))
  const sun = reference('value', 'vec3', uniforms.uSunV)
  const time = reference('value', 'float', uniforms.uTime)
  material.vertexNode = Fn(() => {
    const angle = attribute<'float'>('iRot', 'float')
    const c = angle.cos()
    const s = angle.sin()
    const { x, y } = positionLocal
    const offset = vec2(c.mul(x).sub(s.mul(y)), s.mul(x).add(c.mul(y))).mul(
      attribute<'float'>('iSize', 'float'),
    )
    const center = modelViewMatrix.mul(
      vec4(attribute<'vec3'>('iPos', 'vec3'), 1),
    )
    return cameraProjectionMatrix.mul(vec4(center.xy.add(offset), center.zw))
  })()
  material.fragmentNode = Fn(() => {
    const p = uv().mul(2).sub(1)
    const r2 = p.dot(p)
    const result = vec4(color.rgb, r2.mul(-4.5).exp().mul(color.a)).toVar()
    misc.x.lessThan(1.5).and(r2.greaterThan(1)).discard()
    If(misc.x.lessThan(0.5), () => {
      const noise = fbm(
        p.mul(1.7).add(misc.z.mul(13.1), vec2(0, misc.y.mul(0.8))),
      )
      const alpha = r2
        .add(noise.sub(0.5).mul(0.95))
        .smoothstep(0.2, 1)
        .oneMinus()
      const normal = vec3(p.mul(0.9), r2.oneMinus().max(0).sqrt()).normalize()
      const light = float(0.38).add(
        normal.dot(sun).max(0).mul(0.85),
        normal.y.mul(0.15),
      )
      result.assign(
        vec4(color.rgb.mul(light, noise.mul(0.6).add(0.7)), color.a.mul(alpha)),
      )
    }).ElseIf(misc.x.lessThan(1.5), () => {
      const noise = fbm(
        p
          .mul(2.3)
          .add(misc.z.mul(7.3))
          .sub(vec2(0, time.mul(1.7))),
      )
      const alpha = r2.add(noise.sub(0.5).mul(1.2)).smoothstep(0, 1).oneMinus()
      const hot = color.rgb.mul(vec3(1.4, 1.25, 1), 1.8)
      result.assign(
        vec4(mix(color.rgb, hot, alpha.mul(alpha)), color.a.mul(alpha)),
      )
    })
    return result
  })()
  return material
}
export const explosion = defineShader({
  ...shaders.explosion,
  previewRenderers: tslRenderers,
  createMaterial: createExplosionMaterial,
})
export default shaders.explosion
