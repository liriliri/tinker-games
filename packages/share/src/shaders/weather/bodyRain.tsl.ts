import type * as THREE from 'three'
import type {
  MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial,
  Node,
} from 'three/webgpu'
import {
  Fn,
  If,
  abs,
  cameraViewMatrix,
  clamp,
  cos,
  cross,
  dFdx,
  dFdy,
  dot,
  float,
  floor,
  fract,
  length,
  materialClearcoatNormal,
  materialColor,
  materialNormal,
  materialEmissive,
  materialRoughness,
  max,
  mix,
  mod,
  normalLocal,
  normalView,
  normalViewGeometry,
  positionLocal,
  positionView,
  positionViewDirection,
  pow,
  reference,
  reflect,
  sign,
  sin,
  smoothstep,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'

const rainSeed = Fn(([cell]: [Node<'vec2'>]) => {
  const p = fract(
    vec3(cell.x, cell.y, cell.x).mul(vec3(0.1031, 0.1137, 0.1379)),
  ).toVar()
  p.addAssign(dot(p, vec3(p.y, p.z, p.x).add(31.32)))
  return fract(
    vec3(p.x, p.x, p.y)
      .add(vec3(p.y, p.z, p.z))
      .mul(vec3(p.z, p.y, p.x)),
  )
})

const shellDrop = Fn(
  ([uv, runoff, bodyRain]: [Node<'vec2'>, Node<'float'>, Node<'vec3'>]) => {
    const cell = floor(uv)
    const timing = rainSeed(cell.add(17.3))
    const cycle = bodyRain.x.mul(mix(0.17, 0.54, timing.x)).add(timing.y)
    const age = fract(cycle)
    const seed = rainSeed(cell.add(floor(cycle).mul(vec2(8.1, 3.7))))
    const life = smoothstep(0.0, 0.13, age)
      .mul(float(1.0).sub(smoothstep(0.67, 1.0, age)))
      .mul(smoothstep(float(0.15).add(runoff.mul(0.39)), 0.78, seed.z))
    const slide = smoothstep(float(0.22).add(timing.z.mul(0.32)), 0.96, age)
    const travel = slide.mul(
      mix(float(0.035).mul(float(1.0).sub(bodyRain.z)), 0.49, runoff),
    )
    const center = vec2(
      float(0.17).add(seed.x.mul(0.66)),
      float(0.15).add(seed.y.mul(float(0.64).sub(runoff.mul(0.48)))),
    )
    const delta = fract(uv).sub(center).toVar()
    delta.x.addAssign(
      runoff.mul(0.045).mul(sin(delta.y.mul(10.0).add(timing.y.mul(6.28)))),
    )
    delta.y.subAssign(travel)
    const size = mix(0.045, 0.141, timing.z.mul(timing.z))
    const tail = clamp(delta.y.negate().div(max(0.001, travel)), 0.0, 1.0)
    delta.y.addAssign(tail.mul(travel))
    const q = delta
      .mul(vec2(1.0, float(1.0).add(runoff.mul(0.75))))
      .div(size.mul(float(1.0).sub(tail.mul(0.78))))
    const cover = life
      .mul(float(1.0).sub(smoothstep(0.32, 1.12, dot(q, q))))
      .mul(float(1.0).sub(tail.mul(0.92)))
    const shine = max(
      0.0,
      float(1.0).sub(length(q.sub(vec2(-0.23, 0.37))).mul(1.48)),
    )
    return vec2(cover, cover.mul(shine.mul(shine).add(abs(q.x).mul(0.09))))
  },
)

const gloveMoisture = Fn(([shell]: [Node<'vec3'>]) => {
  const p = shell.mul(130.0)
  return float(0.56)
    .add(sin(p.z.add(sin(p.y))).mul(0.24))
    .add(cos(p.x.mul(1.4).add(p.y)).mul(0.18))
})

const shellWater = Fn(
  ([panel, force, pixel, bodyRain]: [
    Node<'vec2'>,
    Node<'vec2'>,
    Node<'float'>,
    Node<'vec3'>,
  ]) => {
    const uv = panel.mul(9.0)
    const cell = floor(uv)
    const seed = rainSeed(cell.add(21.6))
    const cycle = bodyRain.x.mul(mix(0.23, 0.61, seed.y)).add(seed.x)
    const age = fract(cycle)
    const drop = rainSeed(
      cell.add(mod(floor(cycle), 113.0).mul(vec2(7.3, 3.1))),
    )
    const load = smoothstep(0.0, 0.23, age).mul(
      float(1.0).sub(smoothstep(0.76, 1.0, age)),
    )
    const drive = length(force)
    const dir = force.div(max(0.001, drive))
    const local = fract(uv).sub(0.5).sub(drop.xy.sub(0.5).mul(0.21))
    const reach = smoothstep(0.01, 0.85, drive).mul(
      float(0.42).add(drop.z.mul(0.25)),
    )
    const slide = smoothstep(float(0.15).add(seed.z.mul(0.27)), 0.94, age)
    const head = reach.mul(slide.sub(0.5))
    const along = dot(local, dir)
    const across = dot(local, vec2(dir.y.negate(), dir.x)).add(
      sin(along.mul(15.0).add(seed.y.mul(6.28)))
        .mul(0.009)
        .mul(reach),
    )
    const radius = mix(0.016, 0.044, drop.z).mul(
      float(0.55).add(load.mul(0.45)),
    )
    const width = max(radius, pixel.mul(5.5))
    const taper = smoothstep(0.0, 0.33, head.sub(along))
    const neck = width
      .mul(mix(0.63, 0.21, taper))
      .mul(float(0.9).add(sin(along.mul(69.0).add(drop.x.mul(8.0))).mul(0.1)))
    const trail = float(1.0)
      .sub(smoothstep(0.0, neck, abs(across)))
      .mul(smoothstep(reach.mul(-0.5), float(0.035).sub(reach.mul(0.5)), along))
      .mul(float(1.0).sub(smoothstep(-0.01, 0.0, along.sub(head))))
      .mul(float(1.0).sub(taper))
    const q = vec2(across, along.sub(head).div(float(1.0).add(reach))).div(
      width,
    )
    const bead = float(1.0).sub(smoothstep(0.0, 1.0, dot(q, q)))
    const wet = max(bead, trail.mul(0.76))
      .mul(load)
      .mul(smoothstep(0.02, 0.18, drive))
      .mul(smoothstep(0.04, 0.46, drop.z))
      .mul(radius)
      .div(width)

    // Small pinned beads have a separate clock and stay in place under airflow.
    const fine = panel.mul(47.0)
    const spot = rainSeed(floor(fine))
    const t = fract(
      spot.z.add(bodyRain.x.mul(float(0.06).add(spot.x.mul(0.08)))),
    )
    const r = mix(0.034, 0.124, spot.z.mul(spot.z))
    const aa = max(r, pixel.mul(29.0))
    const d = fract(fine).sub(0.18).sub(spot.xy.mul(0.64)).div(aa)
    const pin = float(1.0)
      .sub(smoothstep(0.0, 1.0, dot(d, d)))
      .mul(r)
      .div(aa)
      .mul(smoothstep(0.0, 0.2, t))
      .mul(float(1.0).sub(smoothstep(0.69, 1.0, t)))

    return max(
      vec2(wet, wet.mul(radius).mul(0.043)),
      vec2(pin, pin.mul(r).mul(0.01)),
    )
  },
)

const bodyWater = Fn(
  ([shell, shellNormal, bodyRain]: [
    Node<'vec3'>,
    Node<'vec3'>,
    Node<'vec3'>,
  ]) => {
    const out = vec2(0.0).toVar()
    const n = shellNormal.normalize()
    const pixel = max(length(dFdx(shell)), length(dFdy(shell)))
    const visible = float(1.0).sub(smoothstep(0.005, 0.019, pixel))
    If(visible.greaterThan(0.0).and(bodyRain.y.greaterThanEqual(0.0)), () => {
      const rawForce = vec3(0.0, -0.62, bodyRain.y.mul(bodyRain.y).mul(3.8))
      const force = rawForce.sub(n.mul(dot(n, rawForce)))
      const wRaw = pow(abs(n), vec3(6.0))
      const w = wRaw.div(max(dot(wRaw, vec3(1.0)), 0.001))
      const water = vec2(0.0).toVar()
      If(w.x.greaterThan(0.003), () => {
        water.addAssign(
          w.x.mul(shellWater(shell.zy, force.zy, pixel, bodyRain)),
        )
      })
      If(w.y.greaterThan(0.003), () => {
        water.addAssign(
          w.y.mul(shellWater(shell.xz, force.xz, pixel, bodyRain)),
        )
      })
      If(w.z.greaterThan(0.003), () => {
        water.addAssign(
          w.z.mul(shellWater(shell.xy, force.xy, pixel, bodyRain)),
        )
      })
      out.assign(water.mul(visible))
    })
    return out
  },
)

const waterGradient = Fn(
  ([p, n, height]: [Node<'vec3'>, Node<'vec3'>, Node<'float'>]) => {
    const dx = dFdx(p)
    const dy = dFdy(p)
    const a = cross(dy, n)
    const b = cross(n, dx)
    const det = dot(dx, a)
    const grad = a
      .mul(dFdx(height))
      .add(b.mul(dFdy(height)))
      .mul(sign(det))
    return grad.div(max(max(abs(det), 1e-10), length(grad).mul(1.8)))
  },
)

export function applyBodyRain(
  material: MeshStandardNodeMaterial | MeshPhysicalNodeMaterial,
  flow: THREE.Vector3,
  gloves = false,
): void {
  const uBodyRain = reference('value', 'vec3', { value: flow })
  const vShell = varying(positionLocal, 'vShell')

  if (gloves) {
    const soak = gloveMoisture(vShell)
    const baseColor = (material.colorNode ?? materialColor) as Node<'vec3'>
    material.colorNode = Fn(() => {
      const col = baseColor.toVar()
      If(uBodyRain.y.greaterThanEqual(0.0), () => {
        col.mulAssign(mix(0.74, 0.42, soak))
      })
      return col
    })()
    const baseRough = (material.roughnessNode ??
      materialRoughness) as Node<'float'>
    material.roughnessNode = Fn(() => {
      const r = baseRough.toVar()
      If(uBodyRain.y.greaterThanEqual(0.0), () => {
        r.assign(mix(0.7, 0.46, soak))
      })
      return r
    })()
    const baseEmissive = (material.emissiveNode ??
      materialEmissive) as Node<'vec3'>
    material.emissiveNode = Fn(() => {
      const em = baseEmissive.toVar()
      If(uBodyRain.y.greaterThanEqual(0.0), () => {
        const grazing = float(1.0).sub(
          clamp(dot(positionViewDirection.normalize(), normalView), 0.0, 1.0),
        )
        const cloth = vec2(
          vShell.x.add(vShell.z.mul(0.42)),
          vShell.z.sub(vShell.y.mul(0.73)),
        )
        const drops = shellDrop(cloth.mul(96.0), float(0.0), uBodyRain)
        const sheen = grazing.mul(grazing).mul(soak)
        em.addAssign(
          vec3(0.65, 0.8, 1.0).mul(sheen.mul(0.053).add(drops.y.mul(0.24))),
        )
      })
      return em
    })()
  } else {
    const vShellNormal = varying(normalLocal, 'vShellNormal')
    const water = bodyWater(vShell, vShellNormal, uBodyRain).toVar(
      'bodyWaterSample',
    )
    // `positionView` is already `+mvPosition.xyz` (i.e. `-vViewPosition` in Three's GLSL chunk).
    const slope = waterGradient(
      positionView,
      normalViewGeometry,
      water.y,
    ).toVar('bodyWaterSlope')

    const baseColor = (material.colorNode ?? materialColor) as Node<'vec3'>
    material.colorNode = Fn(() => {
      const col = baseColor.toVar()
      If(uBodyRain.y.greaterThanEqual(0.0), () => {
        col.mulAssign(float(1.0).sub(water.x.mul(0.12)))
      })
      return col
    })()

    const baseRough = (material.roughnessNode ??
      materialRoughness) as Node<'float'>
    material.roughnessNode = Fn(() => {
      const r = baseRough.toVar()
      If(uBodyRain.y.greaterThanEqual(0.0), () => {
        r.assign(mix(r, 0.115, water.x))
      })
      return r
    })()

    const baseNormal = (material.normalNode ?? materialNormal) as Node<'vec3'>
    material.normalNode = baseNormal.sub(slope.mul(0.65)).normalize()

    if ('clearcoatNormalNode' in material) {
      const baseCC = (material.clearcoatNormalNode ??
        materialClearcoatNormal) as Node<'vec3'>
      material.clearcoatNormalNode = baseCC.sub(slope).normalize()
    }

    const baseEmissive = (material.emissiveNode ??
      materialEmissive) as Node<'vec3'>
    material.emissiveNode = Fn(() => {
      const em = baseEmissive.toVar()
      If(uBodyRain.y.greaterThanEqual(0.0), () => {
        const eye = positionViewDirection.normalize()
        const beadNormal = normalViewGeometry.sub(slope).normalize()
        const rim = float(1.0).sub(clamp(dot(beadNormal, eye), 0.0, 1.0))
        const sky = dot(
          reflect(eye.negate(), beadNormal),
          (cameraViewMatrix.mul(vec4(0.0, 1.0, 0.0, 0.0)) as Node<'vec4'>).xyz,
        )
        const waterRim = smoothstep(-0.22, 0.55, sky)
          .mul(float(0.1).add(rim.mul(rim).mul(0.9)))
          .mul(length(slope).mul(3.5).min(1.0))
          .mul(smoothstep(0.0, 0.34, water.x))
        em.addAssign(vec3(0.31, 0.38, 0.46).mul(waterRim.mul(0.62)))
      })
      return em
    })()
  }

  material.needsUpdate = true
}

export const bodyRain = defineShader({
  ...shaders.bodyRain,
  previewRenderers: tslRenderers,
  apply: applyBodyRain,
})

export default shaders.bodyRain
