import type { Engine } from './engine'
import * as THREE from 'three'
// ── `onBeforeCompile` SINGLE-SLOT AUDIT (`?obcaudit=1`) ─────────────────────
// `Material.onBeforeCompile` is ONE slot: assigning it over a hook another
// module installed silently drops that injection, so this flag proves which
// modules chain correctly.
export function installAudit() {
  if (new URLSearchParams(location.search).get('obcaudit') !== '1') return
  const KEY = Symbol('formulaOBC')
  // three calls `onBeforeCompile` unconditionally, so the getter must still hand
  // back the prototype's no-op.
  const NOOP = THREE.Material.prototype.onBeforeCompile
  type Hook = THREE.Material['onBeforeCompile']
  type Hooked = THREE.Material & { [KEY]?: { fn?: Hook } }
  Object.defineProperty(THREE.Material.prototype, 'onBeforeCompile', {
    configurable: true,
    get(this: Hooked): Hook {
      return this[KEY]?.fn ?? NOOP
    },
    set(this: Hooked, fn: Hook) {
      const rec = this[KEY]
      if (rec?.fn && fn && !String(fn).includes(String(rec.fn).slice(0, 40))) {
        const chained =
          String(fn).includes('prev') || String(fn).includes('chained')
        ;(chained ? console.info : console.error)(
          `[obcaudit] ${chained ? 'chained' : 'CLOBBERED'} on "${this.name || this.type}" (${this.uuid.slice(0, 8)})\n` +
            `  first: ${String(rec.fn).replace(/\s+/g, ' ').slice(0, 110)}\n` +
            `  then : ${String(fn).replace(/\s+/g, ' ').slice(0, 110)}`,
        )
      }
      Object.defineProperty(this, KEY, {
        value: { fn },
        configurable: true,
        writable: true,
      })
    },
  })
}

/** Query-string overrides for isolating a subsystem while debugging; every
 *  flag is documented at its branch below. `?fx=0` bypasses the whole post
 *  stack, `?ao=0&bloom=0&look=0&smaa=0&dof=0` switches one pass each. */
export function applyDebugFlags(engine: Engine): void {
  const q = new URLSearchParams(location.search)
  if (!q.toString()) return
  const num = (k: string, d: number): number =>
    q.has(k) ? parseFloat(q.get(k) as string) : d
  if (q.get('fx') === '0') {
    for (const name of ['ao', 'dof', 'bloom', 'smaa', 'look', 'preGrade'])
      engine.postfx.enable(name, false)
  }
  for (const name of ['ao', 'dof', 'bloom', 'smaa', 'look', 'preGrade']) {
    if (q.has(name)) engine.postfx.enable(name, q.get(name) !== '0')
  }
  // `?env=<float>` — documented as "IBL intensity", but a no-op for any
  // capture: `weather.update()` calls `lighting.setEnvironmentScale(envScale)`,
  // which recomputes the live value from `baseEnvironmentIntensity` every
  // frame and threw the override away before the first rendered frame. Set
  // the BASE so the flag survives, and keep the live write so a frozen shot
  // updates at once.
  if (q.has('env')) {
    engine.lighting.baseEnvironmentIntensity = num('env', 1)
    engine.lighting.setEnvironmentIntensity(num('env', 1))
  }
  if (q.has('exposure'))
    engine.renderer.toneMappingExposure = num('exposure', 0.95)
  if (q.has('fog') && q.get('fog') === '0') {
    engine.fog = null
    engine.scene.fog = null
  }
  // `?fogk=1.8` — scale the atmospheric extinction without an edit/rebuild
  // cycle. The A/B switch the aerial-perspective curve was measured with; 1
  // is the shipping look.
  if (q.has('fogk')) engine._fogK = num('fogk', 1)
  // `?fogh=420` — sweep the aerosol scale height
  // (`lighting.aerialHeightScale`). Diagnostic only: the shipping value is
  // lighting's.
  if (q.has('fogh')) engine._fogH = num('fogh', 0)
  // `?lod=0` — every car at full detail, no off-frustum culling. The A/B
  // switch the draw-call numbers in the CarLOD header were measured with.
  if (q.get('lod') === '0') engine.lodEnabled = false
  // `?weather=heavyRain` — pins the weather state for the live game AND for
  // every capture shot (see `capture()`), so the wet look can be reviewed.
  if (q.has('weather')) {
    engine._weatherFlag = q.get('weather')
    engine.weather.setState(engine._weatherFlag ?? 'dry', { immediate: true })
  }
  // `?sunover=el,side,skew[,hour]` — override the key-light bearing a capture
  // shot authors through `stageSun`. `-` keeps the authored field.
  if (q.has('sunover')) {
    const f = (q.get('sunover') as string).split(',')
    engine._sunOverride = [0, 1, 2, 3].map((i) =>
      f[i] === undefined || f[i] === '-' ? null : parseFloat(f[i]),
    )
  }
}

export function installDiagnostics(engine: Engine, app: HTMLElement) {
  // Lightweight on-screen diagnostics: hold TAB.
  const dbg = document.createElement('div')
  Object.assign(dbg.style, {
    position: 'absolute',
    left: '8px',
    bottom: '8px',
    zIndex: '20',
    display: 'none',
    font: '500 11px/1.5 ui-monospace, Menlo, monospace',
    color: '#9fe8ff',
    background: 'rgba(5,8,14,.7)',
    padding: '6px 9px',
    borderRadius: '4px',
    pointerEvents: 'none',
    whiteSpace: 'pre',
  })
  app.appendChild(dbg)
  const { signal } = engine.lifetime
  addEventListener(
    'keydown',
    (e) => {
      if (e.code === 'Tab') {
        e.preventDefault()
        dbg.style.display = 'block'
      }
    },
    { signal },
  )
  addEventListener(
    'keyup',
    (e) => {
      if (e.code === 'Tab') dbg.style.display = 'none'
    },
    { signal },
  )
  const timer = setInterval(() => {
    if (dbg.style.display === 'none') return
    const s = engine.stats
    dbg.textContent =
      `fps      ${s.fps.toFixed(1)}\n` +
      `draws    ${s.drawCalls}\n` +
      `tris     ${(s.triangles / 1000).toFixed(0)}k\n` +
      `sim      ${s.simMs.toFixed(2)} ms\n` +
      `render   ${s.renderMs.toFixed(2)} ms\n` +
      `camera   ${engine.rig.mode}`
  }, 250)
  signal.addEventListener(
    'abort',
    () => {
      clearInterval(timer)
      dbg.remove()
    },
    { once: true },
  )
}
