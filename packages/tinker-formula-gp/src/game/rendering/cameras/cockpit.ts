import { surfaceOptions } from '../textures/surfaceOptions'
/** Cockpit interior — wheel, dash, mirrors and the visor aperture. */
import * as THREE from 'three'
import { clamp } from 'tinker-share/lib/math'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { carbonFibre } from 'tinker-share/textures/materials/carbonFibre'
import {
  mapsToMaterial,
  cloneMaps,
  setRepeat,
} from 'tinker-share/lib/textures/surface'
import { mergeGeometries } from 'tinker-share/lib/models/geometry'
import type { CameraTelemetry, FollowTarget } from './types'

const _cv = new THREE.Vector3()

const _cq = new THREE.Quaternion()

const _mirrorEuler = new THREE.Euler()

const LED_COUNT = 15

const MIRROR_X = 0.345,
  MIRROR_Y = 0.658,
  MIRROR_Z = -0.815
const MIRROR_YAW = 0.55

// One rearward pass fills both mirror windows because reflecting the eye off
// glass cheated 23 cm inboard would aim 33 deg the wrong side of straight back;
// each glass UV picks its half and flips it. The 288 x 112 target covers 2% of
// a 1080p frame, updates every other frame, and stays HalfFloat/NoColorSpace on
// the single emissive exposure path.
const MIRROR_RT_W = 288,
  MIRROR_RT_H = 112
const MIRROR_FOV = 33.3 // vertical deg; horizontal half-angle 37.6 deg
// Real convex-mirror reflectance is 0.85-1.0 of scene radiance in the sky band
// and 0.08-0.10 on tarmac; 0.64 reads as a lit mirror (~72 sRGB).
const MIRROR_GAIN = 0.64
/** Car-local mount: just clear of the tail, so no bodywork blocks the lens. */
const MIRROR_CAM = new THREE.Vector3(0, 0.94, 3.05)
const MIRROR_CAM_PITCH = -0.06 // rad; puts the horizon at ~0.44 of the glass

interface CockpitMaterials {
  carbon: THREE.MeshStandardMaterial
  mirror: THREE.MeshStandardMaterial
  visor: THREE.MeshBasicMaterial
}

export class CockpitInterior {
  group: THREE.Group
  mats: CockpitMaterials
  mirrorTex: THREE.CanvasTexture
  /** Live switch for the mirror pass, used for A/B and low-spec fallback. */
  mirror: boolean
  mirrorRT: THREE.WebGLRenderTarget | null | undefined
  mirrorCam: THREE.PerspectiveCamera | null
  _mirrorTick: number
  _mirrorHide: THREE.Object3D[] | null
  ledCanvas: HTMLCanvasElement
  ledTex: THREE.CanvasTexture
  screenCanvas: HTMLCanvasElement
  screenTex: THREE.CanvasTexture
  visorTex: THREE.CanvasTexture
  visorLidTex: THREE.CanvasTexture
  private driver: FollowTarget['driver']
  mirrorGlass: THREE.Mesh
  visor: THREE.Mesh
  _ledLit: number
  _screenKey: string
  _screenT: number

  constructor() {
    this.group = new THREE.Group()
    this.group.name = 'CockpitInterior'
    this.group.matrixAutoUpdate = false

    // --- materials ---
    // Weave tiles at 0.25 m while parts are 2–18 cm, so repeat stays just above
    // 1; `aoMap` is dropped because three samples it from `uv1`.
    const weave = setRepeat(
      cloneMaps(carbonFibre.create(surfaceOptions.cockpitWeave)),
      2.2,
      2.2,
    )
    const wm = mapsToMaterial(weave, { roughness: 0.46, metalness: 0.12 })
    wm.aoMap = null
    this.mats = {} as CockpitMaterials
    this.mats.carbon = new THREE.MeshStandardMaterial({
      ...wm,
      color: 0x8b8d93,
    })
    // Mirror glass is emissive, not albedo: pure metal reflecting
    // `scene.environment` returns the sky-only IBL's darkest band below the
    // horizon, and as a `map` sunlight washes it white.
    this.mirrorTex = _canvasTexture(_mirrorCanvas(MIRROR_RT_W, MIRROR_RT_H))
    this.mats.mirror = new THREE.MeshStandardMaterial({
      color: 0x05070b,
      roughness: 0.14,
      metalness: 0.0,
      envMapIntensity: 0.7,
      // 0.82 puts the sky band at ~160 sRGB against a real sky of ~205, the
      // ratio a wing mirror returns.
      emissive: 0xffffff,
      emissiveMap: this.mirrorTex,
      emissiveIntensity: 0.82,
    })
    this.mirror = true
    this.mirrorRT = undefined // undefined = not tried yet, null = no renderer
    this.mirrorCam = null
    this._mirrorTick = 0
    this._mirrorHide = null

    this.ledCanvas = _canvas(256, 16)
    this.ledTex = _canvasTexture(this.ledCanvas)
    this.screenCanvas = _canvas(336, 200)
    this.screenTex = _canvasTexture(this.screenCanvas)
    // three reads `alphaMap` from the GREEN channel, so the mask is painted
    // into RGB and kept linear.
    this.visorTex = _canvasTexture(_visorCanvas(256))
    this.visorTex.colorSpace = THREE.NoColorSpace
    // The helmet interior needs a lit gradient: a flat dark aperture reads as a
    // dead slab, while the lower lip catches the same skylight as the road.
    this.visorLidTex = _canvasTexture(_visorLidCanvas(128))
    this.mats.visor = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: this.visorLidTex,
      transparent: true,
      alphaMap: this.visorTex,
      depthWrite: false,
      side: THREE.FrontSide,
    })

    // --- mirrors ---
    this.group.add(
      new THREE.Mesh(this._mirrorShellGeometry(), this.mats.carbon),
    )
    this.mirrorGlass = new THREE.Mesh(
      this._mirrorGlassGeometry(),
      this.mats.mirror,
    )
    this.group.add(this.mirrorGlass)

    // --- visor / helmet aperture ---
    // Eye-fixed, not car-fixed: it must ride the head-lag spring and the shake
    // with the lens, not with the tub.
    this.visor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.mats.visor)
    this.visor.name = 'CockpitVisor'
    this.visor.frustumCulled = false
    // Draw after particles (20) and rain (30) so nothing overlays the shell.
    this.visor.renderOrder = 60
    this.visor.matrixAutoUpdate = false

    for (const o of [this.group, this.visor]) {
      o.traverse((n) => {
        if (!(n instanceof THREE.Mesh)) return
        n.castShadow = false
        n.receiveShadow = n !== this.visor
        n.frustumCulled = false
      })
    }
    this.group.visible = false
    this.visor.visible = false
    this._ledLit = -1
    this._screenKey = ''
    this._screenT = 0
  }

  // Mirror stalks run under the glass, never across it: an arm to the housing
  // centre sits 20 cm nearer the eye.
  _mirrorShellGeometry(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = []
    for (const side of [-1, 1]) {
      const a = new THREE.Vector3(side * 0.262, 0.512, -0.5)
      const b = new THREE.Vector3(
        side * (MIRROR_X - 0.024),
        MIRROR_Y - 0.03,
        MIRROR_Z + 0.008,
      )
      const len = a.distanceTo(b)
      const stalk = new THREE.BoxGeometry(0.014, 0.022, len)
      const q = new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 0, 1),
        _cv.copy(b).sub(a).normalize(),
      )
      stalk.applyQuaternion(q)
      stalk.translate((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, (a.z + b.z) * 0.5)
      parts.push(stalk)
      // Housing is a thin bezel, not a block: its thickness must not exceed the
      // glass width.
      const shell = new THREE.BoxGeometry(0.086, 0.068, 0.018)
      shell.rotateY(-side * MIRROR_YAW)
      shell.translate(
        side * MIRROR_X + side * Math.sin(MIRROR_YAW) * 0.006,
        MIRROR_Y,
        MIRROR_Z - Math.cos(MIRROR_YAW) * 0.006,
      )
      parts.push(shell)
    }
    return mergeGeometries(parts)
  }

  // `chassis.buildMirrorGlass()` rotates its plane by PI, so the cockpit would
  // see its back; this glass faces the driver with its normal yawed
  // `MIRROR_YAW` inboard of straight back.
  _mirrorGlassGeometry(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = []
    for (const side of [-1, 1]) {
      const g = new THREE.PlaneGeometry(0.074, 0.058)
      // A rearward camera's right is the car's left, so its right half
      // (u 0.5..1) shows the back-left world. Each glass picks its window and
      // flips it: left u' = 1 - u/2, right u' = 0.5 - u/2.
      const uv = g.attributes.uv
      const base = side < 0 ? 1.0 : 0.5
      for (let i = 0; i < uv.count; i++) uv.setX(i, base - uv.getX(i) * 0.5)
      uv.needsUpdate = true
      g.rotateY(-side * MIRROR_YAW)
      // Glass sits 8 mm proud along its normal, clearing the bezel face by
      // 5 mm without reading as a slab.
      g.translate(
        MIRROR_X * side - side * Math.sin(MIRROR_YAW) * 0.008,
        MIRROR_Y,
        MIRROR_Z + Math.cos(MIRROR_YAW) * 0.008,
      )
      parts.push(g)
    }
    return mergeGeometries(parts)
  }

  // Build lazily once a renderer exists; if none, cache null and keep the
  // painted fallback.
  _ensureMirrorRT(): THREE.WebGLRenderTarget | null {
    if (this.mirrorRT !== undefined) return this.mirrorRT
    const r = assets.renderer
    if (!r) {
      this.mirrorRT = null
      return null
    }
    const rt = new THREE.WebGLRenderTarget(MIRROR_RT_W, MIRROR_RT_H, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
      depthBuffer: true,
    })
    // Keep the target scene-linear, not sRGB: it is radiance for the single
    // downstream tonemap, not an authored image.
    rt.texture.colorSpace = THREE.NoColorSpace
    rt.texture.wrapS = rt.texture.wrapT = THREE.ClampToEdgeWrapping
    this.mirrorRT = rt
    this.mirrorCam = new THREE.PerspectiveCamera(
      MIRROR_FOV,
      MIRROR_RT_W / MIRROR_RT_H,
      0.45,
      8000,
    )
    this.mats.mirror.emissiveMap = rt.texture
    this.mats.mirror.emissiveIntensity = MIRROR_GAIN
    this.mats.mirror.needsUpdate = true
    return rt
  }

  // One rearward pass into the shared target is placed by the car's rigid
  // transform. Hide the interior so the glass cannot see its stalks, and every
  // `Points` cloud because their main-viewport `uPixelScale = viewportHeight /
  // 2 tan(fov/2)` would draw sparks eight times too big at 112 px.
  renderMirror(
    scene: THREE.Object3D,
    position: THREE.Vector3,
    quaternion: THREE.Quaternion,
  ): void {
    if (!this.mirror) return
    const rt = this._ensureMirrorRT()
    if (!rt) return
    // Every other frame. An 8 cm mirror 0.6 m from the eye cannot resolve 16 ms.
    this._mirrorTick++
    if (this._mirrorTick > 1 && this._mirrorTick & 1) return
    const r = assets.renderer!
    const cam = this.mirrorCam!
    cam.position.copy(MIRROR_CAM).applyQuaternion(quaternion).add(position)
    // Ry(PI) then a local pitch: look back along the car's +Z, nose slightly down.
    _cq.setFromEuler(_mirrorEuler.set(MIRROR_CAM_PITCH, Math.PI, 0, 'YXZ'))
    cam.quaternion.copy(quaternion).multiply(_cq)
    cam.updateMatrixWorld(true)

    // Re-walk every ~10 s of cockpit time because pools are built late.
    if (!this._mirrorHide || this._mirrorTick % 600 === 0) {
      this._mirrorHide = []
      const hide = this._mirrorHide
      scene.traverse((n) => {
        if (n instanceof THREE.Points) hide.push(n)
      })
    }
    const hidden = this._mirrorHide!
    for (let i = 0; i < hidden.length; i++) hidden[i].visible = false
    const wasGroup = this.group.visible,
      wasVisor = this.visor.visible
    this.group.visible = false
    this.visor.visible = false

    const prevRT = r.getRenderTarget()
    const prevAuto = r.shadowMap.autoUpdate
    // Reuse the frame's cascades instead of re-rendering four shadow maps for
    // 32k pixels, the main reason this pass is nearly free.
    r.shadowMap.autoUpdate = false
    r.setRenderTarget(rt)
    r.render(scene, cam)
    r.setRenderTarget(prevRT)
    r.shadowMap.autoUpdate = prevAuto

    this.group.visible = wasGroup
    this.visor.visible = wasVisor
    for (let i = 0; i < hidden.length; i++) hidden[i].visible = true
  }

  bindDriver(driver?: FollowTarget['driver']): void {
    if (this.driver === driver) return
    this.driver?.setDisplayTextures()
    this.driver = driver
    driver?.setDisplayTextures(this.screenTex, this.ledTex)
    this._screenT = 0.1
  }

  pose(position: THREE.Vector3, quaternion: THREE.Quaternion): void {
    this.group.position.copy(position)
    this.group.quaternion.copy(quaternion)
    this.group.updateMatrix()
    this.group.updateMatrixWorld(true)
  }

  update(dt: number, telemetry: CameraTelemetry | null | undefined): void {
    const rpm = clamp(telemetry?.rpmNorm ?? 0, 0, 1)
    const lit = Math.round(clamp((rpm - 0.52) / 0.44, 0, 1) * LED_COUNT)
    if (lit !== this._ledLit) {
      this._ledLit = lit
      _paintLeds(this.ledCanvas, lit)
      this.ledTex.needsUpdate = true
    }

    // Repaint the dash at ~10 Hz and only when something on it actually changed.
    this._screenT += dt
    if (this._screenT >= 0.1) {
      this._screenT = 0
      const kph = Math.round(telemetry?.speedKph ?? 0)
      const tt = Math.round(_avgTyreTemp(telemetry?.tyreTemp))
      const key = `${telemetry?.gear ?? 0}|${kph}|${lit}|${telemetry?.drs ? 1 : 0}|${Math.round((telemetry?.ers ?? 0) * 20)}|${tt}`
      if (key !== this._screenKey) {
        this._screenKey = key
        _paintDash(this.screenCanvas, telemetry, rpm)
        this.screenTex.needsUpdate = true
      }
    }
  }

  // Fit the helmet aperture to the live lens: sized from the ACTUAL fov and
  // aspect, so it cuts the same fraction of frame height.
  poseVisor(camera: THREE.PerspectiveCamera, amount: number): void {
    const m = this.mats.visor
    this.visor.visible = amount > 0.01
    if (!this.visor.visible) return
    m.opacity = clamp(amount, 0, 1)
    const d = 0.3
    const h =
      2 * d * Math.tan(THREE.MathUtils.degToRad(camera.fov) * 0.5) * 1.04
    this.visor.scale.set(h * (camera.aspect || 1.778), h, 1)
    this.visor.position.set(0, 0, -d)
    this.visor.quaternion.identity()
    this.visor.updateMatrix()
    this.visor.matrix.premultiply(camera.matrixWorld)
    this.visor.matrix.decompose(
      this.visor.position,
      this.visor.quaternion,
      this.visor.scale,
    )
    this.visor.updateMatrix()
    this.visor.updateMatrixWorld(true)
  }

  dispose(): void {
    this.bindDriver()
    this.group.traverse((n) => {
      if (n instanceof THREE.Mesh) n.geometry.dispose()
    })
    this.visor.geometry.dispose()
    for (const k in this.mats) this.mats[k as keyof CockpitMaterials].dispose()
    this.ledTex.dispose()
    this.screenTex.dispose()
    this.visorTex.dispose()
    this.visorLidTex.dispose()
    this.mirrorTex.dispose()
    if (this.mirrorRT) this.mirrorRT.dispose()
    this.mirrorRT = null
    this.mirrorCam = null
    this._mirrorHide = null
  }
}

function _canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

function _canvasTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  t.generateMipmaps = true
  t.minFilter = THREE.LinearMipmapLinearFilter
  return t
}

function _avgTyreTemp(temps: ArrayLike<number> | null | undefined): number {
  if (!temps?.length) return 0
  let total = 0
  for (let i = 0; i < temps.length; i++) total += temps[i]
  return total / temps.length
}

function _paintLeds(canvas: HTMLCanvasElement, lit: number): void {
  const g = canvas.getContext('2d')!
  const W = canvas.width,
    H = canvas.height
  g.clearRect(0, 0, W, H)
  g.fillStyle = '#050506'
  g.fillRect(0, 0, W, H)
  const n = LED_COUNT
  const pad = 3
  const cell = (W - pad * 2) / n
  for (let i = 0; i < n; i++) {
    const on = i < lit
    const hue = i < 5 ? '#2bff6a' : i < 11 ? '#ff2f22' : '#5fa8ff'
    const x = pad + i * cell
    // Unlit LEDs stay neutral #333336 rather than their hue: as an sRGB
    // emissive map at intensity 2.1, #1a would land at 0.022 linear and read
    // black, while #33 is 0.070.
    g.fillStyle = on ? hue : '#333336'
    g.fillRect(x + 0.8, 3, cell - 1.6, H - 6)
  }
}

/** Wheel display fills its 336 x 200 bezel: rpm across the top, gear and speed
 * in the middle, status strip below. */
function _paintDash(
  canvas: HTMLCanvasElement,
  tm: CameraTelemetry | null | undefined,
  rpm: number,
): void {
  const g = canvas.getContext('2d')!
  const W = canvas.width,
    H = canvas.height
  g.fillStyle = '#04060b'
  g.fillRect(0, 0, W, H)
  g.textBaseline = 'middle'

  // --- rpm bar ---
  const bx = 8,
    bw = W - 16,
    by = 7,
    bh = 26
  g.fillStyle = '#0d131c'
  g.fillRect(bx, by, bw, bh)
  const seg = 24
  for (let i = 0; i < seg; i++) {
    const f = (i + 1) / seg
    if (f > rpm) break
    g.fillStyle = f < 0.62 ? '#37e08a' : f < 0.86 ? '#ffcf3a' : '#ff3a2a'
    g.fillRect(
      bx + 2 + (i * (bw - 4)) / seg,
      by + 2,
      (bw - 4) / seg - 2,
      bh - 4,
    )
  }

  // --- gear ---
  const gear = tm?.gear ?? 0
  g.fillStyle = '#f2f5fb'
  g.textAlign = 'center'
  g.font = '700 96px ui-monospace, Menlo, monospace'
  g.fillText(gear <= 0 ? 'N' : String(gear), 58, 96)

  // Hairline separates the two instruments.
  g.fillStyle = '#1b2532'
  g.fillRect(112, 48, 2, 96)

  // --- speed ---
  g.textAlign = 'right'
  g.font = '700 62px ui-monospace, Menlo, monospace'
  g.fillStyle = '#dfe6f2'
  g.fillText(String(Math.round(tm?.speedKph ?? 0)), W - 12, 88)
  g.font = '600 17px ui-monospace, Menlo, monospace'
  g.fillStyle = '#7c8798'
  g.fillText('KM/H', W - 12, 124)

  // --- status strip ---
  // DRS pill sits between ERS and tyre temperature so the middle never reads
  // empty.
  const ers = clamp(tm?.ers ?? 0, 0, 1)
  g.textAlign = 'left'
  g.font = '600 15px ui-monospace, Menlo, monospace'
  g.fillStyle = '#7c8798'
  g.fillText('ERS', 10, 168)
  g.fillStyle = '#0d131c'
  g.fillRect(44, 158, 100, 19)
  g.fillStyle = '#3ad2ff'
  g.fillRect(46, 160, 96 * ers, 15)

  const temps = tm?.tyreTemp
  if (temps && temps.length) {
    const t = _avgTyreTemp(temps)
    g.textAlign = 'right'
    g.font = '600 15px ui-monospace, Menlo, monospace'
    g.fillStyle = '#7c8798'
    g.fillText('TYRE', W - 62, 168)
    g.font = '700 22px ui-monospace, Menlo, monospace'
    // Cold blue, working white, overheating amber; 90-110 C is a slick's
    // operating window.
    g.fillStyle = t < 88 ? '#6fa8ff' : t > 112 ? '#ffb03a' : '#e8eef8'
    g.fillText(`${Math.round(t)}°`, W - 12, 167)
  }

  g.textAlign = 'center'
  g.font = '700 17px ui-monospace, Menlo, monospace'
  if (tm?.drs) {
    g.fillStyle = '#12e07a'
    g.fillRect(158, 154, 56, 26)
    g.fillStyle = '#04060b'
  } else {
    g.fillStyle = '#121821'
    g.fillRect(158, 154, 56, 26)
    g.fillStyle = '#3a4453'
  }
  g.fillText('DRS', 186, 168)
}

// Painted rather than rendered: an 8 cm mirror 0.6 m from the eye is only ~40
// px on a 900p frame. Keep it dim at sRGB 170 against a real sky of ~205, a
// value against black carbon rather than a light source.
function _mirrorCanvas(fullW: number, h: number): HTMLCanvasElement {
  const half = _mirrorHalfCanvas(Math.round(fullW / 2), h)
  const c = _canvas(fullW, h)
  const g = c.getContext('2d')!
  // Match the live target's two-window layout so one set of glass UVs serves
  // both.
  g.drawImage(half, 0, 0)
  g.drawImage(half, Math.round(fullW / 2), 0)
  return c
}

function _mirrorHalfCanvas(w: number, h: number): HTMLCanvasElement {
  const c = _canvas(w, h)
  const g = c.getContext('2d')!
  const hz = h * 0.42
  const sky = g.createLinearGradient(0, 0, 0, hz)
  sky.addColorStop(0, '#5b7ba6')
  sky.addColorStop(0.72, '#8fa8c6')
  sky.addColorStop(1, '#aab9cb')
  g.fillStyle = sky
  g.fillRect(0, 0, w, hz)
  // Taper the road toward the vanishing point so it reads as distance, not a
  // stripe.
  const road = g.createLinearGradient(0, hz, 0, h)
  road.addColorStop(0, '#5a5d64')
  road.addColorStop(1, '#3a3c42')
  g.fillStyle = '#4a5340'
  g.fillRect(0, hz, w, h - hz)
  g.fillStyle = road
  g.beginPath()
  g.moveTo(w * 0.4, hz)
  g.lineTo(w * 0.62, hz)
  g.lineTo(w * 1.18, h)
  g.lineTo(w * -0.18, h)
  g.closePath()
  g.fill()
  // Converging edge lines make the grey road read as receding.
  g.strokeStyle = '#c8ccd2'
  g.lineWidth = Math.max(1, w * 0.012)
  g.beginPath()
  g.moveTo(w * 0.415, hz + 1)
  g.lineTo(w * -0.1, h)
  g.moveTo(w * 0.605, hz + 1)
  g.lineTo(w * 1.1, h)
  g.stroke()
  g.fillStyle = '#7c8391'
  g.fillRect(0, hz - h * 0.055, w, h * 0.055)
  g.fillStyle = '#2f3238'
  g.fillRect(0, hz - h * 0.012, w, h * 0.012)
  const cx = w * 0.6,
    cy = hz + h * 0.3,
    cw = w * 0.3,
    ch = h * 0.2
  g.fillStyle = '#101114'
  g.fillRect(cx - cw * 0.62, cy - ch * 0.3, cw * 0.3, ch * 0.92)
  g.fillRect(cx + cw * 0.32, cy - ch * 0.3, cw * 0.3, ch * 0.92)
  g.fillStyle = '#2b2f36'
  g.fillRect(cx - cw * 0.34, cy - ch * 0.1, cw * 0.68, ch * 0.72)
  g.fillStyle = '#454b55'
  g.fillRect(cx - cw * 0.16, cy - ch * 0.62, cw * 0.32, ch * 0.54)
  g.fillStyle = '#6d747f'
  g.fillRect(cx - cw * 0.44, cy - ch * 0.66, cw * 0.88, ch * 0.13)
  g.fillStyle = '#b4261c'
  g.fillRect(cx - cw * 0.05, cy + ch * 0.16, cw * 0.1, ch * 0.16)
  // Blur slightly: a mirror this small in a vibrating car is never sharp.
  g.globalAlpha = 0.5
  g.filter = 'blur(1.6px)'
  g.drawImage(c, 0, 0)
  g.filter = 'none'
  g.globalAlpha = 1
  return c
}

/** Paint a square RGBA buffer; `up` runs crown→lip and `lat` 0→1 centre→edge. */
function _paintPixels(
  size: number,
  paint: (
    d: Uint8ClampedArray,
    offset: number,
    up: number,
    lat: number,
  ) => void,
): HTMLCanvasElement {
  const c = _canvas(size, size)
  const g = c.getContext('2d')!
  const img = g.createImageData(size, size)
  const d = img.data
  for (let y = 0; y < size; y++) {
    const up = 1 - y / (size - 1)
    for (let x = 0; x < size; x++) {
      const lat = Math.abs(x / (size - 1) - 0.5) * 2
      paint(d, (y * size + x) * 4, up, lat)
    }
  }
  g.putImageData(img, 0, 0)
  return c
}

// Helmet-shell tone inside the aperture: black at the crown ramping to soft
// grey at the lip, an sRGB map paired with the alpha mask below.
function _visorLidCanvas(size: number): HTMLCanvasElement {
  return _paintPixels(size, (d, o, up, lat) => {
    // 1 at the crown, 0 at the lip: the shell turns away from the sky.
    const lit = clamp((0.995 - up) / 0.11, 0, 1)
    const v = lit * lit * (1 - lat * lat * 0.55)
    d[o] = Math.round(clamp(v * 0.72, 0, 1) * 255)
    d[o + 1] = Math.round(clamp(v * 0.75, 0, 1) * 255)
    d[o + 2] = Math.round(clamp(v * 0.86, 0, 1) * 255)
    d[o + 3] = 255
  })
}

/**
 * Helmet aperture mask: alpha 1 = opaque helmet, 0 = the driver's view. Only
 * the top edge and upper corners are cut, since a full aperture letterboxes
 * the shot.
 */
function _visorCanvas(size: number): HTMLCanvasElement {
  return _paintPixels(size, (d, o, up, lat) => {
    // v = 0 is the TOP of the plane in UV space, so build against `up` = 1.
    // Brow line is shallow and drops toward the temples; a hard corner wedge
    // reads as a windscreen header rail, not a helmet.
    const brow = 0.918 - lat * lat * 0.075
    let a = clamp((up - brow) / 0.072, 0, 1)
    // Round the upper corners so the aperture reads as an opening, not a bar.
    const corner =
      clamp((up - 0.74) / 0.24, 0, 1) * clamp((lat - 0.8) / 0.2, 0, 1)
    a = Math.max(a, corner * corner * 0.9)
    const v = Math.round(clamp(a, 0, 1) * 255)
    d[o] = d[o + 1] = d[o + 2] = v
    d[o + 3] = 255
  })
}
