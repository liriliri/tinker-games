import * as THREE from 'three'
import { mergeGeometries } from '../../../lib/models/geometry'
import { treeMass } from '../../../textures/terrain/treeMass'
import { assets } from '../../../lib/models/assets'
import { lerp } from '../../../lib/math'
import models from './models'
import { propDefinition } from '../../../lib/models/definition'
export function woodlandGeometry(w = 32, h = 12, variant = 0) {
  const u0 = [0.0, 0.26, 0.48, 0.14, 0.36, 0.05][variant]
  const u1 = u0 + [0.44, 0.5, 0.52, 0.62, 0.38, 0.58][variant]
  const hs = [1.0, 0.88, 1.12, 0.94, 1.22, 0.8][variant]
  const bend = [0.28, 0.2, 0.36, 0.24, 0.15, 0.33][variant]
  const flip = variant & 1
  const win = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
    const uv = g.attributes.uv
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i)
      uv.setX(i, flip ? lerp(u1, u0, u) : lerp(u0, u1, u))
    }
    uv.needsUpdate = true
    return g
  }
  const a = win(new THREE.PlaneGeometry(w, h * hs))
  a.translate(0, (h * hs) / 2, 0)
  const l = a.clone()
  l.rotateY(bend)
  l.translate(-w * 0.42, 0, 0)
  const r = a.clone()
  r.rotateY(-bend)
  r.translate(w * 0.42, 0, 0)
  return mergeGeometries([a, l, r])
}
export const woodland = propDefinition(models.woodland, {
  geometryKey: 'model/woodland',
  materialKey: 'model/woodland',
  build: () => woodlandGeometry(),
  surface: () =>
    new THREE.MeshStandardMaterial({
      map: assets.texture('model/treeMass', () => treeMass.create()),
      side: THREE.DoubleSide,
      alphaTest: 0.42,
    }),
})
