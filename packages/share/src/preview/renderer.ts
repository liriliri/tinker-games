import { WebGPURenderer } from 'three/webgpu'
import type { SurfaceKind } from './surfaces'

/** Renderer driven by the viewer (WebGPU backend or WebGL 2 fallback). */
export type PreviewRenderer = WebGPURenderer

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
  const renderer = new WebGPURenderer({
    canvas,
    antialias: true,
    alpha: true,
    forceWebGL: kind === 'webgl2',
  })
  await renderer.init()
  return renderer
}
