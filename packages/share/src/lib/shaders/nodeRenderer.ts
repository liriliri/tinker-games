import type * as THREE from 'three'
import type { WebGPURenderer } from 'three/webgpu'

/**
 * True for a renderer that compiles TSL node materials: WebGPURenderer, on
 * either its WebGPU backend or its WebGL 2 fallback. WebGLRenderer cannot.
 */
export function isNodeRenderer(
  renderer: THREE.WebGLRenderer | WebGPURenderer,
): renderer is WebGPURenderer {
  return 'backend' in renderer
}
