import * as T from 'three'
import { makeRng } from '../lib/textures/noise'
import type { ShaderPreviewRenderer } from '../shaders/types'
import type { Preview } from './shaders'

export interface ShaderPreviewContext {
  environment: () => T.Texture
  renderer: ShaderPreviewRenderer
}

export interface ShaderPreviewModule {
  default: (ctx: ShaderPreviewContext) => Preview | Promise<Preview>
}

export const uniform = <T>(value: T) => ({ value })

export function white() {
  const mask = new T.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
  mask.needsUpdate = true
  return mask
}

export function sample(
  root: T.Object3D,
  release?: () => void,
  animate?: (time: number) => void,
): Preview {
  let time = 0
  animate?.(time)
  return {
    root,
    anchors: {},
    animations: {},
    update: animate ? (dt) => animate((time += dt)) : undefined,
    dispose() {
      root.traverse((node) => {
        if (node instanceof T.Mesh) {
          node.geometry.dispose()
          node.material.dispose()
        }
      })
      release?.()
    },
  }
}

export function createSoftNoiseTexture(size = 128, seed = 42): T.DataTexture {
  const rng = makeRng(seed)
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    const ny = (y + 0.5) / size - 0.5
    for (let x = 0; x < size; x++) {
      const nx = (x + 0.5) / size - 0.5
      const r = Math.hypot(nx, ny) * 2
      const disc = Math.max(0, 1 - r * r)
      const n = 0.5 + 0.5 * Math.sin(nx * 14 + rng() * 0.4) * Math.cos(ny * 14)
      const i = (y * size + x) * 4
      data[i] = Math.round((0.55 * n + 0.45 * rng()) * 255)
      data[i + 1] = Math.round(disc * 255)
      data[i + 2] = Math.round(rng() * 255)
      data[i + 3] = Math.round(disc * disc * 255)
    }
  }
  const tex = new T.DataTexture(data, size, size)
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.needsUpdate = true
  return tex
}

export function shaderMaterial(shader: {
  vertexShader: string
  fragmentShader: string
}) {
  return new T.ShaderMaterial({
    vertexShader: shader.vertexShader,
    fragmentShader: shader.fragmentShader,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
  })
}
