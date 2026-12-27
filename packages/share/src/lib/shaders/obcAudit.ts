import * as THREE from 'three'

/**
 * `Material.onBeforeCompile` is a single slot: overwriting another module's hook
 * silently drops it. Enable with `?obcaudit=1` to report which modules chain properly.
 */
export function installObcAudit(): void {
  if (new URLSearchParams(location.search).get('obcaudit') !== '1') return
  const KEY = Symbol('obcAudit')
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
