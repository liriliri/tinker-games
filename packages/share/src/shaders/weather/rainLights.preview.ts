import * as T from 'three'
import { rainLights } from './rainLights'
import {
  sample,
  shaderMaterial,
  type ShaderPreviewContext,
} from '../../preview/shaderHelpers'

export default async function preview({ renderer }: ShaderPreviewContext) {
  const lamps = [
    new T.Vector3(0, -0.2, 0),
    new T.Vector3(-0.65, 0.35, 0),
    new T.Vector3(0.65, 0.35, 0),
  ]
  const node = renderer !== 'glsl'
  const dummy = new T.Object3D()
  let mesh: T.InstancedMesh
  let housingMat: T.Material
  if (node) {
    const { MeshStandardNodeMaterial, NodeMaterial } =
      await import('three/webgpu')
    const { createRainLightsMaterial } = await import('./rainLights.tsl')
    const placeholder = new NodeMaterial()
    mesh = new T.InstancedMesh(
      new T.PlaneGeometry(1, 1),
      placeholder,
      lamps.length,
    )
    lamps.forEach((p, i) => {
      dummy.position.copy(p)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
      mesh.setColorAt(i, new T.Color(48, i === 0 ? 0 : 1, 0))
    })
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    const mat = createRainLightsMaterial({
      instanceMatrix: mesh.instanceMatrix,
      instanceColor: mesh.instanceColor ?? undefined,
    })
    mat.blending = T.AdditiveBlending
    mat.side = T.DoubleSide
    placeholder.dispose()
    mesh.material = mat
    housingMat = new MeshStandardNodeMaterial({
      color: 0x181a1f,
      roughness: 0.6,
    })
  } else {
    const mat = shaderMaterial(rainLights)
    mat.blending = T.AdditiveBlending
    mesh = new T.InstancedMesh(new T.PlaneGeometry(1, 1), mat, lamps.length)
    lamps.forEach((p, i) => {
      dummy.position.copy(p)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
      mesh.setColorAt(i, new T.Color(48, i === 0 ? 0 : 1, 0))
    })
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    housingMat = new T.MeshStandardMaterial({
      color: 0x181a1f,
      roughness: 0.6,
    })
  }
  const housing = new T.Mesh(new T.BoxGeometry(1.7, 0.9, 0.2), housingMat)
  housing.position.z = -0.15
  const root = new T.Group()
  root.add(housing, mesh)
  return {
    ...sample(root),
    needs: node ? ('node' as const) : ('webgl' as const),
  }
}
