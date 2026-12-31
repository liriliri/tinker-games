import { NodeMaterial } from 'three/webgpu'
import { cross, uv, varying, vec3 } from 'three/tsl'
import { defineShader, tslRenderers } from '../defineShader'
import {
  atmosphericSkyColor,
  detailedSkyConfig,
  type AtmosphericSkyUniforms,
  type SkyQualityConfig,
} from './atmosphericSky.tsl'
import shaders from './shaders'

export function createVolumetricCloudsMaterial(
  uniforms: AtmosphericSkyUniforms,
  config: SkyQualityConfig = detailedSkyConfig,
): NodeMaterial {
  const material = new NodeMaterial()
  material.name = 'VolumetricClouds'
  material.depthWrite = false
  material.fog = false
  material.toneMapped = true

  const screen = uv().mul(2.0).sub(1.0)
  const forward = vec3(-0.38, 0.23, -0.92).normalize()
  const right = cross(forward, vec3(0.0, 1.0, 0.0)).normalize()
  const up = cross(right, forward)
  const dir = forward
    .add(right.mul(screen.x.mul(0.86)))
    .add(up.mul(screen.y.mul(0.42)))

  material.fragmentNode = atmosphericSkyColor(
    varying(dir, 'vDir'),
    uniforms,
    config,
  )
  return material
}

export const volumetricClouds = defineShader({
  ...shaders.volumetricClouds,
  previewRenderers: tslRenderers,
  createMaterial: createVolumetricCloudsMaterial,
})

export default shaders.volumetricClouds
