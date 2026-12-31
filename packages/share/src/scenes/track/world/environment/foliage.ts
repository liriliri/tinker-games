import * as THREE from 'three'
import type { AerialPerspectiveOptions } from './common'
export function aerialPerspective<T extends THREE.Material>(
  mat: T,
  { key }: AerialPerspectiveOptions,
): T {
  if (key === 'tree-leaves' || key === 'woodland-card')
    mat.userData.matteFoliage = true
  return mat
}
