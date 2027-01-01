import * as T from 'three'
import { MeshBasicNodeMaterial, type Node } from 'three/webgpu'
import {
  float,
  mix,
  positionLocal,
  smoothstep,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'

export function sunlight(scene: T.Scene) {
  const time = uniform(0)
  const aspect = uniform(1)

  const wave = (p: Node<'vec2'>) =>
    p.x
      .add(p.y.add(time).sin())
      .sin()
      .mul(0.48)
      .add(
        p.y
          .mul(1.73)
          .sub(time.mul(1.2))
          .add(p.x.mul(0.69).sin())
          .sin()
          .mul(0.32),
      )
      .add(p.x.mul(2.71).add(p.y.mul(0.5)).add(time.mul(0.76)).sin().mul(0.2))

  const screen = uv()
  const depth = float(1).sub(screen.y)
  const x = screen.x.sub(0.5).mul(aspect)
  const u = screen.x
    .sub(0.23)
    .div(float(1).add(depth.mul(0.65)))
    .sub(depth.mul(0.27))

  const bands = wave(vec2(u.mul(33).add(time.mul(0.26)), u.mul(13)))
  const rays = smoothstep(-0.35, 0.95, bands)
    .mul(u.mul(103).add(time).sin().mul(0.35).add(0.65))
    .mul(depth.mul(-3.8).exp())
    .mul(u.mul(u).mul(-21).exp().mul(0.75).add(0.25))
  const rayGlow = rays.mul(0.54)

  const p = vec2(
    x.mul(31).add(time.mul(0.41)),
    depth.mul(177).sub(time.mul(0.72)),
  )
  const ripple = wave(p.add(wave(p.mul(0.45))))
  const shimmer = smoothstep(0.36, 0.93, ripple)
  const glints = smoothstep(0.68, 0.96, ripple).mul(
    smoothstep(-0.3, 0.7, wave(p.mul(1.6))),
  )
  const surfaceGlow = depth
    .lessThan(0.22)
    .select(
      shimmer
        .mul(0.55)
        .add(glints.mul(0.85))
        .mul(float(1).sub(smoothstep(0.025, 0.21, depth))),
      float(0),
    )

  const sand = vec2(x.mul(23), depth.mul(88))
  const caustic = wave(sand.add(wave(sand.mul(0.72)))).abs()
  const sandGlow = depth
    .greaterThan(0.8)
    .select(
      float(1)
        .sub(smoothstep(0, 0.13, caustic))
        .mul(0.18)
        .mul(smoothstep(0.8, 0.97, depth))
        .mul(x.mul(x).mul(-8).exp()),
      float(0),
    )

  const glow = rayGlow.add(surfaceGlow).add(sandGlow)
  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
  })
  material.vertexNode = vec4(positionLocal.xy, 0.99, 1)
  material.colorNode = vec4(
    mix(vec3(0.51, 0.93, 1), vec3(1), smoothstep(0.1, 0.56, glow)),
    glow.min(0.95),
  )

  const layer = new T.Mesh(new T.PlaneGeometry(2, 2), material)
  layer.frustumCulled = false
  layer.renderOrder = -1
  scene.add(layer)
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  return (dt: number) => {
    aspect.value = innerWidth / innerHeight
    if (!reduced.matches) time.value += dt
    return time.value
  }
}
