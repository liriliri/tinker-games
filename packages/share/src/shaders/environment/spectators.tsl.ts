import type * as THREE from 'three'
import {
  NodeMaterial,
  type Node,
  type StorageInstancedBufferAttribute,
} from 'three/webgpu'
import {
  Discard,
  Fn,
  If,
  attribute,
  buffer,
  cameraProjectionMatrix,
  float,
  fwidth,
  instanceIndex,
  max,
  mix,
  modelViewMatrix,
  positionLocal,
  pow,
  reference,
  sin,
  storage,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { CROWD_COLS, CROWD_ROWS } from '../../textures/sprites/crowd'
import { textureUniform } from '../../lib/shaders/textureUniform.tsl'
import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'

export interface SpectatorsUniforms {
  uMap: { value: THREE.Texture | null }
  uLight: { value: THREE.Color }
  uTime: { value: number }
}

type InstanceAttr =
  | THREE.InstancedBufferAttribute
  | StorageInstancedBufferAttribute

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

export function createSpectatorsMaterial(
  uniforms: SpectatorsUniforms,
  instanceMatrix?: InstanceAttr,
): NodeMaterial {
  const material = new NodeMaterial()
  material.name = 'Spectators'
  material.side = 2 // DoubleSide
  material.fog = true

  const aCell = attribute<'vec2'>('aCell', 'vec2')
  const aTint = attribute<'vec3'>('aTint', 'vec3')
  const aPhase = attribute<'float'>('aPhase', 'float')

  const sampleMap = textureUniform(uniforms.uMap, true)
  const uLight = reference('value', 'color', uniforms.uLight)
  const uTime = reference('value', 'float', uniforms.uTime)
  const instMat = matrixNode(instanceMatrix)

  const cellUv = aCell.add(uv().mul(vec2(1 / CROWD_COLS, 1 / CROWD_ROWS)))
  const vUv = varying(cellUv, 'vUv')
  const vTint = varying(aTint, 'vTint')
  const vShade = varying(float(0.66).add(uv().y.mul(0.34)), 'vShade')

  material.vertexNode = Fn(() => {
    const t = uTime.mul(1.9).add(aPhase.mul(Math.PI * 2))
    const jump = pow(max(sin(t), 0.0), 3.0)
    const sway = sin(uTime.mul(1.1).add(aPhase.mul(12.0))).mul(0.04)
    const p = vec3(positionLocal.x.add(sway), positionLocal.y, positionLocal.z)
    const world = (
      instMat ? (instMat.mul(vec4(p, 1.0)) as Node<'vec4'>) : vec4(p, 1.0)
    ).toVar()
    world.y.addAssign(jump.mul(0.15))
    return cameraProjectionMatrix.mul(modelViewMatrix.mul(world))
  })()

  material.fragmentNode = Fn(() => {
    const tex = sampleMap(vUv)
    const a = tex.a.sub(0.5).div(max(fwidth(tex.a), 1e-5)).add(0.5)
    If(a.lessThan(0.5), () => {
      Discard()
    })
    const c = tex.rgb.mul(mix(vec3(1.0), vTint, 0.6))
    return vec4(c.mul(uLight).mul(vShade), 1.0)
  })()

  return material
}

export const spectators = defineShader({
  ...shaders.spectators,
  previewRenderers: tslRenderers,
  createMaterial: createSpectatorsMaterial,
})

export default shaders.spectators
