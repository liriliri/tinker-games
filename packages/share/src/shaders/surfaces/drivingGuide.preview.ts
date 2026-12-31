import * as T from 'three'
import { drivingGuide } from './drivingGuide'
import { sample, type ShaderPreviewContext } from '../../preview/shaderHelpers'

export default async function preview({ renderer }: ShaderPreviewContext) {
  const geo = new T.PlaneGeometry(1.6, 8, 1, 1).rotateX(-Math.PI / 2)
  const uv = geo.attributes.uv as T.BufferAttribute
  for (let i = 0; i < uv.count; i++) {
    uv.setY(i, uv.getY(i) * 5)
  }
  const node = renderer !== 'glsl'
  let mat: T.Material
  if (node) {
    const { MeshBasicNodeMaterial } = await import('three/webgpu')
    const { applyDrivingGuide } = await import('./drivingGuide.tsl')
    const nMat = new MeshBasicNodeMaterial({
      color: 0x38d66b,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
    })
    applyDrivingGuide(nMat)
    mat = nMat
  } else {
    const bMat = new T.MeshBasicMaterial({
      color: 0x38d66b,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
    })
    drivingGuide.apply(bMat)
    mat = bMat
  }
  const mesh = new T.Mesh(geo, mat)
  const root = new T.Group()
  root.add(mesh)
  return {
    ...sample(root, undefined, (t) => {
      mesh.position.z = (t * 2) % 1.6
    }),
    needs: node ? ('node' as const) : ('webgl' as const),
  }
}
