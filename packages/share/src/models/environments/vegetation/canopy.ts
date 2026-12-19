import * as THREE from 'three'
import { mergeGeometries } from '../../../lib/three/geometry'
import { treeCrown } from '../../../textures/sprites/treeCrown'
import { assets } from '../../share/assets'
import models from './models'
import { propDefinition } from '../../share/definition'
export function canopyGeometry(cell = 0) {
  const mk = (
    w: number,
    h: number,
    y: number,
    ry: number,
    c: number,
    flip: boolean,
  ): THREE.PlaneGeometry => {
    const p = new THREE.PlaneGeometry(w, h)
    const uv = p.attributes.uv
    const ox = (c % 2) * 0.5,
      oy = ((c >> 1) & 1) * 0.5
    for (let i = 0; i < uv.count; i++) {
      const u = flip ? 1 - uv.getX(i) : uv.getX(i)
      uv.setXY(i, ox + u * 0.5, oy + uv.getY(i) * 0.5)
    }
    uv.needsUpdate = true
    p.translate(0, y, 0)
    p.rotateY(ry)
    return p
  }
  return mergeGeometries([
    mk(7.4, 7.0, 6.0, 0, cell, false),
    mk(6.9, 6.5, 5.7, Math.PI / 2, (cell + 1) & 3, true),
    mk(5.0, 4.5, 7.4, Math.PI / 4, (cell + 2) & 3, false),
    mk(4.6, 4.2, 4.6, -Math.PI / 3, (cell + 3) & 3, true),
  ])
}
export const canopy = propDefinition(models.canopy, {
  geometryKey: 'model/canopy',
  materialKey: 'model/canopy',
  build: () => canopyGeometry(),
  surface: () =>
    new THREE.MeshStandardMaterial({
      map: assets.texture('model/treeCrown', () => treeCrown.create()),
      side: THREE.DoubleSide,
      alphaTest: 0.42,
    }),
})
