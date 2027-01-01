import type { Color, FogExp2, Vector3 } from 'three'
import {
  cameraPosition,
  float,
  fog,
  mix,
  positionWorld,
  reference,
  uniform,
} from 'three/tsl'

const SCALE_HEIGHT = 115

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

  // Integrate an exponential height profile along the sightline. Keep the
  // near track clear so the mist doesn't wash over the car or braking markers.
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
  const opticalDepth = distance.mul(
    distance.smoothstep(30, 120),
    density,
    averageDensity,
    1.55,
  )

  const sun = uniform(sunDirection)
  const forwardScatter = direction
    .dot(sun)
    .max(0)
    .pow(6)
    .mul(sun.y.max(0), 0.18)
  const airColor = mix(
    horizon,
    uniform(upperSky),
    direction.y.smoothstep(0.015, 0.45),
  ).mul(forwardScatter.add(1))
  return fog(airColor, float(1).sub(opticalDepth.negate().exp()))
}
