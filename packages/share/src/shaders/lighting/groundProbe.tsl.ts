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
import { clamp as clampNum } from '../../lib/math'
import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'

/** Blends between synthetic sky-only horizon reconstruction (0) and real 3D circuit PMREM probes (1). */
export const sceneProbeStrength = { value: 0 }

export function setSceneProbeStrength(strength: number): void {
  sceneProbeStrength.value = clampNum(strength, 0, 1)
}

export const apexSkyContrast = Fn(
  ([rad, avg, skyCurve]: [Node<'vec3'>, Node<'vec3'>, Node<'vec3'>]) => {
    const e = max(vec3(0.0), rad.sub(avg.mul(skyCurve.x)).mul(skyCurve.y))
    const luma = dot(rad, vec3(0.2126, 0.7152, 0.0722))
    const k = smoothstep(skyCurve.z, skyCurve.z.mul(2.5), luma)
    return mix(e, rad, k)
  },
)

export const apexGroundProbe = Fn(
  ([rawSky, skyAvg, dir, rough, ground, skyCurve, sceneProbe]: [
    Node<'vec3'>,
    Node<'vec3'>,
    Node<'vec3'>,
    Node<'float'>,
    Node<'vec4'>,
    Node<'vec3'>,
    Node<'float'>,
  ]) => {
    const skyRad = apexSkyContrast(rawSky, skyAvg, skyCurve)
    // Rough surfaces soften the horizon.
    const soft = float(0.014).add(rough.mul(rough).mul(1.35))

    // Blend in synthetic ground radiance below the horizon when no 3D probe is present.
    const below = smoothstep(soft.negate(), soft, dir.y.negate())
    const syntheticEnv0 = mix(skyRad, skyAvg.mul(ground.rgb), below)

    // Darken a narrow band just above the horizon for synthetic sky-only maps.
    const bandArg = dir.y.sub(0.015).div(max(0.075, soft))
    const band = exp2(bandArg.mul(bandArg).negate())
    const syntheticEnv = mix(syntheticEnv0, skyAvg.mul(ground.a), band.mul(0.72))

    // Real 3D trackside probes already contain grandstands, bridges, trees, kerbs & tarmac;
    // only apply gentle chassis self-occlusion directly beneath the car's own floorpan.
    const underCar = smoothstep(
      float(-0.28).sub(rough.mul(0.35)),
      -0.88,
      dir.y,
    )
    const realProbeEnv = mix(
      rawSky.mul(0.94),
      skyAvg.mul(ground.rgb).mul(0.68),
      underCar.mul(0.68),
    )

    return mix(syntheticEnv, realProbeEnv, sceneProbe)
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
  const uSceneProbe = reference('value', 'float', sceneProbeStrength)

  const baseEnv = material.envNode
  material.envNode = Fn(() => {
    const raw = (baseEnv ?? vec3(0.18, 0.22, 0.28)) as Node<'vec3'>
    const rough = (material.roughnessNode ?? float(material.roughness)) as Node<'float'>
    const dir = reflect(positionViewDirection.negate(), normalView)
    const skyAvg = raw.mul(0.85)
    if (debug) {
      const soft = float(0.014).add(rough.mul(rough).mul(1.35))
      const below = smoothstep(soft.negate(), soft, dir.y.negate())
      const bandArg = dir.y.sub(0.015).div(max(0.075, soft))
      const band = exp2(bandArg.mul(bandArg).negate()).mul(0.72)
      return vec3(below, band, max(0.0, float(1.0).sub(below).sub(band))).mul(0.5)
    }
    const rad = apexGroundProbe(
      raw,
      skyAvg,
      dir,
      rough,
      uGround,
      uSkyCurve,
      uSceneProbe,
    )
    const desat = mix(uGain.z, uGain.z.mul(0.28), uSceneProbe)
    const luma = dot(rad, vec3(0.2126, 0.7152, 0.0722))
    return mix(rad, vec3(luma), desat).mul(uGain.y)
  })()
  material.needsUpdate = true
}

export const groundProbe = defineShader({
  ...shaders.groundProbe,
  previewRenderers: tslRenderers,
  apply: applyGroundProbe,
})

export default shaders.groundProbe
