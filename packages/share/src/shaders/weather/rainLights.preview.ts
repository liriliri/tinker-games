import * as T from 'three'
import { rainLights } from './rainLights'
import { sample, shaderMaterial } from '../../preview/shaderHelpers'

export default function preview() {
  const lamps = [
    new T.Vector3(0, -0.2, 0),
    new T.Vector3(-0.65, 0.35, 0),
    new T.Vector3(0.65, 0.35, 0),
  ]
  const mat = shaderMaterial(rainLights)
  mat.blending = T.AdditiveBlending
  const mesh = new T.InstancedMesh(new T.PlaneGeometry(1, 1), mat, lamps.length)
  const dummy = new T.Object3D()
  lamps.forEach((p, i) => {
    dummy.position.copy(p)
    dummy.updateMatrix()
    mesh.setMatrixAt(i, dummy.matrix)
    mesh.setColorAt(i, new T.Color(48, i === 0 ? 0 : 1, 0))
  })
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  const housing = new T.Mesh(
    new T.BoxGeometry(1.7, 0.9, 0.2),
    new T.MeshStandardMaterial({ color: 0x181a1f, roughness: 0.6 }),
  )
  housing.position.z = -0.15
  const root = new T.Group()
  root.add(housing, mesh)
  return sample(root)
}
