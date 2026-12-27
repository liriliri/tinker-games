import type { Engine } from '../game/game'
export { installObcAudit as installAudit } from 'tinker-share/lib/shaders/obcAudit'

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
