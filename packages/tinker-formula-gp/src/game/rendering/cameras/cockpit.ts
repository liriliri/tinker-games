/** Cockpit instruments and helmet visor. */
import * as THREE from 'three'
import { clamp } from 'tinker-share/lib/math'
import type { CameraTelemetry, FollowTarget } from './types'

const LED_COUNT = 15

export class CockpitInterior {
  ledCanvas: HTMLCanvasElement
  ledTex: THREE.CanvasTexture
  screenCanvas: HTMLCanvasElement
  screenTex: THREE.CanvasTexture
  visorTex: THREE.CanvasTexture
  visorLidTex: THREE.CanvasTexture
  private driver: FollowTarget['driver']
  visor: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
  _ledLit: number
  _screenKey: string
  _screenT: number

  constructor() {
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
    const visorMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: this.visorLidTex,
      transparent: true,
      alphaMap: this.visorTex,
      depthWrite: false,
      side: THREE.FrontSide,
    })

    // --- visor / helmet aperture ---
    // Eye-fixed, not car-fixed: it must ride the head-lag spring and the shake
    // with the lens, not with the tub.
    this.visor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), visorMaterial)
    this.visor.name = 'CockpitVisor'
    this.visor.frustumCulled = false
    // Draw after particles (20) and rain (30) so nothing overlays the shell.
    this.visor.renderOrder = 60
    this.visor.matrixAutoUpdate = false

    this.visor.visible = false
    this._ledLit = -1
    this._screenKey = ''
    this._screenT = 0
  }

  bindDriver(driver?: FollowTarget['driver']): void {
    if (this.driver === driver) return
    this.driver?.setDisplayTextures()
    this.driver = driver
    driver?.setDisplayTextures(this.screenTex, this.ledTex)
    this._screenT = 0.1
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
    const m = this.visor.material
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
    this.visor.geometry.dispose()
    this.visor.material.dispose()
    this.ledTex.dispose()
    this.screenTex.dispose()
    this.visorTex.dispose()
    this.visorLidTex.dispose()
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
