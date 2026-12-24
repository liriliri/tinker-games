import { surfaceOptions } from '../textures/surfaceOptions'
/** Cockpit interior — wheel, dash, mirrors and the visor aperture. */
import * as THREE from 'three'
import { clamp } from 'tinker-share/lib/math'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { carbonFibre } from 'tinker-share/textures/materials/carbonFibre'
import { fabric } from 'tinker-share/textures/materials/fabric'
import {
  mapsToMaterial,
  cloneMaps,
  setRepeat,
  type MaterialMaps,
} from 'tinker-share/lib/textures/surface'
import { mergeGeometries, superellipse } from 'tinker-share/lib/models/geometry'
import type { CameraTelemetry } from './types'

const _cv = new THREE.Vector3()

const _cv2 = new THREE.Vector3()

const _cq = new THREE.Quaternion()

const _mirrorEuler = new THREE.Euler()

const LED_COUNT = 15

// The cockpit lives in the camera module because `car/chassis.js` caches one
// body geometry for all twenty cars, so a steering wheel and live telemetry
// display cannot join that shared, static merged bucket.
//
// Geometry is authored against `AUTHOR_EYE` and a 0.25 m near plane; moving the
// eye requires re-checking rim, grips, mirror framing and screen legibility.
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

// `setEye()` translates the furniture by `eye - AUTHOR_EYE`, so the eye can
// move independently of its authored position.
const AUTHOR_EYE = new THREE.Vector3(0, 0.8, -0.232)

interface CockpitMaterials {
  carbon: THREE.MeshStandardMaterial
  rim: THREE.MeshStandardMaterial
  suede: THREE.MeshStandardMaterial
  glove: THREE.MeshStandardMaterial
  suit: THREE.MeshStandardMaterial
  cuff: THREE.MeshStandardMaterial
  mirror: THREE.MeshStandardMaterial
  led: THREE.MeshStandardMaterial
  screen: THREE.MeshStandardMaterial
  visor: THREE.MeshBasicMaterial
}

export class CockpitInterior {
  group: THREE.Group
  seat: THREE.Group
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
  RX: number
  RY: number
  wheel: THREE.Group
  arms: THREE.Group[]
  grips: THREE.Vector3[]
  mirrorGlass: THREE.Mesh
  visor: THREE.Mesh
  _ledLit: number
  _screenKey: string
  _screenT: number

  constructor() {
    this.group = new THREE.Group()
    this.group.name = 'CockpitInterior'
    this.group.matrixAutoUpdate = false

    this.seat = new THREE.Group()
    this.seat.matrixAutoUpdate = false
    this.group.add(this.seat)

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
    // The rim is leather/suede-wrapped in real life; only the yoke is bare.
    this.mats.rim = new THREE.MeshStandardMaterial({
      color: 0x2a2d35,
      roughness: 0.72,
      metalness: 0.06,
    })
    this.mats.suede = new THREE.MeshStandardMaterial({
      color: 0x191b20,
      roughness: 0.94,
      metalness: 0.0,
    })
    // Gloves read at ~100 sRGB against the carbon tub's 39 (~2.5x), and soft
    // goods need fabric normals and roughness rather than flat colours that
    // shade like clay at cockpit range. The knit cell stays 2 mm via each
    // part's UV span (45 cells per UV unit); roughness scalars are pre-divided
    // by the fabric map's ~0.86 mean because roughness maps multiply.
    const knitBase = fabric.create(surfaceOptions.cockpitKnit)
    const knitFine = knitBase
    const knitCoarse = setRepeat(cloneMaps(knitBase), 3.6, 4.2)
    const soft = (maps: MaterialMaps, scale: number) => ({
      normalMap: maps.normalMap,
      normalScale: new THREE.Vector2(scale, scale),
      roughnessMap: maps.ormMap,
    })
    this.mats.glove = new THREE.MeshStandardMaterial({
      color: 0x272b34,
      roughness: 0.98,
      metalness: 0.0,
      ...soft(knitFine, 0.55),
    })
    this.mats.suit = new THREE.MeshStandardMaterial({
      color: 0x22262e,
      roughness: 1.0,
      metalness: 0.0,
      ...soft(knitCoarse, 0.38),
    })
    // The lighter cuff value separates it from the sleeve.
    this.mats.cuff = new THREE.MeshStandardMaterial({
      color: 0x4b5361,
      roughness: 0.77,
      metalness: 0.0,
      ...soft(knitCoarse, 0.42),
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

    // Keep dash emissives under the 1.25 linear bloom threshold so they glow
    // without smearing.
    this.ledCanvas = _canvas(256, 16)
    this.ledTex = _canvasTexture(this.ledCanvas)
    this.mats.led = new THREE.MeshStandardMaterial({
      color: 0x05060a,
      roughness: 0.35,
      metalness: 0,
      // LEDs deliberately break the bloom threshold: a 5 mm point source that
      // does not glow reads as a sticker.
      emissive: 0xffffff,
      emissiveMap: this.ledTex,
      emissiveIntensity: 2.1,
    })
    this.screenCanvas = _canvas(336, 200)
    this.screenTex = _canvasTexture(this.screenCanvas)
    this.mats.screen = new THREE.MeshStandardMaterial({
      color: 0x04050a,
      roughness: 0.26,
      metalness: 0,
      emissive: 0xffffff,
      emissiveMap: this.screenTex,
      emissiveIntensity: 1.05,
    })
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

    // --- steering wheel ---
    // The hub sits above the dash bulkhead (top y = 0.565) so the display is
    // not occluded, 0.40 m from the eye where the rim subtends 38 deg of the
    // 82 deg horizontal frame. Height is a narrow framing window: 25 mm of
    // wheel is 0.06 of frame height at this range.
    const HUB = new THREE.Vector3(0, 0.601, -0.628)
    const TILT = 0.42 // rad; the top of the rim leans away
    this.RX = 0.14
    this.RY = 0.118
    this.wheel = new THREE.Group()
    this.wheel.position.copy(HUB)
    this.wheel.rotation.x = TILT
    this.seat.add(this.wheel)

    this.wheel.add(new THREE.Mesh(this._rimGeometry(), this.mats.rim))
    this.wheel.add(new THREE.Mesh(this._hubGeometry(), this.mats.carbon))
    this.wheel.add(new THREE.Mesh(this._gripGeometry(), this.mats.suede))
    this.wheel.add(new THREE.Mesh(this._gloveGeometry(), this.mats.glove))

    // Both panels stand proud of the plate: coplanar depth-tested emissive
    // planes flicker.
    const led = new THREE.Mesh(
      new THREE.PlaneGeometry(0.162, 0.0135),
      this.mats.led,
    )
    led.position.set(0, 0.0955, 0.0176)
    this.wheel.add(led)

    // Fill most of the boss face so the screen does not read as a dead black
    // slab.
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.118, 0.07),
      this.mats.screen,
    )
    screen.position.set(0, 0.018, 0.0215)
    this.wheel.add(screen)

    // Each arm is a fixed-length capsule AIMED at its grip every frame, so the
    // hands stay on the rim through full lock.
    this.arms = []
    this.grips = []
    for (const side of [-1, 1]) {
      const g = new THREE.Group()
      g.position.set(side * 0.196, 0.487, -0.262)
      const len = 0.36
      const cap = new THREE.CapsuleGeometry(0.049, len - 0.098, 4, 10)
      cap.rotateX(-Math.PI / 2)
      cap.translate(0, 0, -len * 0.5)
      const m = new THREE.Mesh(cap, this.mats.suit)
      g.add(m)
      // A wrist cuff breaks up the otherwise continuous forearm-and-glove
      // silhouette.
      const cuff = new THREE.CylinderGeometry(0.052, 0.048, 0.028, 12, 1, true)
      cuff.rotateX(Math.PI / 2)
      cuff.translate(0, 0, -len + 0.048)
      g.add(new THREE.Mesh(cuff, this.mats.cuff))
      g.userData.len = len
      this.seat.add(g)
      this.arms.push(g)
      this.grips.push(new THREE.Vector3(side * this.RX, -0.004, 0.02))
    }

    // --- mirrors ---
    this.seat.add(new THREE.Mesh(this._mirrorShellGeometry(), this.mats.carbon))
    this.mirrorGlass = new THREE.Mesh(
      this._mirrorGlassGeometry(),
      this.mats.mirror,
    )
    this.seat.add(this.mirrorGlass)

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

  /** Rim outline: a superellipse, so the wheel is an F1 butterfly, not a hoop. */
  _rimPath(n = 40, inset = 0): THREE.Vector3[] {
    return superellipse(n, this.RX - inset, this.RY - inset, 3.1)
  }

  _rimGeometry(): THREE.TubeGeometry {
    const curve = new THREE.CatmullRomCurve3(
      this._rimPath(36, 0.017),
      true,
      'catmullrom',
      0.5,
    )
    return new THREE.TubeGeometry(curve, 72, 0.0165, 8, true)
  }

  _hubGeometry(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = []
    // The boss is the display BEZEL: 5 mm of frame each side, 8 mm top/bottom.
    const boss = new THREE.BoxGeometry(0.128, 0.104, 0.03)
    boss.translate(0, 0.014, 0.001)
    parts.push(boss)
    const back = new THREE.CylinderGeometry(0.03, 0.038, 0.055, 12)
    back.rotateX(Math.PI / 2)
    back.translate(0, 0.004, -0.038)
    parts.push(back)
    for (const side of [-1, 1]) {
      const spoke = new THREE.BoxGeometry(0.07, 0.04, 0.021)
      spoke.translate(side * 0.086, -0.004, 0.0)
      parts.push(spoke)
      const pad = new THREE.BoxGeometry(0.014, 0.052, 0.01)
      pad.rotateY(side * 0.28)
      pad.translate(side * 0.104, -0.03, -0.03)
      parts.push(pad)
      for (let i = 0; i < 3; i++) {
        const b = new THREE.CylinderGeometry(0.0085, 0.0085, 0.008, 8)
        b.rotateX(Math.PI / 2)
        b.translate(side * (0.074 + (i % 2) * 0.02), 0.038 - i * 0.03, 0.017)
        parts.push(b)
      }
    }
    // The LED bezel: wider and taller than the strip it carries, so the strip
    // is let INTO it rather than laid on top.
    const yoke = new THREE.BoxGeometry(0.182, 0.038, 0.026)
    yoke.translate(0, 0.0955, 0.0035)
    parts.push(yoke)
    return mergeGeometries(parts)
  }

  _gripGeometry(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = []
    for (const side of [-1, 1]) {
      const g = new THREE.CapsuleGeometry(0.0215, 0.086, 4, 10)
      g.rotateZ(0.16 * side)
      g.translate(side * this.RX, -0.004, 0.012)
      parts.push(g)
    }
    return mergeGeometries(parts)
  }

  // A hand reads from its gaps: the palm sits inside the finger span, with the
  // fingers 6 mm proud and a knuckle ridge.
  _gloveGeometry(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = []
    for (const side of [-1, 1]) {
      const palm = new THREE.SphereGeometry(0.0355, 12, 9)
      palm.scale(1.05, 1.42, 0.92)
      palm.translate(side * (this.RX + 0.007), -0.002, 0.019)
      parts.push(palm)
      const knuck = new THREE.CapsuleGeometry(0.0125, 0.052, 4, 8)
      knuck.rotateX(Math.PI / 2)
      knuck.rotateZ(0.1 * side)
      knuck.translate(side * (this.RX + 0.006), 0.006, 0.034)
      parts.push(knuck)
      for (let i = 0; i < 4; i++) {
        const len = 0.034 - Math.abs(i - 1.2) * 0.004
        const f = new THREE.CapsuleGeometry(0.0098, len, 4, 8)
        f.rotateZ(Math.PI / 2)
        f.rotateY(-side * 0.18)
        f.translate(side * (this.RX - 0.004), 0.028 - i * 0.0205, 0.0455)
        parts.push(f)
        const tip = new THREE.SphereGeometry(0.0092, 7, 6)
        tip.translate(side * (this.RX - 0.022), 0.028 - i * 0.0205, 0.0425)
        parts.push(tip)
      }
      const thumb = new THREE.CapsuleGeometry(0.0115, 0.032, 4, 8)
      thumb.rotateX(Math.PI / 2 - 0.62)
      thumb.rotateZ(-side * 0.2)
      thumb.translate(side * (this.RX - 0.014), 0.041, 0.014)
      parts.push(thumb)
    }
    return mergeGeometries(parts)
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

  setEye(eye: THREE.Vector3): void {
    const p = this.seat.position
    if (
      p.x === eye.x - AUTHOR_EYE.x &&
      p.y === eye.y - AUTHOR_EYE.y &&
      p.z === eye.z - AUTHOR_EYE.z
    )
      return
    p.set(eye.x - AUTHOR_EYE.x, eye.y - AUTHOR_EYE.y, eye.z - AUTHOR_EYE.z)
    this.seat.updateMatrix()
  }

  pose(position: THREE.Vector3, quaternion: THREE.Quaternion): void {
    this.group.position.copy(position)
    this.group.quaternion.copy(quaternion)
    this.group.updateMatrix()
    this.group.updateMatrixWorld(true)
  }

  // 1.55 rad of wheel at full lock approximates an F1 rack.
  update(
    dt: number,
    telemetry: CameraTelemetry | null | undefined,
    steerNorm: number | undefined,
  ): void {
    this.wheel.rotation.z = -clamp(steerNorm ?? 0, -1, 1) * 1.55
    this.wheel.updateMatrix()

    for (let i = 0; i < 2; i++) {
      const arm = this.arms[i]
      _cv.copy(this.grips[i]).applyMatrix4(this.wheel.matrix).sub(arm.position)
      const len = Math.max(0.18, _cv.length())
      _cq.setFromUnitVectors(_cv2.set(0, 0, -1), _cv.divideScalar(len))
      arm.quaternion.copy(_cq)
      arm.scale.z = len / (arm.userData.len as number)
      arm.updateMatrix()
    }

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
