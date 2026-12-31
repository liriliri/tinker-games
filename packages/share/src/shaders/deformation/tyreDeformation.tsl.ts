import type { NodeMaterial } from 'three/webgpu'
import {
  abs,
  cos,
  float,
  positionLocal,
  reference,
  select,
  sin,
  smoothstep,
  vec3,
} from 'three/tsl'
import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'

export interface TyreOptions {
  radius: number
  halfWidth: number
  squash?: number
  bulge?: number
}

export interface TyreDeformationUniforms {
  uTyreRadius: { value: number }
  uHalfWidth: { value: number }
  uSpin: { value: number }
  uSquash: { value: number }
  uBulge: { value: number }
}

/**
 * X is the axle. Undo the wheel spin after compressing the contact patch in hub space.
 */
export function applyTyreDeformation(
  material: NodeMaterial,
  { radius, halfWidth, squash = 0, bulge = 0 }: TyreOptions,
): TyreDeformationUniforms {
  const uniforms: TyreDeformationUniforms = {
    uTyreRadius: { value: radius },
    uHalfWidth: { value: halfWidth },
    uSpin: { value: 0 },
    uSquash: { value: squash },
    uBulge: { value: bulge },
  }

  const uTyreRadius = reference('value', 'float', uniforms.uTyreRadius)
  const uHalfWidth = reference('value', 'float', uniforms.uHalfWidth)
  const uSpin = reference('value', 'float', uniforms.uSpin)
  const uSquash = reference('value', 'float', uniforms.uSquash)
  const uBulge = reference('value', 'float', uniforms.uBulge)

  const cs = cos(uSpin)
  const sn = sin(uSpin)
  const pyRaw = positionLocal.y.mul(cs).sub(positionLocal.z.mul(sn))
  const pz = positionLocal.y.mul(sn).add(positionLocal.z.mul(cs))
  const R = uTyreRadius
  const floorY = R.sub(uSquash).negate()
  const contact = float(1.0).sub(smoothstep(R.negate(), R.mul(-0.62), pyRaw))
  const py = select(
    pyRaw.lessThan(floorY),
    floorY.sub(floorY.sub(pyRaw).mul(0.1)),
    pyRaw,
  )
  const sw = smoothstep(0.3, 1.0, abs(positionLocal.x).div(uHalfWidth))
  const x = positionLocal.x.mul(float(1.0).add(uBulge.mul(contact).mul(sw)))
  const y = py.mul(cs).add(pz.mul(sn))
  const z = py.negate().mul(sn).add(pz.mul(cs))

  material.positionNode = vec3(x, y, z)
  material.needsUpdate = true
  return uniforms
}

export const tyreDeformation = defineShader({
  ...shaders.tyreDeformation,
  previewRenderers: tslRenderers,
  apply: applyTyreDeformation,
})

export default shaders.tyreDeformation
