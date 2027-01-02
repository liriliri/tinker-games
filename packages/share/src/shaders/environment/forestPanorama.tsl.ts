import * as THREE from 'three'
import { NodeMaterial } from 'three/webgpu'
import { positionLocal, texture, vec4 } from 'three/tsl'
import type { Node } from 'three/webgpu'
import { farPlaneClip } from './mountainRing.tsl'
import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'

function createMaterial(map: THREE.Texture, brightness: Node<'float'>) {
  const mat = new NodeMaterial()
  mat.side = THREE.BackSide
  mat.transparent = true
  mat.depthWrite = false
  mat.fog = false
  mat.vertexNode = farPlaneClip(positionLocal)
  const forest = texture(map)
  mat.colorNode = vec4(forest.rgb.mul(brightness), forest.a)
  return mat
}

export const forestPanorama = defineShader({
  ...shaders.forestPanorama,
  previewRenderers: tslRenderers,
  createMaterial,
})
