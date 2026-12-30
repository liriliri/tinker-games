import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { wavingFlag } from '../../../shaders/environment/wavingFlag'
import { mapsToMaterial } from '../../../lib/textures/surface'

import models from './models'
import { createInstance, defineModel } from '../../defineModel'
import { assets } from '../../../lib/models/assets'
import { concreteMaps } from '../../../lib/models/surfaces'

type Detail = 'high' | 'low'

export function marshalPostGeometry(
  detail: Detail = 'high',
): THREE.BufferGeometry {
  const k = new Kit(0.5)
  const width = 3.4
  const depth = 2.6
  const height = 2.42
  const wall = 0.16
  const insideWidth = width - 2 * wall
  const frame = 0x39454e
  const panel = 0xcdd4d7
  const safety = 0xe8b92e

  k.box(insideWidth, 0.1, depth - 2 * wall - 0.02, {
    y: 0.05,
    z: -depth / 2 - 0.01,
    colour: frame,
  })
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
  if (detail === 'high') {
    // Door glazing, kick plate and louvred side vents.
    k.box(0.64, 0.65, 0.035, { x: -1.08, y: 1.52, z: 0.036, colour: 0x7796a4 })
    k.box(0.58, 0.59, 0.03, { x: -1.08, y: 1.52, z: 0.06, colour: 0x243944 })
    k.box(0.68, 0.22, 0.03, { x: -1.08, y: 0.16, z: 0.035, colour: 0x89949b })
    for (const side of [-1, 1]) {
      k.box(0.05, 0.56, 1.1, {
        x: side * 1.72,
        y: 1.72,
        z: -1.64,
        colour: frame,
      })
      for (let i = 0; i < 4; i++)
        k.box(0.09, 0.055, 1, {
          x: side * 1.76,
          y: 1.52 + i * 0.13,
          z: -1.64,
          colour: 0x9eabb3,
        })
      k.box(0.24, 0.09, 0.24, {
        x: side * 1.6,
        y: 0.045,
        z: 0.62,
        colour: frame,
      })
    }

    // Rolled flags in a rack below the observation window.
    for (const [i, colour] of [
      0xe44632,
      safety,
      0x299963,
      0x347fc7,
    ].entries()) {
      const x = 0.65 + i * 0.17
      k.box(0.036, 0.82, 0.036, { x, y: 0.91, z: 0.21, colour: frame })
      k.box(0.1, 0.53, 0.09, { x, y: 1.08, z: 0.21, colour })
    }
    k.box(0.77, 0.17, 0.32, { x: 0.9, y: 0.57, z: 0.13, colour: frame })
    k.box(0.74, 0.06, 0.32, { x: 0.9, y: 0.78, z: 0.13, colour: frame })

    // Signal panel above the door.
    k.box(0.86, 0.33, 0.15, { x: -1.08, y: 2.21, z: 0.04, colour: 0x20282f })
    k.box(0.9, 0.045, 0.29, { x: -1.08, y: 2.39, z: 0.1, colour: frame })
  }
  k.projectBoxUVs(4)
  k.box(width + 0.32, 0.12, depth + 0.6, {
    y: 2.62,
    z: -depth / 2 + 0.05,
    rx: -0.09,
    colour: 0x586772,
  })

  for (const side of [-1, 1]) {
    const base = detail === 'high' ? 0.09 : 0
    k.box(0.11, 1 - base, 0.11, {
      x: side * 1.6,
      y: (1 + base) / 2,
      z: 0.62,
      colour: frame,
    })
  }
  k.box(3.33, 0.1, 0.13, { y: 1.05, z: 0.62, colour: safety })
  k.box(3.09, 0.08, 0.08, { y: 0.6, z: 0.62, colour: frame })
  k.cyl(0.09, 0.44, 6, { x: 1.43, y: 0.22, z: 0.31, colour: 0xb63226 })

  if (detail === 'high') {
    for (const [i, colour] of [0x99362e, 0xeeb437, 0x20604d].entries())
      k.cyl(0.105, 0.06, 12, {
        x: -1.35 + i * 0.27,
        y: 2.21,
        z: 0.13,
        rx: Math.PI / 2,
        colour,
      })
    for (let i = -4; i <= 4; i++)
      k.box(0.045, 0.05, 3.16, {
        x: i * 0.43,
        y: 2.695,
        z: -1.25,
        rx: -0.09,
        colour: 0x81919b,
      })
    k.cyl(0.095, 0.12, 8, { x: 1.43, y: 0.28, z: 0.31, colour: 0xf4eee1 })
    k.box(0.13, 0.075, 0.06, { x: 1.43, y: 0.47, z: 0.31, colour: frame })
    k.cyl(0.11, 0.32, 8, { x: 1.82, y: 0.16, z: 0.3, colour: frame })
  }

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
  parameters: {
    detail: {
      label: 'Detail',
      initial: 'High',
      choices: { High: 'high', Low: 'low' },
    },
  },
  create({ detail = 'high' }: { detail?: Detail } = {}) {
    const post = new THREE.Mesh(
      assets.geometry('env/marshal/' + detail, () =>
        marshalPostGeometry(detail),
      ),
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
