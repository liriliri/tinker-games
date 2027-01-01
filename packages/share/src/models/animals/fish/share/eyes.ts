import * as T from 'three'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import {
  atan,
  color,
  float,
  fwidth,
  length,
  mix,
  positionLocal,
  smoothstep,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import type { Profile } from './types'

const lens = new T.SphereGeometry(1, 40, 24)
const materials = new Map<Profile, MeshStandardNodeMaterial>()

function cornea(profile: Profile) {
  const cached = materials.get(profile)
  if (cached) return cached

  const eyePos = positionLocal.xy
  const r = profile.eye.sclera ? length(eyePos).mul(1.46) : length(eyePos)
  const edge = fwidth(r).max(0.015)
  const fibers = atan(eyePos.y, eyePos.x.add(0.00001))
    .mul(53)
    .add(r.mul(9))
    .sin()
  const iris = color(profile.eye.iris).mul(
    float(0.84).sub(eyePos.y.mul(0.27)).add(fibers.mul(0.13)),
  )
  const ring = smoothstep(float(0.62).sub(edge), float(0.62).add(edge), r).mul(
    float(1).sub(smoothstep(0.84, 0.98, r)),
  )
  let eyeColor = mix(vec3(0.003, 0.005, 0.007), iris, ring)
  if (profile.eye.sclera) {
    const sclera = smoothstep(float(1).sub(edge), float(1).add(edge), r).mul(
      float(1).sub(smoothstep(1.32, 1.44, r)),
    )
    eyeColor = mix(eyeColor, vec3(0.94, 0.91, 0.87), sclera)
  }
  if (profile.eye.glint) {
    const glint = float(1).sub(
      smoothstep(0.045, 0.096, length(eyePos.sub(vec2(0.21, 0.32)))),
    )
    eyeColor = eyeColor.add(vec3(0.8).mul(glint))
  }

  const material = new MeshStandardNodeMaterial({
    color: profile.eye.iris,
    roughness: 0.23,
  })
  material.colorNode = vec4(eyeColor, 1)
  materials.set(profile, material)
  return material
}

export function addEye(
  model: T.Group,
  profile: Profile,
  side: number,
  head: T.Vector3,
  offsetY = 0,
) {
  const config = profile.eye
  const eye = new T.Group()
  eye.name = side === 1 ? 'leftEye' : 'rightEye'
  eye.position.set(
    head.x,
    offsetY + (config.offsetY ?? 0) + head.y * 0.245,
    side * head.z * (config.inset ?? 0.97),
  )
  eye.rotation.y = side * (config.yaw ?? 0.48)
  if (config.pitch) eye.rotateX(-side * config.pitch)
  const globe = new T.Mesh(lens, cornea(profile))
  globe.name = 'cornea'
  const radius = config.radius
  globe.scale.set(radius, radius, radius * 0.49)
  eye.add(globe)
  model.add(eye)
}
