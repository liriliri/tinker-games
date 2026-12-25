import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { assets } from '../../../lib/models/assets'

import models from './models'
import { createInstance, defineModel } from '../../defineModel'

const STEEL = 0x8f959b
const DARK_STEEL = 0x4b5258

export function signPostGeometry(): THREE.BufferGeometry {
  const k = new Kit(0.6)

  for (const side of [-1, 1]) {
    const x = side * 0.55

    // Clean compact base plate
    k.box(0.28, 0.08, 0.28, { x, y: 0.04, colour: DARK_STEEL })

    // Main vertical box-section post (front face sits at z = +0.05)
    k.box(0.095, 2.46, 0.1, { x, y: 1.27, colour: STEEL })

    // Top cap
    k.box(0.12, 0.04, 0.125, { x, y: 2.52, colour: DARK_STEEL })
  }

  // Two horizontal rails behind the board plane (z = -0.065)
  for (const ry of [1.56, 2.4]) {
    k.box(1.5, 0.075, 0.05, { y: ry, z: -0.065, colour: STEEL })
  }

  return k.build()
}

export function signPostMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0x6f767d,
    vertexColors: true,
    roughness: 0.54,
    metalness: 0.72,
    envMapIntensity: 0.65,
  })
}

function previewBoardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 512
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#f2f4f5'
  ctx.fillRect(0, 0, 512, 512)
  ctx.strokeStyle = '#181c20'
  ctx.lineWidth = 24
  ctx.strokeRect(12, 12, 488, 488)
  ctx.fillStyle = '#14181c'
  ctx.font = '700 220px system-ui, -apple-system, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('100', 256, 268)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** Trackside signpost — breakaway steel frame with a sample board in preview. */
export const signPost = defineModel({
  ...models.signPost,
  create() {
    const post = new THREE.Mesh(
      assets.geometry('env/signpost', signPostGeometry),
      assets.material('env/signpost', signPostMaterial),
    )
    post.castShadow = post.receiveShadow = true

    const boardGeo = new THREE.BoxGeometry(1.5, 1.5, 0.03)
    boardGeo.translate(0, 2.0, 0.068)
    const map = previewBoardTexture()
    const faceMat = new THREE.MeshStandardMaterial({
      map,
      roughness: 0.42,
      metalness: 0.05,
      envMapIntensity: 0.85,
    })
    const backMat = new THREE.MeshStandardMaterial({
      color: 0x3b4147,
      roughness: 0.68,
      metalness: 0.35,
    })
    const board = new THREE.Mesh(boardGeo, [
      backMat,
      backMat,
      backMat,
      backMat,
      faceMat,
      backMat,
    ])
    board.castShadow = board.receiveShadow = true

    const content = new THREE.Group()
    content.add(post, board)
    return createInstance(content, {
      origin: 'ground',
      owned: (mesh) => (mesh === board ? [boardGeo, faceMat, backMat, map] : []),
    })
  },
})
