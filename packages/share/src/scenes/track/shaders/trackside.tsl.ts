import type * as THREE from 'three'
import type { Node } from 'three/webgpu'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import {
  Fn,
  If,
  attribute,
  abs,
  clamp,
  dFdx,
  dFdy,
  dot,
  faceDirection,
  float,
  floor,
  fract,
  fwidth,
  length,
  max,
  mix,
  normalViewGeometry,
  positionView,
  pow,
  sin,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'

export interface HoardingNodeData {
  backing: THREE.Texture
  frontMaps: THREE.Texture[]
}

export interface BoardLodNodeData {
  tint: THREE.Texture
  panels: number
}

const railMark = Fn(([phase, width]: [Node<'float'>, Node<'float'>]) => {
  const span = max(width, fwidth(phase))
  const d = abs(fract(phase.add(0.5)).sub(0.5))
  const mark = float(1.0)
    .sub(smoothstep(0.0, span, d))
    .mul(width)
    .div(span)
  return mix(mark, width, smoothstep(0.25, 0.5, span))
})

/** Armco W-beam rail: brushed steel, joints, bolts, weathering, soil & rust. */
export function createArmcoNodeMaterial(
  source: THREE.MeshStandardMaterial,
): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial().copy(source)
  const baseMap = source.map!
  material.map = null

  const mapUv = uv()
  const brushed = texture(baseMap, mapUv.yx.mul(vec2(0.36, 0.24))).rgb
  const base = uniform(source.color) as unknown as Node<'vec3'>
  let col: Node<'vec3'> = base.mul(mix(vec3(0.6), brushed, 0.18))

  const joint = railMark(mapUv.x.div(6.4), float(0.0095))
  const bolt = railMark(mapUv.x.mul(1.25), float(0.04))
  const row = railMark(mapUv.y.mul(0.539).sub(0.3), float(0.03))
  col = col
    .mul(float(1.0).sub(joint.mul(0.41)))
    .mul(float(1.0).sub(bolt.mul(row).mul(0.26)))

  const pnl = floor(mapUv.x.div(6.4))
  const age = fract(sin(pnl.mul(12.9898)).mul(43758.5453))
  col = col.mul(float(0.88).add(age.mul(0.2)))

  const soil = float(1.0).sub(smoothstep(0.35, 1.35, mapUv.y))
  const streak = float(0.62).add(age.mul(0.15))
  col = mix(
    col,
    col.mul(vec3(0.62, 0.58, 0.52)),
    soil.mul(0.8).mul(streak),
  )

  const rust = smoothstep(0.9, 1.0, age)
    .mul(railMark(mapUv.x.mul(1.25), float(0.14)))
    .mul(float(1.0).sub(smoothstep(1.4, 2.8, mapUv.y)))
  col = mix(col, vec3(0.26, 0.16, 0.1), rust.mul(0.26))

  material.colorNode = col
  return material
}

/** Catch fence: footprint-aware wire coverage & oblique multi-layer opacity. */
export function createCatchFenceNodeMaterial(
  source: THREE.MeshStandardMaterial,
): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial().copy(source)
  const fenceTex = source.map!
  material.map = null

  const mapUv = uv()
  const texSample = texture(fenceTex, mapUv)
  const base = uniform(source.color) as unknown as Node<'vec3'>
  material.colorNode = texSample.rgb.mul(base)

  const cells = max(fwidth(mapUv.x), fwidth(mapUv.y)).mul(16.0)
  const cov = texSample.a.mul(smoothstep(0.028, 0.15, cells))
  const viewDir = positionView.negate().normalize()
  const obl = float(1.0).div(
    max(0.26, abs(dot(viewDir, normalViewGeometry.normalize()))),
  )
  const far = float(1.0).add(smoothstep(0.5, 3.2, cells).mul(2.1))
  const layers = clamp(obl.mul(far), 1.0, 7.0)
  material.opacityNode = float(1.0).sub(
    pow(max(0.0, float(1.0).sub(cov)), layers),
  )
  return material
}

/** Hoarding ribbon: sponsor map on front face, tiled sheet metal on back face. */
export function createHoardingNodeMaterial(
  source: THREE.MeshStandardMaterial,
  data: HoardingNodeData,
): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial().copy(source)
  const mapUv = uv()
  const backUv = mapUv.mul(vec2(data.backing.repeat.x, data.backing.repeat.y))
  const isFront = faceDirection.greaterThan(0.0)
  const frontCol = Fn(() => {
    const sponsor = attribute<'float'>('aSponsor', 'float').round()
    const dx = dFdx(mapUv).toVar()
    const dy = dFdy(mapUv).toVar()
    const color = vec3().toVar()
    // A board uses one original texture, including its authored mip chain.
    for (const [index, map] of data.frontMaps.entries()) {
      If(sponsor.equal(index), () => {
        color.assign(texture(map, mapUv).grad(dx, dy).rgb)
      })
    }
    return color
  })()
  const backCol = texture(data.backing, backUv)
  const base = uniform(source.color) as unknown as Node<'vec3'>

  material.colorNode = isFront.select(frontCol, backCol.rgb).mul(base)
  material.roughnessNode = isFront.select(float(source.roughness), float(0.78))
  material.metalnessNode = isFront.select(float(source.metalness), float(0.25))
  return material
}

/** Distant sponsor board LOD: crossfades to pre-averaged panel tint strip. */
export function createBoardLodNodeMaterial(
  source: THREE.MeshStandardMaterial,
  data: BoardLodNodeData,
): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial().copy(source)
  const frontTex = source.map!
  material.map = null

  const mapUv = uv()
  const base = uniform(source.color) as unknown as Node<'vec3'>
  const srcCol = texture(frontTex, mapUv).rgb
  const px = float(1.0).div(
    max(
      1e-6,
      length(vec2(dFdx(mapUv.x), dFdy(mapUv.x))).mul(data.panels),
    ),
  )
  const far = float(1.0).sub(smoothstep(20.0, 62.0, px))
  const tintCol = texture(data.tint, vec2(mapUv.x, 0.5)).rgb
  material.colorNode = mix(srcCol, tintCol, far).mul(base)
  return material
}

const roadWear = Fn(([p]: [Node<'vec2'>]) => {
  const cell = floor(p)
  const f = fract(p).toVar()
  f.assign(f.mul(f).mul(float(3.0).sub(f.mul(2.0))))
  const seeds = dot(cell, vec2(123.7, 67.3)).add(
    vec4(0.0, 123.7, 67.3, 191.0),
  )
  const n = fract(sin(seeds).mul(43758.5453))
  return mix(mix(n.x, n.y, f.x), mix(n.z, n.w, f.x), f.y)
})

/** Access-road shoulder aggregate blend with grain alpha. */
export function createAccessRoadNodeMaterial(
  source: THREE.MeshStandardMaterial,
): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial().copy(source)
  const baseMap = source.map!
  material.map = null

  const mapUv = uv()
  const aggregate = texture(baseMap, mapUv).rgb
  const wear = roadWear(mapUv.mul(1.7))
    .mul(0.64)
    .add(roadWear(mapUv.mul(0.38)).mul(0.36))
  const grain = roadWear(mapUv.mul(19.0))
  const resurfaced = smoothstep(
    0.47,
    0.69,
    wear.add(grain.sub(0.5).mul(0.17)),
  )

  let col: Node<'vec3'> = mix(
    vec3(1.0),
    clamp(aggregate.mul(8.0), 0.45, 1.65),
    0.76,
  )
  col = col.mul(
    mix(vec3(0.66, 0.69, 0.74), vec3(1.17, 1.13, 1.05), resurfaced),
  )
  col = col.mul(float(0.86).add(grain.mul(0.28)))

  material.colorNode = col
  material.opacityNode = mix(0.62, 1.0, grain).mul(source.opacity)
  return material
}
