import type { Material } from 'three'
import { defineShader, glslAndTsl } from '../defineShader'
import { chainCompile } from '../../lib/shaders/chainCompile'
import shaders from './shaders'

interface TyreOptions {
  radius: number
  halfWidth: number
  squash?: number
  bulge?: number
}

// X is the axle. Undo the wheel spin after compressing the contact patch in hub space.
const deform = /* glsl */ `
#include <begin_vertex>
{
  float cs = cos(uSpin), sn = sin(uSpin);
  float py = transformed.y * cs - transformed.z * sn;
  float pz = transformed.y * sn + transformed.z * cs;
  float R = uTyreRadius;
  float floorY = -(R - uSquash);
  float contact = 1.0 - smoothstep(-R, -R * 0.62, py);
  if (py < floorY) py = floorY - (floorY - py) * 0.10;
  float sw = smoothstep(0.30, 1.0, abs(transformed.x) / uHalfWidth);
  transformed.x *= 1.0 + uBulge * contact * sw;
  transformed.y = py * cs + pz * sn;
  transformed.z = -py * sn + pz * cs;
}
`

function apply(
  material: Material,
  { radius, halfWidth, squash = 0, bulge = 0 }: TyreOptions,
) {
  const uniforms = {
    uTyreRadius: { value: radius },
    uHalfWidth: { value: halfWidth },
    uSpin: { value: 0 },
    uSquash: { value: squash },
    uBulge: { value: bulge },
  }
  chainCompile(material, 'tyre-deformation', (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader =
      /* glsl */ `
      uniform float uTyreRadius, uHalfWidth, uSpin, uSquash, uBulge;
    ` + shader.vertexShader.replace('#include <begin_vertex>', deform)
  })
  return uniforms
}

export const tyreDeformation = defineShader({
  ...shaders.tyreDeformation,
  previewRenderers: glslAndTsl,
  apply,
})
export default shaders.tyreDeformation
