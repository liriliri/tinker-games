import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { drawCanvasTexture } from '../../../lib/textures/canvas'
import { Kit } from '../../../lib/models/kit'
import { NodeMaterial } from 'three/webgpu'
import { createWavingFlagMaterial } from '../../../shaders/environment/wavingFlag.tsl'
import { mapsToMaterial } from '../../../lib/textures/surface'

import models from './models'
import { createInstance, defineModel } from '../../defineModel'
import { assets } from '../../../lib/models/assets'
import { concreteMaps } from '../../../lib/models/surfaces'

type Detail = 'high' | 'low'

const LOWER_LEVEL_TOP = 1.5
const LOWER_LEVEL_SCALE = 1.6
const FLAG_CENTER_HEIGHT = 3.94

function postHeight(y: number): number {
  return y + Math.min(y, LOWER_LEVEL_TOP) * (LOWER_LEVEL_SCALE - 1)
}

export const MARSHAL_POST_FOOTPRINT = {
  width: 7.04,
  depth: 2.74,
  x: 0.77,
  z: -1.25,
}
export const MARSHAL_FLAG = {
  width: 1.15,
  height: 0.75,
  x: 4.24,
  y: postHeight(FLAG_CENTER_HEIGHT),
  z: -0.14,
}

export function marshalPostGeometry(
  detail: Detail = 'high',
): THREE.BufferGeometry {
  const k = new Kit(0.5)
  const high = detail === 'high'
  const shell = 0xe1e5eb
  const base = 0x454c56
  const frame = 0x626b74
  const concrete = 0x747b83
  const glass = 0x27343a
  const depth = 2.45
  const width = 5.28

  k.box(5.4, 0.09, 2.62, { y: 0.045, z: -1.22, colour: concrete })
  k.box(width, 1.37, depth, { y: 0.77, z: -depth / 2, colour: base })
  k.box(5.39, 0.09, 2.5, { y: 1.48, z: -1.22, colour: 0xef610f })
  k.box(5.42, 0.58, 2.55, { y: 1.81, z: -1.22, colour: shell })

  // Slope the glazing outward at the top into the roofline.
  const windowAngle = 0.23
  k.box(5.39, 1.04, 0.12, {
    y: 2.63,
    z: 0.12,
    rx: windowAngle,
    colour: frame,
  })
  k.box(5.18, 0.74, 0.045, {
    y: 2.54,
    z: 0.179,
    rx: windowAngle,
    colour: glass,
  })
  k.box(5.18, 0.085, 0.055, { y: 2.17, z: 0.101, colour: frame })
  for (let i = 1; i < 6; i++) {
    k.box(high ? 0.043 : 0.038, 0.79, 0.036, {
      x: (i - 3) * 0.86,
      y: 2.54,
      z: 0.209,
      rx: windowAngle,
      colour: frame,
    })
  }
  if (high) {
    k.box(4.99, 0.095, 0.008, {
      y: 2.8,
      z: 0.267,
      rx: windowAngle,
      colour: 0x3c4b51,
    })
  }

  k.box(5.39, 1.05, 0.14, { y: 2.61, z: -2.42, colour: shell })
  const cheek = new THREE.Shape()
  cheek.moveTo(-2.48, 2.08)
  cheek.lineTo(0.07, 2.08)
  cheek.lineTo(0.34, 3.22)
  cheek.lineTo(-2.48, 3.22)
  cheek.closePath()
  const sidePanel = new THREE.ExtrudeGeometry(cheek, {
    depth: 0.13,
    bevelEnabled: false,
  })
  sidePanel.rotateY(-Math.PI / 2)
  for (const x of [-2.57, 2.71]) k.add(sidePanel, { x, colour: shell })
  sidePanel.dispose()

  const roof = high
    ? new RoundedBoxGeometry(5.42, 0.18, 2.82, 1, 0.065)
    : new THREE.BoxGeometry(5.42, 0.18, 2.82)
  k.add(roof, { y: 3.2, z: -1.07, colour: shell, dispose: true })

  // Entrance slab and canopy stay in the same place in both LODs.
  k.box(1.5, 0.09, 2.4, { x: 3.37, y: 0.045, z: -1.19, colour: concrete })
  k.box(1.39, 0.07, 2.24, { x: 3.34, y: 0.125, z: -1.23, colour: concrete })
  k.box(1.55, 0.15, 2.45, { x: 3.4, y: 1.46, z: -1.25, colour: frame })
  k.cyl(0.045, 1.23, high ? 10 : 5, {
    x: 3.91,
    y: 0.775,
    z: -0.32,
    colour: shell,
  })
  k.box(1.32, 0.48, 0.12, { x: 3.36, y: 0.39, z: -2.31, colour: shell })
  k.box(0.038, 1.2, 0.82, { x: 2.652, y: 0.76, z: -0.93, colour: shell })
  k.box(0.82, 1.23, 0.048, { x: -0.35, y: 0.705, z: 0.022, colour: frame })
  k.box(0.74, 1.18, 0.038, { x: -0.35, y: 0.69, z: 0.049, colour: 0x292e34 })
  k.box(0.84, 0.95, 0.054, { x: 1.72, y: 0.65, z: 0.027, colour: shell })
  k.box(0.44, 0.5, 0.058, { x: -1.99, y: 0.93, z: 0.029, colour: shell })
  k.box(0.36, 0.42, 0.022, { x: -1.99, y: 0.93, z: 0.065, colour: frame })

  if (high) {
    for (let i = 0; i < 8; i++) {
      k.box(0.35, 0.024, 0.032, {
        x: -1.99,
        y: 0.75 + i * 0.049,
        z: 0.076,
        rx: 0.3,
        colour: 0xb1b8bf,
      })
    }
    k.box(0.012, 0.9, 0.012, { x: 1.72, y: 0.65, z: 0.058, colour: frame })
    k.box(0.086, 0.023, 0.037, { x: -0.08, y: 0.68, z: 0.077, colour: shell })
    k.box(0.031, 0.024, 0.096, { x: 2.687, y: 0.76, z: -0.72, colour: base })
    for (const x of [-0.98, 0.78, 1.85]) {
      k.box(0.009, 0.51, 0.006, { x, y: 1.81, z: 0.057, colour: 0xb8c0c8 })
    }
    k.cyl(0.025, 2.02, 8, { x: -2.72, y: 1.05, z: -0.18, colour: frame })
    k.cyl(0.025, 0.23, 8, {
      x: -2.615,
      y: 2.04,
      z: -0.18,
      rz: Math.PI / 2,
      colour: frame,
    })
    k.box(0.34, 0.025, 0.57, { x: 2.86, y: 0.172, z: -0.93, colour: 0x9b7e3f })
  }
  const { x, z, height } = MARSHAL_FLAG
  const mastHeight = FLAG_CENTER_HEIGHT + height / 2
  k.box(0.16, 0.08, 0.16, { x: x - 0.05, y: 0.04, z, colour: concrete })
  k.cyl(0.036, mastHeight, high ? 10 : 5, {
    x: x - 0.05,
    y: mastHeight / 2,
    z,
    colour: frame,
  })
  const geometry = k.build()
  const { position, normal } = geometry.attributes
  const adjusted = new THREE.Vector3()
  // Give the entrance adult headroom while keeping the upper booth and roof
  // proportions. Apply the same dimensions to both geometry LODs.
  for (let i = 0; i < position.count; i++) {
    const level = position.getY(i)
    position.setY(i, postHeight(level))
    if (level < LOWER_LEVEL_TOP) {
      adjusted
        .set(normal.getX(i), normal.getY(i) / LOWER_LEVEL_SCALE, normal.getZ(i))
        .normalize()
      normal.setXYZ(i, adjusted.x, adjusted.y, adjusted.z)
    }
  }
  geometry.computeBoundingSphere()
  return geometry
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

export function marshalPostSign() {
  const geometry = assets.geometry('env/marshal/sign', () =>
    new THREE.PlaneGeometry(1.32, 0.23).translate(
      -1.82,
      postHeight(1.91),
      0.058,
    ),
  )
  const material = assets.material(
    'env/marshal/sign',
    () =>
      new THREE.MeshStandardMaterial({
        map: drawCanvasTexture('marshal-post-label', 256, 48, (ctx) => {
          ctx.fillStyle = '#e9ebec'
          ctx.fillRect(0, 0, 256, 48)
          ctx.fillStyle = '#202329'
          ctx.font = 'bold 28px sans-serif'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.fillText('MARSHAL POST', 128, 25)
        }),
        roughness: 0.75,
      }),
  )
  return { geometry, material }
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

    const { width, height, x, y, z } = MARSHAL_FLAG
    const geometry = new THREE.PlaneGeometry(width, height, 5, 1)
    geometry.translate(x + width / 2, y, z)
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
    const placeholder = new NodeMaterial()
    const flag = new THREE.InstancedMesh(geometry, placeholder, 1)
    const material = createWavingFlagMaterial(
      {
        uMap: { value: map },
        uLight: { value: new THREE.Color(1.06, 1.04, 0.99) },
        uWidth: { value: width },
        uTime: time,
      },
      flag.instanceMatrix,
    )
    placeholder.dispose()
    flag.material = material
    flag.setMatrixAt(0, new THREE.Matrix4())
    flag.frustumCulled = false

    const content = new THREE.Group()
    const sign = marshalPostSign()
    content.add(post, new THREE.Mesh(sign.geometry, sign.material), flag)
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
