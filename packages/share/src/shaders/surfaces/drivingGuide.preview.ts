import * as T from 'three'
import { drivingGuide } from './drivingGuide'
import { sample } from '../../preview/shaderHelpers'

export default function preview() {
  const geo = new T.PlaneGeometry(1.6, 8, 1, 1).rotateX(-Math.PI / 2)
  const uv = geo.attributes.uv as T.BufferAttribute
  for (let i = 0; i < uv.count; i++) {
    uv.setY(i, uv.getY(i) * 5)
  }
  const mat = new T.MeshBasicMaterial({
    color: 0x38d66b,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
  })
  drivingGuide.apply(mat)
  const mesh = new T.Mesh(geo, mat)
  const root = new T.Group()
  root.add(mesh)
  return sample(root, undefined, (t) => {
    mesh.position.z = (t * 2) % 1.6
  })
}
