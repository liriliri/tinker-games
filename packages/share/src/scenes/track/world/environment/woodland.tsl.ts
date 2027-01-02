import { instanceMatrixNode } from '../../../../lib/shaders/instanceMatrix.tsl'
import type { MeshStandardMaterial } from 'three'
import { MeshLambertNodeMaterial } from 'three/webgpu'
import {
  Fn,
  atan,
  cameraPosition,
  cameraProjectionMatrix,
  cameraViewMatrix,
  mix,
  modelViewMatrix,
  modelWorldMatrix,
  positionGeometry,
  reference,
  texture,
  uv,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'

/** Face the camera and blend adjacent views of the baked canopy atlas. */
export function createWoodlandMaterial(source: MeshStandardMaterial) {
  const material = new MeshLambertNodeMaterial({
    side: source.side,
    map: source.map,
    color: source.color,
    alphaTest: source.alphaTest,
    vertexColors: source.vertexColors,
  })
  material.userData.woodlandBillboard = true
  const coords = varyingProperty('vec2', 'woodlandAtlasUV')
  const nextOffset = varyingProperty('vec2', 'woodlandAtlasOffset')
  const blend = varyingProperty('float', 'woodlandAtlasBlend')

  material.vertexNode = Fn((builder) => {
    const instance = instanceMatrixNode(builder.object)
    const world = instance ? modelWorldMatrix.mul(instance) : modelWorldMatrix
    const origin = world.mul(vec4(0, 0, 0, 1)).xyz
    const toCamera = cameraPosition.sub(origin)
    const localX = toCamera.dot(world.mul(vec4(1, 0, 0, 0)).xyz.normalize())
    const localZ = toCamera.dot(world.mul(vec4(0, 0, 1, 0)).xyz.normalize())
    const local = vec2(localX, localZ)
    const horizDist = local.length().max(0.0001)
    const heading = local.add(vec2(0, 0.0001)).normalize()
    const frame = atan(heading.x, heading.y)
      .mul(8 / (2 * Math.PI))
      .add(8)
    const tile = frame.floor().mod(8)
    const next = tile.add(1).mod(8)
    // Pick horizon (row 0 -> v=1) vs elevated (~31.5°, row 1 -> v=0) ring in 8x2 atlas.
    const elev = atan(toCamera.y, horizDist)
    const row = elev.smoothstep(0.18, 0.45).round()
    const grid = vec2(8, 2)
    const rowV = row.oneMinus()
    const cell = vec2(tile, rowV)
    const nextCell = vec2(next, rowV)
    coords.assign(uv().add(cell).div(grid))
    nextOffset.assign(nextCell.sub(cell).div(grid))
    blend.assign(frame.fract())

    const p = vec4(
      positionGeometry.x.mul(heading.y),
      positionGeometry.y,
      positionGeometry.x.mul(heading.x).negate(),
      1,
    )
    const view = instance ? modelViewMatrix.mul(instance) : modelViewMatrix
    return cameraProjectionMatrix.mul(view.mul(p))
  })()

  const current = texture(source.map!, coords)
  const next = texture(source.map!, coords.add(nextOffset))
  const coverage = mix(current.a, next.a, blend)
  const color = mix(current.rgb.mul(current.a), next.rgb.mul(next.a), blend)
  material.opacityNode = coverage
  material.colorNode = color
    .div(coverage.max(0.0001))
    .mul(reference('color', 'color', material))
  const up = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz.normalize()
  material.normalNode = mix(vec3(0, 0, 1), up, 0.65).normalize()
  return material
}
