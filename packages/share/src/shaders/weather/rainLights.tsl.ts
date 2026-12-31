import * as THREE from 'three'
import {
  NodeMaterial,
  type Node,
  type StorageInstancedBufferAttribute,
} from 'three/webgpu'
import {
  Fn,
  abs,
  buffer,
  cameraProjectionMatrix,
  clamp,
  dot,
  exp,
  float,
  instanceIndex,
  instancedBufferAttribute,
  length,
  max,
  mix,
  modelViewMatrix,
  positionGeometry,
  select,
  smoothstep,
  storage,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'

type InstanceAttr =
  THREE.InstancedBufferAttribute | StorageInstancedBufferAttribute

function matrixNode(attr?: InstanceAttr): Node<'mat4'> | null {
  if (!attr) return null
  const count = Math.max(attr.count, 1)
  if (
    'isStorageInstancedBufferAttribute' in attr &&
    attr.isStorageInstancedBufferAttribute
  ) {
    return storage(attr, 'mat4', count).element(
      instanceIndex,
    ) as unknown as Node<'mat4'>
  }
  return (
    buffer(attr.array, 'mat4', count) as unknown as {
      element(i: typeof instanceIndex): Node<'mat4'>
    }
  ).element(instanceIndex)
}

function colorNode(attr?: InstanceAttr) {
  if (!attr) return vec3(0.0, 0.0, 0.0)
  const count = Math.max(attr.count, 1)
  if (
    'isStorageInstancedBufferAttribute' in attr &&
    attr.isStorageInstancedBufferAttribute
  ) {
    return storage(attr, 'vec3', count).element(instanceIndex)
  }
  // Use InstancedInterleavedBuffer + explicit instancing because Three's
  // createBufferAttribute only calls .setInstanced(true) for mat3/mat4.
  const interleaved = new THREE.InstancedInterleavedBuffer(
    attr.array as Float32Array,
    3,
    1,
  )
  const node = instancedBufferAttribute(
    interleaved,
    'vec3',
    3,
    0,
  ) as unknown as {
    setInstanced?(v: boolean): Node<'vec3'>
  }
  return (node.setInstanced ? node.setInstanced(true) : node) as Node<'vec3'>
}

export interface RainLightsOptions {
  instanceMatrix?: InstanceAttr
  instanceColor?: InstanceAttr
}

/**
 * Rain tail-light halo and wake streak billboard.
 * For `InstancedMesh`, pass `mesh.instanceMatrix` and `mesh.instanceColor`
 * so each instance supplies its transform, speed (r) and wing flag (g).
 */
export function createRainLightsMaterial(
  options: RainLightsOptions = {},
): NodeMaterial {
  const material = new NodeMaterial()
  material.name = 'RainLights'
  material.transparent = true
  material.depthWrite = false
  material.toneMapped = false

  const vOffset = varyingProperty('vec2', 'offset')
  const vTravel = varyingProperty('vec2', 'travel')
  const vLampAxis = varyingProperty('vec2', 'lampAxis')
  const vIntensity = varyingProperty('float', 'intensity')
  const vHaze = varyingProperty('float', 'haze')

  const instMat = matrixNode(options.instanceMatrix)
  const instCol = colorNode(options.instanceColor)

  material.vertexNode = Fn(() => {
    const car = (
      instMat ? modelViewMatrix.mul(instMat) : modelViewMatrix
    ) as Node<'mat4'>
    const source = (car.mul(vec4(0.0, 0.0, 0.0, 1.0)) as Node<'vec4'>).xyz
    const rear = (car.mul(vec4(0.0, 0.0, 1.0, 0.0)) as Node<'vec4'>).xyz
    const up = (car.mul(vec4(0.0, 1.0, 0.0, 0.0)) as Node<'vec4'>).xyz

    // The individual LEDs already bloom. Build up atmospheric scatter with
    // the length of the wet air column between the lens and the lamp.
    const range = length(source)
    const haze = float(1.0).sub(exp(max(0.0, range.sub(1.0)).mul(-0.12)))
    const facing = dot(source.negate().normalize(), rear)
    const speed = instCol.r
    const wing = instCol.g
    const intensity = smoothstep(0.01, 0.42, facing).mul(mix(1.0, 0.64, wing))

    // Project a short exposure along the car's wake, including perspective
    // spread in a straight chase shot. Limit it near the camera.
    const lengthM = max(
      0.0,
      speed
        .mul(smoothstep(22.0, 65.0, speed))
        .mul(0.013)
        .mul(haze)
        .min(source.z.negate().mul(0.28)),
    )
    const radius = mix(0.26, 0.21, wing).add(
      max(0.0, source.z.negate()).mul(0.002),
    )
    const end = source.add(rear.mul(lengthM))
    const travel = end.xy
      .mul(source.z)
      .div(end.z.min(-0.05))
      .sub(source.xy)
      .div(radius)

    // Spread the glow along the projected LED array, especially on the wing.
    const safeZ = select(
      abs(source.z).greaterThan(0.0001),
      source.z,
      float(-0.0001),
    )
    const lampAxis = up.xy
      .sub(source.xy.mul(up.z).div(safeZ))
      .mul(mix(0.045, 0.094, wing))
      .div(radius)

    const offset = positionGeometry.xy
      .mul(vec2(2.0).add(abs(lampAxis).mul(2.0)).add(abs(travel)))
      .add(travel.mul(0.5))
    const shift = offset.mul(radius)

    vOffset.assign(offset)
    vTravel.assign(travel)
    vLampAxis.assign(lampAxis)
    vIntensity.assign(intensity)
    vHaze.assign(haze)

    const clip = cameraProjectionMatrix
      .mul(vec4(source.add(vec3(shift, float(0.0))), 1.0))
      .toVar()
    // Keep the billboard footprint but evaluate depth on the tilted lamp plane.
    const plane = dot(source, rear).min(-0.01)
    const proj32 = cameraProjectionMatrix.mul(vec4(0.0, 0.0, 0.0, 1.0)).z
    clip.z.addAssign(proj32.mul(dot(shift, rear.xy)).div(plane))
    return select(
      source.z.greaterThanEqual(-0.05),
      vec4(2.0, 2.0, 2.0, 1.0),
      clip,
    )
  })()

  material.fragmentNode = Fn(() => {
    const len2 = dot(vTravel, vTravel)
    const t = clamp(dot(vOffset, vTravel).div(max(len2, 0.0001)), 0.0, 1.0)
    const delta = vOffset.sub(vTravel.mul(t))
    const along = clamp(
      dot(vOffset, vLampAxis).div(max(dot(vLampAxis, vLampAxis), 0.0001)),
      -1.0,
      1.0,
    )
    const radial = vOffset.sub(vLampAxis.mul(along))
    const r2 = dot(radial, radial)
    // A tight bloom follows the LED strip. A weaker skirt spreads into mist.
    const core = exp(mix(42.0, 12.0, vHaze).negate().mul(r2))
    const mist = exp(r2.mul(-5.5)).mul(
      float(1.0).sub(smoothstep(0.64, 1.0, r2)),
    )
    const halo = core
      .mul(0.58)
      .add(mist.mul(0.27))
      .div(float(1.0).add(length(vLampAxis)))
    const streak = exp(dot(delta, delta).mul(-29.0))
      .mul(float(1.0).sub(t))
      .mul(smoothstep(0.0, 0.4, len2))
    const power = halo
      .add(streak.mul(0.85).mul(vHaze))
      .mul(vIntensity)
      .mul(vHaze)
    return vec4(vec3(1.0, 0.012, 0.005).mul(power), 1.0)
  })()

  return material
}

export const rainLights = defineShader({
  ...shaders.rainLights,
  previewRenderers: tslRenderers,
  createMaterial: createRainLightsMaterial,
})

export default shaders.rainLights
