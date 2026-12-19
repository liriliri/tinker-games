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
} from 'tinker-share/textures/share/surface'
import { mergeGeometries, superellipse } from 'tinker-share/lib/three/geometry'
import type { CameraTelemetry } from './types'

const _cv = new THREE.Vector3()

const _cv2 = new THREE.Vector3()

const _cq = new THREE.Quaternion()

const _mirrorEuler = new THREE.Euler()

// The thing that makes `cockpit` a cockpit view instead of a helmet-height
// onboard: a wheel with a shift-light strip and a dash display, gloved hands
// and forearms on the rim, two mirrors, and the helmet aperture across the
// top of frame.
//
// WHY IT LIVES IN THE CAMERA MODULE
//   None of it exists on the shared chassis geometry — `car/chassis.js` caches
//   ONE body geometry for all twenty cars, and a wheel that rotates with the
//   driver's steering input plus a canvas display that has to show the player's
//   own telemetry cannot be part of a shared, merged, static bucket. It is
//   also only ever seen by one car from one camera, so paying for it on twenty
//   would be absurd. It is therefore a camera-mode prop.
//
// EVERYTHING IS AUTHORED AGAINST `MOUNTS.cockpitEye`
//   The eye is at (0, 0.800, -0.232) and the near plane is 0.25 m, which is
//   a tight envelope: the rim top sits 8 cm below the eyeline at 46 cm range
//   and the mirrors are pushed forward to z -0.70 so they fall inside the
//   horizontal half-FOV instead of 20 deg outside it. Move the eye and
//   re-check all four: rim top, grips, mirror azimuth, screen legibility.
//
// THE MIRRORS ARE A CHEAT AND ARE MEANT TO BE
//   Real F1 mirrors sit at x ±0.574 (`chassis.buildMirrors`), which from the
//   driver's eye is 67 deg off-axis — outside any sane lens. Every racing game
//   pulls them inboard for the cockpit view; these are at ±0.42 on their own
//   stalks and are only ever visible in `cockpit`, so the exterior silhouette
//   is untouched.
// Mirror head, car-local, and the yaw of its glass inboard of straight back.
// Placed so its azimuth from the eye is 31 deg — inside the 41 deg horizontal
// half-FOV of the cockpit lens even with the helmet turned 8 deg into a
// corner, which is what decides this number, not the styling.
const MIRROR_X = 0.345,
  MIRROR_Y = 0.658,
  MIRROR_Z = -0.815
const MIRROR_YAW = 0.55

// THE MIRRORS ARE A REAL RENDER OF THE REAL WORLD.
//
// ONE PASS FOR BOTH MIRRORS. A rear-view mirror's own reflection vector is
// useless here: the glass is cheated 23 cm inboard of where a real one sits,
// so reflecting the eye off it aims 33 deg the WRONG side of straight back,
// into the driver's own airbox. What a mirror is for is "what is behind me on
// my side", so the pass is one rearward camera whose left and right halves
// are each mirror's window: `MIRROR_RT_W x MIRROR_RT_H` at a horizontal
// half-angle of 37.6 deg, so each half spans straight-back to 37.6 deg
// outboard, and the glass UVs (see `_mirrorGlassGeometry`) pick the half and
// flip it — a mirror image is laterally inverted with respect to a camera
// pointing the other way.
//
// COST. 288 x 112 is 32 k pixels, 2 % of a 1080p frame, and the pass runs
// every OTHER frame and only while the cockpit solver owns the screen.
//
// EXPOSURE. The target is HalfFloat and NoColorSpace, i.e. it holds
// scene-linear radiance, and it is bound as an EMISSIVE map at `MIRROR_GAIN`.
// The mirror pixel therefore emits the radiance the world behind it actually
// has and goes through the frame's single exposure/tonemap like everything
// else. There is no second exposure path here and there must not be.
const MIRROR_RT_W = 288,
  MIRROR_RT_H = 112
const MIRROR_FOV = 33.3 // vertical deg; 2*atan(0.769) horizontal
// Reflectance of a real convex mirror. Measured off the live target at `cockpit`
// (tools/_mirror.mjs): sky band 0.85-1.0, treeline 0.16-0.35, tarmac 0.08-0.10 of
// scene radiance. At 0.52 the road half of the glass sat at sRGB ~60 and read as
// a dead panel; 0.64 puts it at ~72 with the sky band at ~150 against a real sky
// of ~205, which is the loss a wing mirror actually has, and leaves the brightest
// texel three stops under the 1.25 bloom threshold.
const MIRROR_GAIN = 0.64
/** Car-local mount: just clear of the tail, so no bodywork blocks the lens. */
const MIRROR_CAM = new THREE.Vector3(0, 0.94, 3.05)
const MIRROR_CAM_PITCH = -0.06 // rad; puts the horizon at ~0.44 of the glass

// The eye every number in this class is authored against. The furniture hangs
// off `seat`, which `setEye()` translates by (eye - AUTHOR_EYE), so the driver's
// eye height is free to move for reasons that have nothing to do with the
// cockpit — how much road clears the nose, how the halo bands the frame — while
// the wheel, the hands and the mirrors keep the framing they were tuned for.
// Author to THIS point, never to the live mount.
const AUTHOR_EYE = new THREE.Vector3(0, 0.8, -0.232)

function isMesh(o: THREE.Object3D): o is THREE.Mesh {
  return (o as THREE.Mesh).isMesh === true
}

function isPoints(o: THREE.Object3D): o is THREE.Points {
  return (o as THREE.Points).isPoints === true
}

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
  /** Live switch for the mirror pass — A/B, and a low-spec off ramp. */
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

    // Everything car-local hangs off here — see AUTHOR_EYE.
    this.seat = new THREE.Group()
    this.seat.matrixAutoUpdate = false
    this.group.add(this.seat)

    // --- materials ----------------------------------------------------------
    // The weave tiles at 0.25 m; every part here is 2–18 cm, so the repeat is
    // deliberately just above 1 (a 5 mm tow smeared over a 12 cm boss is the
    // "carbon reads as rubber hose" failure `chassis.js` warns about). `aoMap` is
    // dropped: three samples it from `uv1`, and merged primitive geometry has no
    // second channel, so it would multiply everything by the texel at (0,0).
    const weave = setRepeat(
      cloneMaps(
        carbonFibre.create({
          size: 512,
          tows: 14,
          key: 'camera/cockpit-weave',
        }),
      ),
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
    // The gloves have to READ against the tub, which is black carbon: a black
    // glove on a black wheel in a black cockpit is a hole in the frame.
    // 0x363c47 metered sRGB 141/145/157 against a tub at 39 — as bright as the
    // sky. 0x272b34 lands at ~100, still 2.5x the tub (the separation that number
    // exists for) and inside the value range a nomex glove occupies.
    //
    // THE SOFT GOODS NEED A SURFACE, NOT JUST A VALUE. Flat colours on smooth
    // primitives shade like modelling clay at cockpit range, so the glove, sleeve
    // and cuff take `fabric.create()`'s normal + roughness; the albedo stays the
    // calibrated value. `aoMap` is dropped for the uv1 reason above.
    //
    // A KNIT CELL IS 2 mm WHEREVER IT LANDS. The tile is 45 cells per UV unit, so
    // the repeat is set from each part's UV SPAN, not by eye: a glove spans 6–9 cm
    // (repeat 1 -> 1.7 mm) but the forearm capsule spans 31 cm round and 36 cm
    // long, and at repeat 1 that is an 8 mm cell — a gingham tablecloth, not
    // nomex (shots/_ck-hand2.png). Hence two map sets off one bake.
    //
    // ROUGHNESS MAPS MULTIPLY. The `fabric` roughness channel averages ~0.86, so
    // each scalar below is pre-divided by that average; the MEAN roughness is
    // unchanged and only the variation is new.
    const knitBase = fabric.create({ size: 512, key: 'camera/cockpit-knit' })
    const knitFine = knitBase // repeat 1
    const knitCoarse = setRepeat(cloneMaps(knitBase), 3.6, 4.2) // sleeve/cuff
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
    // The one lighter value in the lower third: a glove, a forearm and a black
    // wheel rim at the same tone merge into one grey mass, and the cuff is what
    // says "this is a hand holding something". Mid grey, NOT white — 0x596273
    // still metered as the brightest object below the horizon once the knit lifted
    // its highlights; 0x4b5361 keeps the separation from the sleeve (0x22262e).
    this.mats.cuff = new THREE.MeshStandardMaterial({
      color: 0x4b5361,
      roughness: 0.77,
      metalness: 0.0,
      ...soft(knitCoarse, 0.42),
    })
    // Mirror glass. A pure metal reflecting `scene.environment` is the obvious
    // implementation and it is WRONG: measured on shots/c1-cockpit.png, both
    // mirrors came back (7,11,22) and (16,18,24) — flat black rectangles. The
    // reflected ray off a rear-view mirror leaves the eye, bounces off a plane
    // yawed 32 deg from straight-back and exits just BELOW the horizon, so a
    // sky-only IBL returns its darkest band, and the one thing a mirror must
    // never be is a hole.
    //
    // IT IS EMISSIVE, NOT ALBEDO. A reflection is not a diffuse surface: run the
    // same image through `map` and the sun lands on the glass and multiplies it,
    // washing both mirrors to flat white cards in direct light. As emissive it
    // holds its value whatever the sun is doing.
    //
    // The painted image is now only the FALLBACK, for a headless or pre-renderer
    // frame: `_ensureMirrorRT()` swaps in the live pass the moment the renderer is
    // reachable, and it is laid out in the same two half-windows as the target so
    // one set of glass UVs serves both.
    this.mirrorTex = _canvasTexture(_mirrorCanvas(MIRROR_RT_W, MIRROR_RT_H))
    this.mats.mirror = new THREE.MeshStandardMaterial({
      color: 0x05070b,
      roughness: 0.14,
      metalness: 0.0,
      envMapIntensity: 0.7,
      // 0.62 metered the mirror's sky band at sRGB 134 against a real sky of
      // 205; 0.82 puts it at ~160, which is the ratio a wing mirror actually
      // returns, and is still an order of magnitude under the bloom threshold.
      emissive: 0xffffff,
      emissiveMap: this.mirrorTex,
      emissiveIntensity: 0.82,
    })
    /** Live switch for the mirror pass — A/B, and a low-spec off ramp. */
    this.mirror = true
    this.mirrorRT = undefined // undefined = not tried yet, null = no renderer
    this.mirrorCam = null
    this._mirrorTick = 0
    this._mirrorHide = null

    // Emissive canvases. `emissiveIntensity` is deliberately just under the
    // bloom threshold (1.25 linear) so the dash glows without smearing.
    this.ledCanvas = _canvas(256, 16)
    this.ledTex = _canvasTexture(this.ledCanvas)
    this.mats.led = new THREE.MeshStandardMaterial({
      color: 0x05060a,
      roughness: 0.35,
      metalness: 0,
      // The LEDs are the one thing here that is MEANT to break the bloom threshold
      // (1.25 linear): a lit shift light is a 5 mm point source, and a 5 mm point
      // source that does not glow reads as a painted sticker.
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
    // three reads `alphaMap` from its GREEN channel, not from alpha, so the mask
    // is painted into RGB and the texture must stay linear.
    this.visorTex = _canvasTexture(_visorCanvas(256))
    this.visorTex.colorSpace = THREE.NoColorSpace
    // A HELMET INTERIOR IS NOT A HOLE. `color: 0x04040a` flat made the aperture a
    // dead slab. The shell 3 cm from the eye is out of focus and unlit from the
    // front, but its lower lip catches the same skylight the road does, so the
    // tone ramps from near-black under the brow to a soft grey right at the
    // opening. That ramp is `_visorLidCanvas`; painting it as an sRGB MAP rather
    // than raising `color` keeps the top of the band as black as it was.
    this.visorLidTex = _canvasTexture(_visorLidCanvas(128))
    this.mats.visor = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: this.visorLidTex,
      transparent: true,
      alphaMap: this.visorTex,
      depthWrite: false,
      side: THREE.FrontSide,
    })

    // --- steering wheel -----------------------------------------------------
    // The hub sits ABOVE the dash bulkhead (`chassis.js` puts its top at y 0.565
    // and `setEye` lifts this whole rig with the seat) so the display is not
    // occluded by it, and 0.40 m from the eye — the rim then subtends 38 deg of
    // an 82 deg horizontal frame, which is the F1 24 proportion.
    //
    // THE HEIGHT IS A FRAMING NUMBER, and it is a NARROW window. Measured on the
    // `cockpit` shot as fractions of frame height (rim top / hub / knuckles), at
    // hub y 0.593 the rim sits in the bottom third with both gloves in frame and
    // the road above; 25 mm of wheel is 0.06 of frame height at this range, so
    // this is not a number to nudge by eye.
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

    // Both panels stand PROUD of the plate they sit on — flush is coplanar, and
    // coplanar with a depth-tested emissive plane is a flickering mess — but only
    // just. At 4.5 mm the LED strip parallaxed off its own bezel and you could
    // see the tub through the gap at the left-hand end. 1.6 mm is still 4
    // depth-buffer decades clear at 0.44 m and reads as seated. `_hubGeometry`
    // carries the matching bezels.
    const led = new THREE.Mesh(
      new THREE.PlaneGeometry(0.162, 0.0135),
      this.mats.led,
    )
    led.position.set(0, 0.0955, 0.0176)
    this.wheel.add(led)

    // The screen is nearly the whole boss face, the way a 2022+ wheel is: the old
    // 112 x 62 mm panel left the top half of the boss as a dead black slab.
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.118, 0.07),
      this.mats.screen,
    )
    screen.position.set(0, 0.018, 0.0215)
    this.wheel.add(screen)

    // Elbow pivots roughly where the chassis' own upper arms end. Each arm is a
    // fixed-length capsule AIMED at its grip every frame, so the hands stay on the
    // rim through full lock instead of the wheel spinning inside them.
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
      // A cuff at the wrist end. Without it the forearm and the glove are one
      // continuous grey sausage, which is exactly how the review read it.
      const cuff = new THREE.CylinderGeometry(0.052, 0.048, 0.028, 12, 1, true)
      cuff.rotateX(Math.PI / 2)
      cuff.translate(0, 0, -len + 0.048)
      g.add(new THREE.Mesh(cuff, this.mats.cuff))
      g.userData.len = len
      this.seat.add(g)
      this.arms.push(g)
      this.grips.push(new THREE.Vector3(side * this.RX, -0.004, 0.02))
    }

    // --- mirrors ------------------------------------------------------------
    this.seat.add(new THREE.Mesh(this._mirrorShellGeometry(), this.mats.carbon))
    this.mirrorGlass = new THREE.Mesh(
      this._mirrorGlassGeometry(),
      this.mats.mirror,
    )
    this.seat.add(this.mirrorGlass)

    // --- visor / helmet aperture -------------------------------------------
    // Eye-fixed, not car-fixed: it is part of the driver's helmet, so it must
    // ride the head-lag spring and the shake with the lens, not with the tub.
    this.visor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.mats.visor)
    this.visor.name = 'CockpitVisor'
    this.visor.frustumCulled = false
    // After the particles (20) and the rain (30): the helmet shell is the last
    // thing between the driver and the world, so nothing may draw over it.
    this.visor.renderOrder = 60
    this.visor.matrixAutoUpdate = false

    for (const o of [this.group, this.visor]) {
      o.traverse((n) => {
        if (!isMesh(n)) return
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

  // geometry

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

  /** Hub boss, two spokes out to the rim, and the top plate that carries the LEDs. */
  _hubGeometry(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = []
    // The boss is the display BEZEL: it has to be bigger than the screen on all
    // four sides or the panel floats. 5 mm of frame each side, 8 mm top/bottom.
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
      // Shift paddle behind the rim.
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
    // The LED bezel. Wider and taller than the strip it carries, so the strip is
    // let INTO it rather than laid on top of it.
    const yoke = new THREE.BoxGeometry(0.182, 0.038, 0.026)
    yoke.translate(0, 0.0955, 0.0035)
    parts.push(yoke)
    return mergeGeometries(parts)
  }

  /** Suede handles at 3 and 9 o'clock. */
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

  // Gloved hands wrapped round the handles — children of the wheel, so they turn
  // with it.
  //
  // A HAND IS READ FROM ITS GAPS. A scaled sphere with the fingers buried in it
  // silhouettes as one smooth lump at cockpit range, so the palm is smaller than
  // the finger span, the four fingers stand PROUD of it on the far side of the
  // rim with a 6 mm gap between each, and the knuckle line is a separate ridge —
  // the shape has five hard edges in it instead of none.
  _gloveGeometry(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = []
    for (const side of [-1, 1]) {
      const palm = new THREE.SphereGeometry(0.0355, 12, 9)
      palm.scale(1.05, 1.42, 0.92)
      palm.translate(side * (this.RX + 0.007), -0.002, 0.019)
      parts.push(palm)
      // Knuckle ridge, just proud of the palm.
      const knuck = new THREE.CapsuleGeometry(0.0125, 0.052, 4, 8)
      knuck.rotateX(Math.PI / 2)
      knuck.rotateZ(0.1 * side)
      knuck.translate(side * (this.RX + 0.006), 0.006, 0.034)
      parts.push(knuck)
      // Fingers, curling over the FRONT face of the rim and clear of the palm.
      for (let i = 0; i < 4; i++) {
        const len = 0.034 - Math.abs(i - 1.2) * 0.004
        const f = new THREE.CapsuleGeometry(0.0098, len, 4, 8)
        f.rotateZ(Math.PI / 2)
        f.rotateY(-side * 0.18)
        f.translate(side * (this.RX - 0.004), 0.028 - i * 0.0205, 0.0455)
        parts.push(f)
        // Fingertip, tucked back toward the driver behind the rim.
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

  // Mirror stalks + housings, pulled inboard and forward — see the class note.
  //
  // THE STALK RUNS UNDER THE GLASS, NEVER ACROSS IT. An arm from the tub rim to
  // the CENTRE of the housing is 20 cm nearer the eye than the glass, so it
  // projects bigger than the mirror it carries and cuts the reflection in half
  // (shots/_cx-mirrorR.png). It is now 14 x 22 mm and lands on the
  // bottom-inboard corner.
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
      // A bezel, not a block: the housing may not be thicker than the glass is
      // wide or it silhouettes as a brick with a picture on it.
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

  // The glass has to FACE THE DRIVER, or the reflection is on the far side of an
  // opaque box. `chassis.buildMirrorGlass()` rotates its plane by PI, i.e. it
  // points its normal down the road — from the cockpit you see the back of it.
  // Here the normal is yawed `MIRROR_YAW` inboard of straight-back, which is a
  // real mirror's compromise: enough toward the eye to read, enough outboard to
  // be showing something other than the airbox.
  _mirrorGlassGeometry(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = []
    for (const side of [-1, 1]) {
      const g = new THREE.PlaneGeometry(0.074, 0.058)
      // Pick this mirror's window out of the shared rear pass and FLIP it.
      // A rearward camera's own right hand is the car's left, so its right half
      // (u 0.5..1) holds the back-LEFT world. The left mirror therefore reads
      // u' = 1 - u/2 (its outboard edge takes the widest left angle) and the
      // right mirror u' = 0.5 - u/2. Both run backwards, which is the lateral
      // inversion that makes a mirror a mirror instead of a rear-facing screen.
      const uv = g.attributes.uv
      const base = side < 0 ? 1.0 : 0.5
      for (let i = 0; i < uv.count; i++) uv.setX(i, base - uv.getX(i) * 0.5)
      uv.needsUpdate = true
      g.rotateY(-side * MIRROR_YAW)
      // 8 mm proud along the glass normal — 5 mm clear of the bezel face, which
      // is enough to beat the depth test and not enough to read as a slab.
      g.translate(
        MIRROR_X * side - side * Math.sin(MIRROR_YAW) * 0.008,
        MIRROR_Y,
        MIRROR_Z + Math.cos(MIRROR_YAW) * 0.008,
      )
      parts.push(g)
    }
    return mergeGeometries(parts)
  }

  // mirror pass

  // Build the mirror target the first time a renderer is reachable. Returns null
  // for ever if there is none (a headless unit test), and the painted fallback
  // stays bound — the cockpit must never come up with two black holes in it.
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
    // Scene-linear radiance. NOT sRGB: this is a radiance buffer that the one
    // exposure path downstream will tonemap, not an authored image.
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

  // One rearward pass into the shared target. `scene` is the live scene, and the
  // car's rigid transform places the lens.
  //
  // WHAT IS HIDDEN AND WHY. The interior itself (so the glass cannot see its own
  // stalks) and every `Points` cloud in the scene: `fx/particles.js` sizes its
  // sprites with `uPixelScale = viewportHeight / 2 tan(fov/2)`, a uniform set for
  // the MAIN viewport, so at 112 px tall every spark would draw eight times too
  // big. That is a viewport-scale defect, not a layer exclusion — everything with
  // a world-space size renders exactly as it does in the main frame.
  renderMirror(
    scene: THREE.Object3D,
    position: THREE.Vector3,
    quaternion: THREE.Quaternion,
  ): void {
    if (!this.mirror) return // live switch, for A/B and low spec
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

    // Re-walk every ~10 s of cockpit time: weather states build their own pools
    // late, and a sprite cloud that appears after the first walk would otherwise
    // never be excluded.
    if (!this._mirrorHide || this._mirrorTick % 600 === 0) {
      this._mirrorHide = []
      const hide = this._mirrorHide
      scene.traverse((n) => {
        if (isPoints(n)) hide.push(n)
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
    // Reuse the frame's own cascade instead of re-rendering four shadow maps for
    // 32 k pixels. This is the single biggest reason the pass is nearly free.
    r.shadowMap.autoUpdate = false
    r.setRenderTarget(rt)
    r.render(scene, cam)
    r.setRenderTarget(prevRT)
    r.shadowMap.autoUpdate = prevAuto

    this.group.visible = wasGroup
    this.visor.visible = wasVisor
    for (let i = 0; i < hidden.length; i++) hidden[i].visible = true
  }

  // runtime

  // Ride the live eye mount. Everything in here was authored against
  // `AUTHOR_EYE`; this keeps the wheel, the hands and the mirrors at the frame
  // fractions they were tuned for whatever seat height the rig is using.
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

  /** Pose the whole prop from the car's rigid transform. */
  pose(position: THREE.Vector3, quaternion: THREE.Quaternion): void {
    this.group.position.copy(position)
    this.group.quaternion.copy(quaternion)
    this.group.updateMatrix()
    this.group.updateMatrixWorld(true)
  }

  // Steering, shift lights and the dash screen. `steerNorm` is the -1..1 control
  // value; 1.55 rad of wheel for full lock is about what an F1 rack gives.
  update(
    dt: number,
    telemetry: CameraTelemetry | null | undefined,
    steerNorm: number | undefined,
  ): void {
    this.wheel.rotation.z = -clamp(steerNorm ?? 0, -1, 1) * 1.55
    this.wheel.updateMatrix()

    // Aim each forearm at its (now rotated) grip, in car-local space.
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
    const lit = Math.round(clamp((rpm - 0.52) / 0.44, 0, 1) * 15)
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
      const tt =
        telemetry && telemetry.tyreTemp && telemetry.tyreTemp.length
          ? Math.round(
              (telemetry.tyreTemp[0] +
                telemetry.tyreTemp[1] +
                telemetry.tyreTemp[2] +
                telemetry.tyreTemp[3]) /
                4,
            )
          : 0
      const key = `${telemetry?.gear ?? 0}|${kph}|${lit}|${telemetry?.drs ? 1 : 0}|${Math.round((telemetry?.ers ?? 0) * 20)}|${tt}`
      if (key !== this._screenKey) {
        this._screenKey = key
        _paintDash(this.screenCanvas, telemetry, rpm)
        this.screenTex.needsUpdate = true
      }
    }
  }

  // Fit the helmet aperture to the live lens. Sized from the ACTUAL fov and
  // aspect every frame, so it cuts the same fraction of frame height whatever
  // the speed-coupled FOV is doing.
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
      if (isMesh(n)) n.geometry.dispose()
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

// canvases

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

// 15-LED shift strip: green, red, then the blue "shift NOW" pair.
//
// AN UNLIT LED IS NEUTRAL. Painting the dark segments in their own hue (dark
// red, dark blue) tells the viewer the colour of a light that is switched off,
// which no real dashboard does: a dead LED is a grey lens over a black
// cavity. They are now 0x1a1a1a with a hairline of the live hue at the very
// bottom of the lens, which is the amount of tint an unlit coloured diffuser
// actually shows.
function _paintLeds(canvas: HTMLCanvasElement, lit: number): void {
  const g = canvas.getContext('2d')!
  const W = canvas.width,
    H = canvas.height
  g.clearRect(0, 0, W, H)
  g.fillStyle = '#050506'
  g.fillRect(0, 0, W, H)
  const n = 15
  const pad = 3
  const cell = (W - pad * 2) / n
  for (let i = 0; i < n; i++) {
    const on = i < lit
    const hue = i < 5 ? '#2bff6a' : i < 11 ? '#ff2f22' : '#5fa8ff'
    const x = pad + i * cell
    // 0x33, not 0x1a, for one measured reason: this canvas is an sRGB EMISSIVE
    // map at intensity 2.1 and nothing else lights it, so 0x1a lands at 0.010
    // linear x 2.1 = 0.022 — black. 0x33 is 0.033 x 2.1 = 0.070, which is the
    // value a grey lens over a dead LED actually returns, and still 30x under the
    // lit segment.
    g.fillStyle = on ? hue : '#333336'
    g.fillRect(x + 0.8, 3, cell - 1.6, H - 6)
  }
}

// The wheel display: rpm bar, gear, speed, ERS, tyre temperature, DRS.
//
// IT HAS TO FILL ITS OWN BEZEL. The layout is now three bands over the full
// 336 x 200: rpm across the top, the two numbers the driver actually reads in
// the middle at maximum size, and a status strip along the bottom. Every value
// comes from `vehicle.telemetry`; nothing here is invented, because a readout
// that does not move is a sticker.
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

  // --- rpm bar, full width -------------------------------------------------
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

  // --- gear (left) ---------------------------------------------------------
  const gear = tm?.gear ?? 0
  g.fillStyle = '#f2f5fb'
  g.textAlign = 'center'
  g.font = '700 96px ui-monospace, Menlo, monospace'
  g.fillText(gear <= 0 ? 'N' : String(gear), 58, 96)

  // Column rule: the panel is two instruments, and a hairline is what says so.
  g.fillStyle = '#1b2532'
  g.fillRect(112, 48, 2, 96)

  // --- speed (right) -------------------------------------------------------
  g.textAlign = 'right'
  g.font = '700 62px ui-monospace, Menlo, monospace'
  g.fillStyle = '#dfe6f2'
  g.fillText(String(Math.round(tm?.speedKph ?? 0)), W - 12, 88)
  g.font = '600 17px ui-monospace, Menlo, monospace'
  g.fillStyle = '#7c8798'
  g.fillText('KM/H', W - 12, 124)

  // --- status strip --------------------------------------------------------
  // ERS on the left with its own label, tyre temperature on the right, and the
  // DRS pill between them so the middle of the panel is never empty.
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
    let t = 0
    for (let i = 0; i < temps.length; i++) t += temps[i]
    t /= temps.length
    g.textAlign = 'right'
    g.font = '600 15px ui-monospace, Menlo, monospace'
    g.fillStyle = '#7c8798'
    g.fillText('TYRE', W - 62, 168)
    g.font = '700 22px ui-monospace, Menlo, monospace'
    // Cold blue -> working white -> overheating amber, the way a real strategy
    // display colours it. 90-110 C is the window for a slick.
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

// What the mirror shows: sky over a road that recedes to a vanishing point, a
// barrier line, and one car back there. Painted rather than rendered — an 8 cm
// mirror at 0.6 m is 40 px on a 900p frame, and a second render pass for 40 px
// would be the most expensive pixels in the game.
//
// KEEP IT DIM. It is a value against black carbon, not a light source: the sky
// band tops out at sRGB 170 (the real sky in frame is ~205) because a mirror
// loses light, and nothing in here may approach the bloom threshold.
function _mirrorCanvas(fullW: number, h: number): HTMLCanvasElement {
  const half = _mirrorHalfCanvas(Math.round(fullW / 2), h)
  const c = _canvas(fullW, h)
  const g = c.getContext('2d')!
  // Same two-window layout as the live target, so one set of glass UVs serves
  // both paths. The painted scene is symmetric enough that the flip is moot.
  g.drawImage(half, 0, 0)
  g.drawImage(half, Math.round(fullW / 2), 0)
  return c
}

function _mirrorHalfCanvas(w: number, h: number): HTMLCanvasElement {
  const c = _canvas(w, h)
  const g = c.getContext('2d')!
  const hz = h * 0.42 // horizon
  const sky = g.createLinearGradient(0, 0, 0, hz)
  sky.addColorStop(0, '#5b7ba6')
  sky.addColorStop(0.72, '#8fa8c6')
  sky.addColorStop(1, '#aab9cb')
  g.fillStyle = sky
  g.fillRect(0, 0, w, hz)
  // Road: a trapezoid narrowing to the vanishing point, with the verge either
  // side. The taper is what makes it read as distance rather than as a stripe.
  const road = g.createLinearGradient(0, hz, 0, h)
  road.addColorStop(0, '#5a5d64')
  road.addColorStop(1, '#3a3c42')
  g.fillStyle = '#4a5340' // verge
  g.fillRect(0, hz, w, h - hz)
  g.fillStyle = road
  g.beginPath()
  g.moveTo(w * 0.4, hz)
  g.lineTo(w * 0.62, hz)
  g.lineTo(w * 1.18, h)
  g.lineTo(w * -0.18, h)
  g.closePath()
  g.fill()
  // Edge lines. Two converging whites are what makes 90 px of grey read as a
  // road going away from you rather than as a grey wedge.
  g.strokeStyle = '#c8ccd2'
  g.lineWidth = Math.max(1, w * 0.012)
  g.beginPath()
  g.moveTo(w * 0.415, hz + 1)
  g.lineTo(w * -0.1, h)
  g.moveTo(w * 0.605, hz + 1)
  g.lineTo(w * 1.1, h)
  g.stroke()
  // Barrier / hoarding band on the horizon.
  g.fillStyle = '#7c8391'
  g.fillRect(0, hz - h * 0.055, w, h * 0.055)
  g.fillStyle = '#2f3238'
  g.fillRect(0, hz - h * 0.012, w, h * 0.012)
  // A car, mid-distance, slightly off the centreline. Read from the top down:
  // two black tyres with ROAD between them, a body, a lit engine cover line and
  // the rain light. A single dark rectangle is a smudge, not a car.
  const cx = w * 0.6,
    cy = hz + h * 0.3,
    cw = w * 0.3,
    ch = h * 0.2
  g.fillStyle = '#101114'
  g.fillRect(cx - cw * 0.62, cy - ch * 0.3, cw * 0.3, ch * 0.92)
  g.fillRect(cx + cw * 0.32, cy - ch * 0.3, cw * 0.3, ch * 0.92)
  g.fillStyle = '#2b2f36'
  g.fillRect(cx - cw * 0.34, cy - ch * 0.1, cw * 0.68, ch * 0.72)
  g.fillStyle = '#454b55' // engine cover, catching the sky
  g.fillRect(cx - cw * 0.16, cy - ch * 0.62, cw * 0.32, ch * 0.54)
  g.fillStyle = '#6d747f' // rear wing plane
  g.fillRect(cx - cw * 0.44, cy - ch * 0.66, cw * 0.88, ch * 0.13)
  g.fillStyle = '#b4261c' // rain light
  g.fillRect(cx - cw * 0.05, cy + ch * 0.16, cw * 0.1, ch * 0.16)
  // Soften everything: a mirror this size in a vibrating car is never sharp.
  g.globalAlpha = 0.5
  g.filter = 'blur(1.6px)'
  g.drawImage(c, 0, 0)
  g.filter = 'none'
  g.globalAlpha = 1
  return c
}

// TONE of the helmet shell inside the aperture — an sRGB `map`, paired with the
// alpha mask below. Black at the crown, ramping to a soft grey along the lip,
// with the temples kept darker than the centre so the opening reads as a curved
// shell and not as a gradient wipe. The values are deliberately low: multiplied
// by an alpha that is already falling away, the lip peaks around L=26 in the
// final frame, which is a shadowed dark-grey shell, not a lit one.
function _visorLidCanvas(size: number): HTMLCanvasElement {
  const c = _canvas(size, size)
  const g = c.getContext('2d')!
  const img = g.createImageData(size, size)
  const d = img.data
  for (let y = 0; y < size; y++) {
    const up = 1 - y / (size - 1)
    // 1 at the crown, 0 at the lip: the shell turns away from the sky as it
    // climbs, so the skylight it catches falls off the same way.
    const lit = clamp((0.995 - up) / 0.11, 0, 1)
    for (let x = 0; x < size; x++) {
      const lat = Math.abs(x / (size - 1) - 0.5) * 2
      const v = lit * lit * (1 - lat * lat * 0.55)
      const o = (y * size + x) * 4
      d[o] = Math.round(clamp(v * 0.72, 0, 1) * 255)
      d[o + 1] = Math.round(clamp(v * 0.75, 0, 1) * 255)
      d[o + 2] = Math.round(clamp(v * 0.86, 0, 1) * 255)
      d[o + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
  return c
}

/**
 * Helmet aperture mask. Alpha 1 = opaque helmet, 0 = the driver's view. Only the
 * TOP edge and the upper corners are cut: a full aperture turns the shot into a
 * letterbox, and the bottom of frame already has the wheel in it.
 */
function _visorCanvas(size: number): HTMLCanvasElement {
  const c = _canvas(size, size)
  const g = c.getContext('2d')!
  const img = g.createImageData(size, size)
  const d = img.data
  for (let y = 0; y < size; y++) {
    // v = 0 at the TOP of the plane in UV space (PlaneGeometry uv y = 1 at top),
    // so build against `up` = 1 at the frame top.
    const up = 1 - y / (size - 1)
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1)
      const lat = Math.abs(u - 0.5) * 2 // 0 centre, 1 edge
      // Brow line: level in the middle, dropping toward the temples. Deliberately
      // shallow — a hard corner wedge on top reads as a windscreen header rail, not
      // as the edge of a helmet. 0.905/0.085 put the fully-opaque line at up 0.990
      // and the clear line at 0.905, i.e. a band across the top 9.5 % of frame with
      // a 7.6 % ramp under it. Raising the brow 1.3 % of frame height and tightening
      // the ramp gives the same helmet read out of a shallower band.
      const brow = 0.918 - lat * lat * 0.075
      let a = clamp((up - brow) / 0.072, 0, 1)
      // A soft corner rounding, so the aperture is an opening and not a bar.
      const corner =
        clamp((up - 0.74) / 0.24, 0, 1) * clamp((lat - 0.8) / 0.2, 0, 1)
      a = Math.max(a, corner * corner * 0.9)
      const o = (y * size + x) * 4
      const v = Math.round(clamp(a, 0, 1) * 255)
      d[o] = d[o + 1] = d[o + 2] = v
      d[o + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
  return c
}
