import type { Node } from 'three/webgpu'
import {
  Fn,
  abs,
  cameraPosition,
  clamp,
  dot,
  exp,
  float,
  length,
  max,
  mix,
  positionWorld,
  pow,
  reference,
  select,
  vec3,
} from 'three/tsl'
import type * as THREE from 'three'

export interface AerialUniformsTSL {
  sunDir: { value: THREE.Vector3 }
  zenith: { value: THREE.Color }
  horizon: { value: THREE.Color }
  sunHaze: { value: THREE.Color }
  /** x = strength, y = height scale, z = mieBoost */
  params: { value: THREE.Vector3 }
  density: { value: number }
}

/**
 * Directional aerial perspective TSL node matching `aerialFog.ts`.
 * Integrates an exponential-with-altitude air density profile along the view ray
 * and tints the in-scattered light by look direction and sun Mie phase.
 */
export const aerialScatter = Fn(
  ([
    baseColor,
    worldPos,
    density,
    sunDir,
    zenith,
    horizon,
    sunHaze,
    params,
  ]: [
    Node<'vec3'>,
    Node<'vec3'>,
    Node<'float'>,
    Node<'vec3'>,
    Node<'vec3'>,
    Node<'vec3'>,
    Node<'vec3'>,
    Node<'vec3'>,
  ]) => {
    const ray = worldPos.sub(cameraPosition)
    const dist = max(length(ray), 1e-4)
    const dir = ray.div(dist)

    // Integrate an exponential density profile in metres of sea-level air.
    const H = params.y
    const y0 = max(cameraPosition.y, -50.0)
    const dy = dir.y
    const airFlat = dist.mul(exp(y0.negate().div(H)))
    const airSloped = H.div(select(abs(dy).lessThan(1e-4), float(1e-4), dy)).mul(
      exp(y0.negate().div(H)).sub(exp(y0.add(dy.mul(dist)).negate().div(H))),
    )
    const air = max(select(abs(dy).lessThan(1e-4), airFlat, airSloped), 0.0)
    const amount = float(1.0).sub(exp(air.mul(density).mul(params.x).negate()))

    const mu = dot(dir, sunDir)
    const g = float(0.72)
    const g2 = g.mul(g)
    const phase = float(1.0)
      .sub(g2)
      .div(pow(max(float(1.0).add(g2).sub(g.mul(2.0).mul(mu)), 1e-4), 1.5))
    const up = clamp(dir.y.mul(1.8).add(0.12), 0.0, 1.0)

    const scatter = mix(horizon, zenith, up).add(
      sunHaze.mul(phase).mul(params.z),
    )
    return mix(baseColor, scatter, amount)
  },
)

/** Build an aerial-perspective blend node using plain `{ value }` uniform holders. */
export function createAerialFogNode(
  inputColor: Node<'vec3'>,
  uniforms: AerialUniformsTSL,
): Node<'vec3'> {
  return aerialScatter(
    inputColor,
    positionWorld,
    reference('value', 'float', uniforms.density),
    reference('value', 'vec3', uniforms.sunDir),
    reference('value', 'color', uniforms.zenith) as unknown as Node<'vec3'>,
    reference('value', 'color', uniforms.horizon) as unknown as Node<'vec3'>,
    reference('value', 'color', uniforms.sunHaze) as unknown as Node<'vec3'>,
    reference('value', 'vec3', uniforms.params),
  )
}
