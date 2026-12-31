import * as T from 'three'
import type { WebGPURenderer } from 'three/webgpu'
import type { SurfaceKind } from './surfaces'

/** Either renderer the viewer can drive. */
export type PreviewRenderer = T.WebGLRenderer | WebGPURenderer

type GpuNavigator = {
  requestAdapter(): Promise<unknown>
}

/** Whether this browser hands out a WebGPU adapter. */
export async function supportsWebGPU(): Promise<boolean> {
  const gpu = (navigator as Navigator & { gpu?: GpuNavigator }).gpu
  if (!gpu) return false
  return !!(await gpu.requestAdapter().catch(() => null))
}

export async function createPreviewRenderer(
  canvas: HTMLCanvasElement,
  kind: SurfaceKind,
): Promise<PreviewRenderer> {
  const options = { canvas, antialias: true, alpha: true }
  if (kind === 'webgl') return new T.WebGLRenderer(options)
  const { WebGPURenderer } = await import('three/webgpu')
  const renderer = new WebGPURenderer({
    ...options,
    forceWebGL: kind === 'webgl2',
  })
  await renderer.init()
  return renderer
}

/**
 * Which renderer an asset needs: a node material only runs on
 * `WebGPURenderer`, while `ShaderMaterial` and `onBeforeCompile` patches only
 * run on `WebGLRenderer`. Plain three materials work on both, and mixed
 * content has no renderer at all.
 */
export function classifyMaterials(root: T.Object3D): 'node' | 'webgl' {
  let node = false
  let glsl = false
  root.traverse((object) => {
    const material = (object as T.Mesh).material
    if (!material) return
    for (const one of Array.isArray(material) ? material : [material]) {
      if ((one as { isNodeMaterial?: boolean }).isNodeMaterial) node = true
      else if (
        (one as T.ShaderMaterial).isShaderMaterial ||
        Object.prototype.hasOwnProperty.call(one, 'onBeforeCompile')
      )
        glsl = true
    }
  })
  if (node && glsl)
    throw new Error(
      'This asset mixes TSL and GLSL materials, so no single renderer can draw it.',
    )
  return node ? 'node' : 'webgl'
}

export { isNodeRenderer } from '../lib/shaders/nodeRenderer'
