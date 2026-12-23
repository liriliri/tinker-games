import type { Engine } from '../game/game'
import * as THREE from 'three'
// `Material.onBeforeCompile` is ONE slot: assigning it over a hook another
// module installed silently drops that injection, so `?obcaudit=1` proves which
// modules chain correctly.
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

/** Query-string overrides for isolating a subsystem while debugging; every flag is documented at its branch below. `?fx=0` bypasses the whole post stack, `?ao=0&bloom=0&look=0&smaa=0&dof=0` switches one pass each. */
export function applyDebugFlags(engine: Engine): void {
  const q = new URLSearchParams(location.search)
  if (!q.toString()) return
  const num = (k: string, d: number): number =>
    q.has(k) ? parseFloat(q.get(k) as string) : d
  if (q.get('fx') === '0') {
    for (const name of POST_PASSES) engine.postfx.enable(name, false)
  }
  for (const name of POST_PASSES) {
    if (q.has(name)) engine.postfx.enable(name, q.get(name) !== '0')
  }
  // `?env=<float>` — the IBL intensity.
  if (q.has('env')) {
    const env = num('env', 1)
    engine.lighting.baseEnvironmentIntensity = env
    engine.lighting.setEnvironmentIntensity(env)
  }
  if (q.has('exposure'))
    engine.renderer.toneMappingExposure = num('exposure', 0.95)
  if (q.has('fog') && q.get('fog') === '0') {
    engine.fog = null
    engine.scene.fog = null
  }
  // `?fogk=1.8` — scale the atmospheric extinction without an edit/rebuild
  // cycle. The A/B switch the aerial-perspective curve was measured with; 1 is
  // the shipping look.
  if (q.has('fogk')) engine._fogK = num('fogk', 1)
  // `?fogh=420` — sweep the aerosol scale height
  // (`lighting.aerialHeightScale`). Diagnostic only: the shipping value is
  // lighting's.
  if (q.has('fogh')) engine._fogH = num('fogh', 0)
  // `?lod=0` — every car at full detail, no off-frustum culling. The A/B switch
  // the draw-call numbers in the CarLOD header were measured with.
  if (q.get('lod') === '0') engine.lodEnabled = false
}
