import type { WebGLRenderer } from 'three'

/** How often the panel content is refreshed. */
const REFRESH_MS = 250

export type DiagnosticsOptions = {
  /** The element the panel is attached to. */
  container: HTMLElement
  /** The renderer the frame numbers are read from. */
  renderer: WebGLRenderer
  /** Extra rows the game adds under the frame numbers. */
  rows?: () => Array<[string, string]>
  /** Overrides for the panel's inline style. */
  style?: Record<string, string>
}

/** Lays the rows out in two columns, the labels padded to the widest one. */
function renderRows(rows: Array<[string, string]>) {
  const width = rows.reduce((max, [label]) => Math.max(max, label.length), 0)
  return rows
    .map(([label, value]) => `${label.padEnd(width)}  ${value}`)
    .join('\n')
}

/**
 * A small on-screen readout, held open with TAB.
 *
 * The frame rate and the draw counts come from the renderer, so a game only
 * has to hand its renderer over and add the rows that are its own.
 *
 * The panel reads the renderer from its own animation frame callback, which
 * runs after the game's own callback, so the numbers belong to the frame
 * that was just drawn.
 */
export function installDiagnostics(options: DiagnosticsOptions): () => void {
  const panel = document.createElement('div')
  Object.assign(panel.style, {
    position: 'fixed',
    left: '8px',
    bottom: '8px',
    zIndex: '30',
    display: 'none',
    font: '500 11px/1.5 ui-monospace, Menlo, monospace',
    color: '#111',
    background: 'rgba(255, 255, 255, 0.85)',
    padding: '6px 9px',
    borderRadius: '4px',
    pointerEvents: 'none',
    whiteSpace: 'pre',
    ...options.style,
  })
  options.container.appendChild(panel)

  const show = () => {
    panel.style.display = 'block'
  }
  const hide = () => {
    panel.style.display = 'none'
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.code !== 'Tab') return
    event.preventDefault()
    show()
  }
  const onKeyUp = (event: KeyboardEvent) => {
    if (event.code === 'Tab') hide()
  }

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', hide)

  let raf = 0
  let frames = 0
  let fps = 0
  let windowStart = performance.now()

  const loop = () => {
    raf = requestAnimationFrame(loop)
    frames++

    const now = performance.now()
    if (now - windowStart < REFRESH_MS) return
    fps = (frames * 1000) / (now - windowStart)
    frames = 0
    windowStart = now

    if (panel.style.display === 'none') return

    const render = options.renderer.info.render
    const canvas = options.renderer.domElement
    const rows: Array<[string, string]> = [
      ['fps', fps.toFixed(1)],
      ['draws', String(render.calls)],
      ['tris', `${(render.triangles / 1000).toFixed(0)}k`],
      [
        'buffer',
        `${canvas.width}x${canvas.height} @${options.renderer.getPixelRatio()}x`,
      ],
    ]
    if (options.rows) rows.push(...options.rows())
    panel.textContent = renderRows(rows)
  }

  raf = requestAnimationFrame(loop)

  return () => {
    window.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('keyup', onKeyUp)
    window.removeEventListener('blur', hide)
    cancelAnimationFrame(raf)
    panel.remove()
  }
}
