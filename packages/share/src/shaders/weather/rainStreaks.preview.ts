import * as T from 'three'
import { makeRng } from '../../lib/textures/noise'
import { rainStreaks } from './rainStreaks'
import {
  sample,
  shaderMaterial,
  uniform,
  type ShaderPreviewContext,
} from '../../preview/shaderHelpers'

export default async function preview({ renderer }: ShaderPreviewContext) {
  const nearCount = 220
  const farCount = 480
  const total = nearCount + farCount
  const base = new T.PlaneGeometry(1, 1)
  const geo = new T.InstancedBufferGeometry()
  geo.index = base.index
  geo.setAttribute('position', base.attributes.position)
  base.dispose()
  const rng = makeRng(909)
  const seeds = new Float32Array(total * 4)
  for (let i = 0; i < total; i++) {
    seeds[i * 4] = rng()
    seeds[i * 4 + 1] = rng()
    seeds[i * 4 + 2] = rng()
    seeds[i * 4 + 3] = 0.25 + rng() * 0.75
  }
  geo.setAttribute('aSeed', new T.InstancedBufferAttribute(seeds, 4))
  geo.instanceCount = total
  const uniforms = {
    uCentre: uniform(new T.Vector3(0, 1, 0)),
    uDrift: uniform(new T.Vector3()),
    uWind: uniform(new T.Vector3(1.4, 0, -0.5)),
    uEyeSpeed: uniform(new T.Vector3(0, 0, 18)),
    uPixel: uniform(new T.Vector2(1280, 720)),
    uGroundY: uniform(-1.5),
    uDensity: uniform(1.0),
  }
  const node = renderer !== 'glsl'
  let mat: T.Material
  if (node) {
    const { createRainStreaksMaterial } = await import('./rainStreaks.tsl')
    const nMat = createRainStreaksMaterial(uniforms, nearCount)
    nMat.side = T.DoubleSide
    mat = nMat
  } else {
    const sMat = shaderMaterial(rainStreaks)
    sMat.defines = { RAIN_NEAR_COUNT: nearCount }
    sMat.uniforms = uniforms
    mat = sMat
  }
  const mesh = new T.Mesh(geo, mat)
  mesh.frustumCulled = false
  const root = new T.Group()
  root.add(mesh)
  return {
    ...sample(root, undefined, (t) => {
      uniforms.uDrift.value.set(1.4 * t, -t, -0.5 * t)
    }),
    needs: node ? ('node' as const) : ('webgl' as const),
  }
}
