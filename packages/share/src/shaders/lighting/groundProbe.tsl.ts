import type * as THREE from 'three'
import type { MeshStandardNodeMaterial, Node } from 'three/webgpu'
import {
  Fn,
  dot,
  exp2,
  float,
  max,
  mix,
  normalView,
  positionViewDirection,
  reference,
  reflect,
  smoothstep,
  vec3,
} from 'three/tsl'
import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'

export const apexSkyContrast = Fn(
  ([rad, avg, skyCurve]: [Node<'vec3'>, Node<'vec3'>, Node<'vec3'>]) => {
    const e = max(vec3(0.0), rad.sub(avg.mul(skyCurve.x)).mul(skyCurve.y))
    const luma = dot(rad, vec3(0.2126, 0.7152, 0.0722))
    const k = smoothstep(skyCurve.z, skyCurve.z.mul(2.5), luma)
    return mix(e, rad, k)
  },
)

export const apexGroundProbe = Fn(
  ([rawSky, skyAvg, dir, rough, ground, skyCurve]: [
    Node<'vec3'>,
    Node<'vec3'>,
    Node<'vec3'>,
    Node<'float'>,
    Node<'vec4'>,
    Node<'vec3'>,
  ]) => {
    const skyRad = apexSkyContrast(rawSky, skyAvg, skyCurve)
    // Rough surfaces soften the horizon.
    const soft = float(0.014).add(rough.mul(rough).mul(1.35))

    // Blend in synthetic ground radiance below the horizon.
    const below = smoothstep(soft.negate(), soft, dir.y.negate())
    const syntheticEnv0 = mix(skyRad, skyAvg.mul(ground.rgb), below)

    // Darken a narrow band just above the horizon for synthetic sky-only maps.
    const bandArg = dir.y.sub(0.015).div(max(0.075, soft))
    const band = exp2(bandArg.mul(bandArg).negate())
    return mix(syntheticEnv0, skyAvg.mul(ground.a), band.mul(0.72))
  },
)

export function applyGroundProbe(
  material: MeshStandardNodeMaterial,
  gain: THREE.Vector3,
  ground: THREE.IUniform<THREE.Vector4>,
  skyCurve: THREE.IUniform<THREE.Vector3>,
  debug = false,
): void {
  const uGain = reference('value', 'vec3', { value: gain })
  const uGround = reference('value', 'vec4', ground)
  const uSkyCurve = reference('value', 'vec3', skyCurve)

  const baseEnv = material.envNode
  material.envNode = Fn(() => {
    const raw = (baseEnv ?? vec3(0.18, 0.22, 0.28)) as Node<'vec3'>
    const rough = (material.roughnessNode ??
      float(material.roughness)) as Node<'float'>
    const dir = reflect(positionViewDirection.negate(), normalView)
    const skyAvg = raw.mul(0.85)
    if (debug) {
      const soft = float(0.014).add(rough.mul(rough).mul(1.35))
      const below = smoothstep(soft.negate(), soft, dir.y.negate())
      const bandArg = dir.y.sub(0.015).div(max(0.075, soft))
      const band = exp2(bandArg.mul(bandArg).negate()).mul(0.72)
      return vec3(below, band, max(0.0, float(1.0).sub(below).sub(band))).mul(
        0.5,
      )
    }
    const rad = apexGroundProbe(raw, skyAvg, dir, rough, uGround, uSkyCurve)
    const luma = dot(rad, vec3(0.2126, 0.7152, 0.0722))
    return mix(rad, vec3(luma), uGain.z).mul(uGain.y)
  })()
  material.needsUpdate = true
}

export const groundProbe = defineShader({
  ...shaders.groundProbe,
  previewRenderers: tslRenderers,
  apply: applyGroundProbe,
})

export default shaders.groundProbe
