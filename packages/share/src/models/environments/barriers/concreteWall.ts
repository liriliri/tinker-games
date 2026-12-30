import * as THREE from 'three'
import { concreteMaps } from '../../../lib/models/surfaces'
import { mapsToMaterial } from '../../../lib/textures/surface'
import { createInstance, defineModel } from '../../defineModel'
import models from './models'
import { CONCRETE_WALL_PROFILE } from './share/barrierProfiles'

export interface ConcreteWallOptions {
  length?: number
}

export function concreteWallGeometry(length = 6): THREE.BufferGeometry {
  const shape = new THREE.Shape()
  const backX = Math.max(...CONCRETE_WALL_PROFILE.map(([offset]) => offset))
  const [firstX, firstY] = CONCRETE_WALL_PROFILE[0]
  shape.moveTo(firstX, firstY)
  for (let i = 1; i < CONCRETE_WALL_PROFILE.length; i++) {
    const [offset, y] = CONCRETE_WALL_PROFILE[i]
    shape.lineTo(offset, y)
  }
  const [, lastY] = CONCRETE_WALL_PROFILE[CONCRETE_WALL_PROFILE.length - 1]
  shape.lineTo(backX, lastY)
  shape.lineTo(backX, 0)
  shape.closePath()

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: false,
  })
  geometry.rotateY(Math.PI / 2)
  geometry.translate(-length / 2, 0, backX / 2)
  return geometry
}

export function concreteWallMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    ...mapsToMaterial(concreteMaps()),
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0,
    envMapIntensity: 0.65,
  })
}

export const concreteWall = defineModel({
  ...models.concreteWall,
  parameters: {
    length: {
      label: 'Section length',
      initial: 6,
      min: 3,
      max: 24,
      step: 0.5,
    },
  },
  create: ({ length = 6 }: ConcreteWallOptions = {}) => {
    const geometry = concreteWallGeometry(length)
    const material = concreteWallMaterial()
    const mesh = new THREE.Mesh(geometry, material)
    mesh.name = 'ConcreteWall'
    mesh.castShadow = true
    mesh.receiveShadow = true
    return createInstance(mesh, {
      origin: 'ground',
      owned: () => [geometry, material],
    })
  },
})
