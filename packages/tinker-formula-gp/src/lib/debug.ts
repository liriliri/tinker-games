import type { Engine } from '../game/game'
import * as THREE from 'three'
// `Material.onBeforeCompile` is one slot: overwriting another module's hook
// silently drops it, so `?obcaudit=1` reports which modules chain correctly.
export function installAudit() {
  if (new URLSearchParams(location.search).get('obcaudit') !== '1') return
  const KEY = Symbol('formulaOBC')
  // three calls `onBeforeCompile` unconditionally, so the getter must still
  // hand back the prototype's no-op.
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

/** The post-processing passes the `?fx` and per-pass flags switch. */
const POST_PASSES = ['ao', 'dof', 'bloom', 'smaa', 'look', 'preGrade'] as const

/** Debug query-string overrides for isolating subsystems; `?fx=0` bypasses the whole post stack. */
export function applyDebugFlags(engine: Engine): void {
  const q = new URLSearchParams(location.search)
  if (!q.toString()) return
  const num = (k: string): number => parseFloat(q.get(k)!)
  if (q.get('fx') === '0') {
    for (const name of POST_PASSES) engine.postfx.enable(name, false)
  }
  for (const name of POST_PASSES) {
    if (q.has(name)) engine.postfx.enable(name, q.get(name) !== '0')
  }
  // `?env=<float>` — the IBL intensity.
  if (q.has('env')) {
    engine.lighting.setEnvironmentIntensity(num('env'))
  }
  if (q.has('fog') && q.get('fog') === '0') {
    engine.fog = null
    engine.scene.fog = null
  }
  // `?fogk` scales atmospheric extinction without a rebuild; 1 is the shipping aerial-perspective look.
  if (q.has('fogk')) engine._fogK = num('fogk')
  // `?fogh` overrides aerosol scale height (`lighting.aerialHeightScale`); diagnostic only, shipping uses lighting's value.
  if (q.has('fogh')) engine._fogH = num('fogh')
  // `?lod=0` forces full detail and disables off-frustum culling for draw-call isolation.
  if (q.get('lod') === '0') engine.lodEnabled = false
}
