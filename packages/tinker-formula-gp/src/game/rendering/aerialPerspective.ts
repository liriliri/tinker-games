import type { Color, FogExp2, Vector3 } from 'three'
import type { Node } from 'three/webgpu'
import {
  cameraPosition,
  cos,
  float,
  fog,
  mix,
  positionWorld,
  reference,
  sin,
  uniform,
} from 'three/tsl'

const SCALE_HEIGHT = 115
const MIST_HEIGHT = 16 // Matches spa fx/mist.wgsl HIGH = 16.0 m.

// Dual-lobe Henyey-Greenstein phase function aligned with spa fx/mist.wgsl:
// 0.65 * hg(cosine, 0.6) + 0.35 * hg(cosine, 0.05), normalized relative to isotropic.
function henyeyGreenstein(cosine: Node<'float'>, g: number) {
  const g2 = g * g
  const denom = float(1 + g2).sub(cosine.mul(2 * g)).max(1e-3)
  return float(1 - g2).div(denom.pow(1.5))
}

export function createAerialPerspective(
  settings: FogExp2,
  upperSky: Color,
  sunDirection: Vector3,
  roadHeight: number,
) {
  const horizon = reference('color', 'color', settings)
  const density = reference('density', 'float', settings)
  const ray = positionWorld.sub(cameraPosition)
  const distance = ray.length()
  const direction = ray.div(distance.max(0.01))

  // Integrate an exponential height profile along the sightline.
  const airDensity = (height: typeof ray.y) =>
    height
      .sub(roadHeight)
      .max(-50)
      .mul(-1 / SCALE_HEIGHT)
      .exp()
  const averageDensity = airDensity(cameraPosition.y)
    .add(airDensity(mix(cameraPosition.y, positionWorld.y, 0.5)).mul(4))
    .add(airDensity(positionWorld.y))
    .div(6)

  // Low-altitude patchy mist veil matching spa fx/mist.wgsl (HIGH = 16 m, 0.6 + 0.8 * big).
  const mistHeight = (height: typeof ray.y) =>
    height
      .sub(roadHeight)
      .max(0)
      .mul(-1 / MIST_HEIGHT)
      .exp()
  const avgMist = mistHeight(cameraPosition.y)
    .add(mistHeight(mix(cameraPosition.y, positionWorld.y, 0.5)).mul(4))
    .add(mistHeight(positionWorld.y))
    .div(6)
  // Smooth world-space macro density variation (~180-260 m scale, zero texture lookups).
  const wx = positionWorld.x
  const wz = positionWorld.z
  const macroPatch = sin(wx.mul(0.024).add(wz.mul(0.017)))
    .mul(cos(wz.mul(0.029).sub(wx.mul(0.013))))
    .mul(0.5)
    .add(0.5)
  const mistMod = float(0.6).add(macroPatch.mul(0.8))

  const baseDepth = averageDensity.mul(1.75)
  const lowMistDepth = avgMist.mul(mistMod).mul(0.35)
  const opticalDepth = distance.mul(
    distance.smoothstep(0, 18),
    density,
    baseDepth.add(lowMistDepth),
  )

  const sun = uniform(sunDirection)
  const cosine = direction.dot(sun)
  const phase = henyeyGreenstein(cosine, 0.6)
    .mul(0.65)
    .add(henyeyGreenstein(cosine, 0.05).mul(0.35))
  const forwardScatter = phase.sub(1).max(0).mul(sun.y.max(0), 0.06).min(0.45)

  const airColor = mix(
    horizon,
    uniform(upperSky),
    direction.y.smoothstep(0.015, 0.45),
  ).mul(forwardScatter.add(1))
  return fog(airColor, float(1).sub(opticalDepth.negate().exp()))
}
