import type * as THREE from 'three'
import {
  NodeMaterial,
  type Node,
  type StorageInstancedBufferAttribute,
} from 'three/webgpu'
import {
  Fn,
  abs,
  attribute,
  buffer,
  cameraProjectionMatrix,
  cos,
  dot,
  float,
  instanceIndex,
  modelViewMatrix,
  positionLocal,
  reference,
  sin,
  smoothstep,
  storage,
  uv,
  varying,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { textureUniform } from '../../lib/shaders/textureUniform.tsl'
import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'

export interface WavingFlagUniforms {
  uMap: { value: THREE.Texture | null }
  uLight: { value: THREE.Color }
  uTime: { value: number }
  uWidth: { value: number }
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

export function createWavingFlagMaterial(
  uniforms: WavingFlagUniforms,
  instanceMatrix?: InstanceAttr,
): NodeMaterial {
  const material = new NodeMaterial()
  material.name = 'WavingFlag'
  material.side = 2 // DoubleSide
  material.fog = true

  const aPhase = attribute<'float'>('aPhase', 'float')
  const aCell = attribute<'float'>('aCell', 'float')

  const sampleMap = textureUniform(uniforms.uMap, true)
  const uLight = reference('value', 'color', uniforms.uLight)
  const uTime = reference('value', 'float', uniforms.uTime)
  const uWidth = reference('value', 'float', uniforms.uWidth)
  const instMat = matrixNode(instanceMatrix)

  const vUv = varying(vec2(aCell.add(uv().x).mul(0.25), uv().y), 'vUv')
  const vNrm = varyingProperty('vec3', 'vNrm')

  material.vertexNode = Fn(() => {
    const w = uv().x
    const th = uTime.mul(6.0).add(aPhase.mul(Math.PI * 2)).add(w.mul(7.0))
    const p = vec3(
      positionLocal.x,
      positionLocal.y.add(
        sin(uTime.mul(4.3).add(aPhase.mul(3.1)).add(w.mul(5.0)))
          .mul(0.1)
          .mul(w),
      ),
      positionLocal.z.add(sin(th).mul(0.3).mul(w).mul(w)),
    )
    const dz = float(0.3).mul(
      cos(th).mul(7.0).mul(w).mul(w).add(sin(th).mul(2.0).mul(w)),
    )
    const nLocal = vec3(dz.negate(), float(0.0), uWidth).normalize()
    const mvMat = (
      instMat ? modelViewMatrix.mul(instMat) : modelViewMatrix
    ) as Node<'mat4'>
    vNrm.assign(
      (mvMat.mul(vec4(nLocal, 0.0)) as Node<'vec4'>).xyz.normalize(),
    )
    return cameraProjectionMatrix.mul(mvMat.mul(vec4(p, 1.0)))
  })()

  material.fragmentNode = Fn(() => {
    const tex = sampleMap(vUv)
    const L = vec3(-0.42, 0.52, 0.74).normalize()
    const nl = abs(dot(vNrm.normalize(), L))
    const nl2 = nl.mul(nl)
    const shade = float(0.56)
      .add(nl.mul(0.44))
      .add(nl2.mul(nl2).mul(nl2).mul(0.14))
      .mul(float(0.84).add(smoothstep(0.0, 0.22, vUv.y).mul(0.16)))
    return vec4(tex.rgb.mul(uLight).mul(shade), 1.0)
  })()

  return material
}

export const wavingFlag = defineShader({
  ...shaders.wavingFlag,
  previewRenderers: tslRenderers,
  createMaterial: createWavingFlagMaterial,
})

export default shaders.wavingFlag
