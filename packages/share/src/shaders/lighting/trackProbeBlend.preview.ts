import * as T from 'three'
import { trackProbeBlend } from './trackProbeBlend'
import {
  sample,
  uniform,
  type ShaderPreviewContext,
} from '../../preview/shaderHelpers'

function gradientProbe(top: T.Color, bottom: T.Color, size = 64) {
  const data = new Uint8Array(size * size * 4)
  const col = new T.Color()
  for (let y = 0; y < size; y++) {
    const f = y / (size - 1)
    col.copy(bottom).lerp(top, f)
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      data[i] = Math.round(col.r * 255)
      data[i + 1] = Math.round(col.g * 255)
      data[i + 2] = Math.round(col.b * 255)
      data[i + 3] = 255
    }
  }
  const tex = new T.DataTexture(data, size, size)
  tex.needsUpdate = true
  return tex
}

export default async function preview({ renderer }: ShaderPreviewContext) {
  const probeA = gradientProbe(
    new T.Color(0.28, 0.56, 0.96),
    new T.Color(0.25, 0.24, 0.22),
  )
  const probeB = gradientProbe(
    new T.Color(0.95, 0.55, 0.24),
    new T.Color(0.2, 0.14, 0.12),
  )
  const uniforms = {
    uProbeA: uniform(probeA),
    uProbeB: uniform(probeB),
    uMix: uniform(0.5),
    uGain: uniform(1.0),
  }
  const node = renderer !== 'glsl'
  let mat: T.Material
  if (node) {
    const { createTrackProbeBlendMaterial } =
      await import('./trackProbeBlend.tsl')
    const nMat = createTrackProbeBlendMaterial(uniforms, false)
    nMat.side = T.DoubleSide
    mat = nMat
  } else {
    mat = new T.ShaderMaterial({
      vertexShader:
        'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: trackProbeBlend.fragmentShader,
      uniforms,
      side: T.DoubleSide,
    })
  }
  const root = new T.Group()
  root.add(new T.Mesh(new T.PlaneGeometry(3, 1.6), mat))
  return {
    ...sample(
      root,
      () => {
        probeA.dispose()
        probeB.dispose()
      },
      (t) => {
        uniforms.uMix.value = 0.5 + 0.5 * Math.sin(t * 1.2)
      },
    ),
    needs: node ? ('node' as const) : ('webgl' as const),
  }
}
