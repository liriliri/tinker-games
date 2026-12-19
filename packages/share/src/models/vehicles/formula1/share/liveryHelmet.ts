/**
 * Helmet paint, number panels and the halo curve.
 */

import { assets } from './assets'
import { loft } from '../../../../lib/three/geometry'
import { makeCanvas, type Canvas2D } from '../../../../textures/share/canvas'
import { ctx2d } from './liveryPainter'
import type { Driver, Team } from './types'
import * as THREE from 'three'

/**
 * Helmets are the one part of an F1 car that is NOT team-liveried, and getting
 * that wrong is very visible: a helmet painted in the team secondary (near-black
 * for most of this grid) disappears into the cockpit shadow and the car reads as
 * driverless.
 *
 * The texture is authored for the `THREE.SphereGeometry` own unwrap:
 * u = phi / 2pi (0 and 1 meet at the BACK of the helmet), v = 1 - theta/pi
 * (1 = crown, 0 = chin). The visor aperture sits at u 0.25..0.75, v 0.25..0.66 —
 * the same window `chassis.buildVisor()` cuts the glass from. The bottom
 * `HELMET_UV_SPARE` of the texture is reserved for parts whose UVs get remapped
 * into it (the aero fin and the chin bar).
 */
export const HELMET_UV_SPARE = 0.06

/** Eight plausible personal helmet colourways, chosen by driver number. */
const HELMET_BASES: readonly (readonly [string, string])[] = [
  ['#f2f4f7', '#101319'],
  ['#0b1d4d', '#f2c200'],
  ['#c81432', '#f2f4f7'],
  ['#f5f5f5', '#0aa3ff'],
  ['#111318', '#e8232a'],
  ['#0e6b4f', '#f5e400'],
  ['#e85d00', '#111318'],
  ['#5a2a8f', '#f2f4f7'],
]

function helmetTexture(
  team: Team,
  driver?: Driver,
): THREE.CanvasTexture<Canvas2D> {
  const key = `livery/helmet/${team.id}/${driver?.number ?? 0}`
  return assets.texture(key, () => {
    const W = 1024,
      H = 512
    const canvas = makeCanvas(W, H)
    const ctx = ctx2d(canvas)
    const n = driver?.number ?? 0
    const [base, second] = HELMET_BASES[n % HELMET_BASES.length]
    const X = (u: number): number => u * W,
      Y = (v: number): number => (1 - v) * H // v = 1 is the crown

    ctx.fillStyle = base
    ctx.fillRect(0, 0, W, H)

    // Crown banding. The band between v = 0.80 and v = 0.90 is the ONLY part of
    // the helmet a head-on camera sees over the halo hoop, so it carries the
    // high-contrast colour; a dark cap all the way down puts black on black.
    ctx.fillStyle = second
    ctx.fillRect(0, 0, W, Y(0.885))
    ctx.fillStyle = team.accent
    ctx.fillRect(0, Y(0.885), W, Y(0.8) - Y(0.885))
    ctx.fillStyle = base
    ctx.fillRect(0, Y(0.8), W, Y(0.775) - Y(0.8))

    // Chevrons over the temples, one pair either side of the aperture.
    for (const c of [0.13, 0.87]) {
      ctx.fillStyle = team.accent
      ctx.beginPath()
      ctx.moveTo(X(c - 0.085), Y(0.79))
      ctx.lineTo(X(c + 0.085), Y(0.79))
      ctx.lineTo(X(c + 0.028), Y(0.33))
      ctx.lineTo(X(c - 0.028), Y(0.33))
      ctx.closePath()
      ctx.fill()
    }

    // Visor aperture surround: matte black with a gasket highlight.
    ctx.fillStyle = '#0a0c10'
    ctx.beginPath()
    ctx.roundRect(X(0.235), Y(0.665), X(0.53), Y(0.235) - Y(0.665), 26)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255,255,255,0.16)'
    ctx.lineWidth = 4
    ctx.stroke()

    // Visor band painted UNDER the glass mesh (u 0.34..0.66, v 0.40..0.59), so
    // the eye slot still reads as a tinted visor even where the tiny glass patch
    // does not cover it, and so the tear-off tabs have something to sit on.
    const vg = ctx.createLinearGradient(0, Y(0.6), 0, Y(0.38))
    vg.addColorStop(0, '#182a3c')
    vg.addColorStop(0.55, '#0d1620')
    vg.addColorStop(1, '#060a10')
    ctx.fillStyle = vg
    ctx.beginPath()
    ctx.roundRect(X(0.325), Y(0.605), X(0.35), Y(0.375) - Y(0.605), 16)
    ctx.fill()
    // Two tear-off tabs on the driver's left.
    ctx.fillStyle = 'rgba(240,244,248,0.55)'
    for (const t of [0.345, 0.362])
      ctx.fillRect(X(t), Y(0.6), X(0.008), Y(0.39) - Y(0.6))

    // Chin bar, with the driver code across it.
    ctx.fillStyle = second
    ctx.fillRect(X(0.25), Y(0.235), X(0.5), Y(0.115) - Y(0.235))
    ctx.fillStyle = base
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.letterSpacing = `${H * 0.012}px`
    ctx.font = `900 ${H * 0.052}px "Helvetica Neue", Helvetica, Arial, sans-serif`
    ctx.fillText(driver?.code ?? team.short, X(0.5), (Y(0.235) + Y(0.115)) / 2)

    // Number on the crown — the halo camera looks straight down at this.
    ctx.fillStyle = base
    ctx.font = `900 ${H * 0.075}px "Helvetica Neue", Helvetica, Arial, sans-serif`
    ctx.fillText(String(n), X(0.5), Y(0.952))

    // Flat strip reserved for the fin / chin-bar UV remap.
    ctx.fillStyle = second
    ctx.fillRect(0, Y(HELMET_UV_SPARE), W, H - Y(HELMET_UV_SPARE))

    const tex = new THREE.CanvasTexture<Canvas2D>(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.wrapS = THREE.RepeatWrapping
    tex.wrapT = THREE.ClampToEdgeWrapping
    tex.anisotropy = 16
    tex.minFilter = THREE.LinearMipmapLinearFilter
    tex.needsUpdate = true
    return tex
  })
}

/**
 * Per-driver helmet material. A helmet is the glossiest object on the car and
 * the only part of the driver a camera ever resolves, so it gets a full
 * clearcoat lobe over a solid base.
 */
export function createHelmetMaterial(
  team: Team,
  driver?: Driver,
): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    map: helmetTexture(team, driver),
    roughness: 0.34,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.055,
    // 1.0, not 1.1, because 1.1 would be a lie: nothing on the car binds its own
    // `envMap`, so three overwrites `envMapIntensity` with
    // `scene.environmentIntensity` before every draw (see `envResponse` in
    // car/materials.js, which patches around it). A helmet wants unity anyway.
    envMapIntensity: 1.0,
  })
}

/**
 * The mandatory rear-wing endplate number panel: white block, black number,
 * driver code underneath. Returned as a straight sRGB CanvasTexture.
 */
export function numberPanelTexture(
  team: Team,
  driver?: Driver,
): THREE.CanvasTexture<Canvas2D> {
  return assets.texture(
    `livery/panel/${team.id}/${driver?.number ?? 0}`,
    () => {
      const W = 256,
        H = 256
      const canvas = makeCanvas(W, H)
      const ctx = ctx2d(canvas)
      ctx.fillStyle = '#f4f6f8'
      ctx.fillRect(0, 0, W, H)
      ctx.fillStyle = team.accent
      ctx.fillRect(0, H * 0.8, W, H * 0.2)
      ctx.fillStyle = '#0d0f13'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = `900 ${H * 0.62}px "Helvetica Neue", Helvetica, Arial, sans-serif`
      ctx.fillText(
        String(driver?.number ?? team.drivers[0].number),
        W / 2,
        H * 0.4,
      )
      ctx.font = `800 ${H * 0.13}px "Helvetica Neue", Helvetica, Arial, sans-serif`
      ctx.letterSpacing = `${H * 0.02}px`
      ctx.fillStyle = '#0d0f13'
      ctx.fillText(driver?.code ?? team.short, W / 2, H * 0.9)
      const tex = new THREE.CanvasTexture<Canvas2D>(canvas)
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = 16
      tex.needsUpdate = true
      return tex
    },
  )
}

/**
 * The halo hoop centreline. **This list is the same spline as
 * `chassis.HALO_SPINE`** — the coloured tip is a sleeve that slides over the
 * hoop, so if the two disagree you get two visibly separate arcs floating
 * inside each other. chassis.js cannot be imported here, so the numbers are
 * duplicated and asserted by eye in the `cockpit` capture.
 */
const HALO_SPINE: THREE.Vector3[] = [
  new THREE.Vector3(-0.352, 0.512, 0.216),
  new THREE.Vector3(-0.378, 0.606, -0.13),
  new THREE.Vector3(-0.32, 0.694, -0.47),
  new THREE.Vector3(-0.16, 0.742, -0.69),
  new THREE.Vector3(0.0, 0.752, -0.752),
  new THREE.Vector3(0.16, 0.742, -0.69),
  new THREE.Vector3(0.32, 0.694, -0.47),
  new THREE.Vector3(0.378, 0.606, -0.13),
  new THREE.Vector3(0.352, 0.512, 0.216),
]

/**
 * Halo cross-section, in (across, vertical) metres.
 *
 * A real halo is a DEEP teardrop: ~30 mm across but 90-100 mm front-to-back.
 * The old 34 x 60 mm was a blade — head-on the hoop nearly vanished and a
 * 700 px span carried no shading gradient.
 *
 * 94 mm total, split 50 up / 44 down: the hoop crown is y = 0.752 and the
 * helmet crown 0.839, so every millimetre added to the UPPER half eats the
 * driver head. The taper thins the upper trailing edge in the ACROSS axis
 * only — a hard bright edge along the top, a long dark flank under it.
 */
export function haloProfile(n: number, grow = 0): THREE.Vector2[] {
  const pts: THREE.Vector2[] = []
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2
    const ca = Math.cos(a),
      sa = Math.sin(a)
    const taper = 1 - 0.58 * Math.max(0, sa) // thin the upper trailing edge
    pts.push(
      new THREE.Vector2(
        ca * (0.017 * taper + grow),
        sa * (sa > 0 ? 0.05 + grow : 0.044 + grow),
      ),
    )
  }
  return pts
}

/** What `sweepUpLocked` hands back. */
interface SweepResult {
  geometry: THREE.BufferGeometry
  sections: THREE.Vector3[][]
}

/**
 * Sweep a closed 2-D profile along a curve using an UP-LOCKED frame
 * (normal = up x tangent) rather than Frenet frames. Frenet normals rotate with
 * the curve torsion, which twists a halo section by tens of degrees between the
 * front arc and the rear mounts; an up-locked frame keeps the teardrop deep axis
 * vertical everywhere, which is how the part is actually made.
 */
export function sweepUpLocked(
  curve: THREE.Curve<THREE.Vector3>,
  profile: readonly THREE.Vector2[],
  segments: number,
): SweepResult {
  const up = new THREE.Vector3(0, 1, 0)
  const T = new THREE.Vector3(),
    N = new THREE.Vector3(),
    B = new THREE.Vector3()
  const sections: THREE.Vector3[][] = []
  for (let i = 0; i <= segments; i++) {
    const t = i / segments
    const p = curve.getPointAt(t)
    curve.getTangentAt(t, T)
    N.crossVectors(up, T).normalize()
    B.crossVectors(T, N).normalize()
    sections.push(
      profile.map(
        (q) =>
          new THREE.Vector3(
            p.x + N.x * q.x + B.x * q.y,
            p.y + N.y * q.x + B.y * q.y,
            p.z + N.z * q.x + B.z * q.y,
          ),
      ),
    )
  }
  const g = loft(sections, { closed: true, caps: true })
  g.computeVertexNormals()
  return { geometry: g, sections }
}

/** The halo spline as a curve — shared by the hoop and the coloured tip. */
export function haloCurve(): THREE.CatmullRomCurve3 {
  return new THREE.CatmullRomCurve3(HALO_SPINE, false, 'catmullrom', 0.5)
}
