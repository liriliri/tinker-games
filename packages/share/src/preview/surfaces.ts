import { createPreviewRenderer, type PreviewRenderer } from './renderer'

/** Which WebGPURenderer backend draws an asset. */
export type SurfaceKind = 'webgpu' | 'webgl2'

interface Surface {
  kind: SurfaceKind
  canvas: HTMLCanvasElement
  renderer: PreviewRenderer
}

/**
 * One canvas and renderer per kind, created on first use. A canvas keeps the
 * context it was created with, so the renderers cannot share one: showing a
 * surface swaps its canvas into the viewer.
 */
export function createSurfaces(host: HTMLElement, onRestore: () => void) {
  const surfaces = new Map<SurfaceKind, Promise<Surface>>()
  let shown: Surface | undefined

  async function create(kind: SurfaceKind): Promise<Surface> {
    const canvas = document.createElement('canvas')
    canvas.setAttribute('aria-label', '3D preview')
    canvas.addEventListener('webglcontextrestored', onRestore)
    const renderer = await createPreviewRenderer(canvas, kind)
    return { kind, canvas, renderer }
  }

  // Thumbnails and the selection can request the same backend during init.
  function get(kind: SurfaceKind) {
    const pending = surfaces.get(kind)
    if (pending) return pending
    const surface = create(kind).catch((error) => {
      surfaces.delete(kind)
      throw error
    })
    surfaces.set(kind, surface)
    return surface
  }

  function resize(surface: Surface) {
    surface.renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    surface.renderer.setSize(
      surface.canvas.clientWidth,
      surface.canvas.clientHeight,
      false,
    )
  }

  function show(surface: Surface) {
    if (shown === surface) return
    host.replaceChildren(surface.canvas)
    shown = surface
    resize(surface)
  }

  return {
    get,
    show,
    resize,
    get current() {
      return shown
    },
  }
}
