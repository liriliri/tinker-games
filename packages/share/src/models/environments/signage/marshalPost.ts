import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { wavingFlag } from '../../../shaders/environment/wavingFlag'
import { mapsToMaterial } from '../../../lib/textures/surface'

import models from './models'
import { createInstance, defineModel } from '../../defineModel'
import { assets } from '../../../lib/models/assets'
import { concreteMaps } from '../../../lib/models/surfaces'

export function marshalPostGeometry(): THREE.BufferGeometry {
  const k = new Kit(0.5)
  const width = 3.4
  const depth = 2.6
  const height = 2.42
  const wall = 0.16
  const insideWidth = width - 2 * wall
  const frame = 0x39454e
  const panel = 0xcdd4d7
  const safety = 0xe8b92e

  k.box(insideWidth, height, wall, {
    y: height / 2,
    z: -depth + 0.08,
    colour: 0x89949b,
  })
  for (const side of [-1, 1]) {
    k.box(wall, height, depth, {
      x: side * (width / 2 - wall / 2),
      y: height / 2,
      z: -depth / 2,
      colour: panel,
    })
  }

  k.box(0.98, height, wall, { x: -1.05, y: height / 2, z: -0.1, colour: panel })
  k.box(0.76, 1.98, 0.07, { x: -1.08, y: 0.99, z: -0.01, colour: frame })
  k.box(0.12, 0.045, 0.05, { x: -0.82, y: 1.02, z: 0.05, colour: 0xbec6ca })

  // Recess the back wall so the viewing opening reads from track level.
  k.box(2.1, 0.98, wall, { x: 0.49, y: 0.49, z: -0.1, colour: panel })
  k.box(2.28, 0.08, 0.42, { x: 0.45, y: 1.02, z: -0.07, colour: frame })
  k.box(2.1, 0.32, wall, { x: 0.49, y: 2.26, z: -0.1, colour: frame })
  k.box(2.19, 0.13, 0.045, { x: 0.45, y: 2.26, z: 0.005, colour: safety })

  // Keep adjoining boxes off the same visible plane to avoid z-fighting.
  k.box(insideWidth, 0.12, depth - 2 * wall - 0.02, {
    y: height - 0.08,
    z: -depth / 2 - 0.01,
    colour: frame,
  })
  k.box(width, 0.26, wall, { y: height + 0.13, z: -0.1, colour: frame })
  k.box(width + 0.32, 0.12, depth + 0.6, {
    y: 2.62,
    z: -depth / 2 + 0.05,
    rx: -0.09,
    colour: 0x586772,
  })

  for (const side of [-1, 1]) {
    k.box(0.11, 1.0, 0.11, { x: side * 1.6, y: 0.5, z: 0.62, colour: frame })
  }
  k.box(3.33, 0.1, 0.13, { y: 1.05, z: 0.62, colour: safety })
  k.box(3.09, 0.08, 0.08, { y: 0.6, z: 0.62, colour: frame })
  k.cyl(0.09, 0.44, 6, { x: 1.43, y: 0.22, z: 0.31, colour: 0xb63226 })

  // The flag in Formula GP mounts to this mast.
  k.cyl(0.055, 3.9, 6, { x: 1.82, y: 1.95, z: 0.3, colour: 0xa9aeb3 })
  k.box(0.1, 0.1, 0.1, { x: 1.82, y: 3.9, z: 0.3, colour: frame })
  return k.build()
}

export function marshalPostMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    ...mapsToMaterial(concreteMaps()),
    vertexColors: true,
    color: 0xffffff,
    roughness: 0.85,
    metalness: 0,
    envMapIntensity: 0.85,
  })
}

export const marshalPost = defineModel({
  ...models.marshalPost,
  create() {
    const post = new THREE.Mesh(
      assets.geometry('env/marshal', marshalPostGeometry),
      assets.material('env/marshalMat', marshalPostMaterial),
    )
    post.castShadow = post.receiveShadow = true

    const width = 1.15
    const geometry = new THREE.PlaneGeometry(width, 0.75, 5, 1)
    geometry.translate(1.88 + width / 2, 3.47, 0.3)
    geometry.setAttribute(
      'aPhase',
      new THREE.InstancedBufferAttribute(new Float32Array([0]), 1),
    )
    geometry.setAttribute(
      'aCell',
      new THREE.InstancedBufferAttribute(new Float32Array([0]), 1),
    )

    const map = new THREE.DataTexture(new Uint8Array([232, 185, 46, 255]), 1, 1)
    map.needsUpdate = true
    const time = { value: 0 }
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: map },
        uLight: { value: new THREE.Color(1.06, 1.04, 0.99) },
        uWidth: { value: width },
        uTime: time,
      },
      vertexShader: wavingFlag.vertexShader,
      fragmentShader: wavingFlag.fragmentShader,
      side: THREE.DoubleSide,
    })
    const flag = new THREE.InstancedMesh(geometry, material, 1)
    flag.setMatrixAt(0, new THREE.Matrix4())
    flag.frustumCulled = false

    const content = new THREE.Group()
    content.add(post, flag)
    return createInstance(content, {
      origin: 'ground',
      owned: (mesh) => (mesh === flag ? [geometry, material, map] : []),
      animation: {
        name: 'wave',
        sample: (seconds) => {
          time.value = seconds
        },
      },
    })
  },
})
