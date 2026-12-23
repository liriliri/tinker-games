import * as THREE from 'three'
import { mergeGeometries } from '../../../../lib/models/geometry'

export function crossedCardGeometry(
  width: number,
  height: number,
  sideWidth = width,
  sideHeight = height,
): THREE.BufferGeometry {
  const front = new THREE.PlaneGeometry(width, height).translate(
    0,
    height / 2,
    0,
  )
  const side = new THREE.PlaneGeometry(sideWidth, sideHeight)
    .translate(0, sideHeight / 2, 0)
    .rotateY(Math.PI / 2)
  return mergeGeometries([front, side])
}
