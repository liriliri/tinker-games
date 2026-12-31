import {
  mix,
  modelWorldMatrix,
  positionLocal,
  reference,
  varying,
  vec4,
} from 'three/tsl'
import { NodeMaterial } from 'three/webgpu'
import { BackSide, type Color, type IUniform, type Vector3 } from 'three'
import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'
export interface SkyUniforms {
  uZenith: IUniform<Color>
  uHorizon: IUniform<Color>
  uGround: IUniform<Color>
  uSunDir: IUniform<Vector3>
  uSunColor: IUniform<Color>
}
export function createSkyMaterial(uniforms: SkyUniforms) {
  const material = new NodeMaterial()
  material.setValues({
    side: BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  })
  material.name = 'BattleSky'
  const direction = varying(
    modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz.normalize(),
  ).normalize()
  const height = direction.y
  const horizon = reference('value', 'color', uniforms.uHorizon).rgb
  const zenith = reference('value', 'color', uniforms.uZenith).rgb
  const ground = reference('value', 'color', uniforms.uGround).rgb
  const sunDirection = reference('value', 'vec3', uniforms.uSunDir)
  const sunColor = reference('value', 'color', uniforms.uSunColor).rgb
  const sky = mix(horizon, zenith, height.max(0).pow(0.65))
  const sun = direction.dot(sunDirection).max(0)
  material.fragmentNode = vec4(
    mix(ground, sky, height.smoothstep(-0.15, 0.08)).add(
      sunColor.mul(sun.pow(48).mul(1.4).add(sun.pow(4).mul(0.22))),
    ),
    1,
  )
  return material
}
export const sky = defineShader({
  ...shaders.sky,
  previewRenderers: tslRenderers,
  createMaterial: createSkyMaterial,
})
export default shaders.sky
