import { FIXED_DT, type Engine } from './engine'
import * as THREE from 'three'
import { laneOffset } from '../track/circuit'
/** Deterministically pose the world for a named shot. Every shot resets the
 *  RNG-independent state it needs, so repeated captures of the same name
 *  produce identical frames. */
export async function capture(
  this: Engine,
  shot: string,
  frameIndex = 0,
): Promise<boolean> {
  this.pause()
  // A capture must never include the boot overlay (its fade needs wall time).
  document.getElementById('formula-loading')?.remove()
  this.captureShot = shot
  this.captureAutoDrive = true
  this.frozen = false
  this.frame = 0
  this.simTime = 0
  this._staticCam = null
  // A capture restages the field and teleports the camera: drop the temporal
  // history and live particles, or the first frames carry the last shot's tail.
  this._camCut = true
  this.postfx.resetHistory()
  this.particles.reset()
  // Rewind the whole simulation before staging anything (see DETERMINISTIC
  // CAPTURE): without this, capture N+1 inherits capture N's tyre
  // temperatures, fuel load, wear and every driver's PRNG stream.
  this.configureGrid(0, 0)
  this.input.reset()
  this.rig.lookBack = false
  this._restoreSim()

  const c = this.circuit
  const P = this.player.vehicle

  /** Speed the AI would actually be doing here — keeps the field stable. */
  const paceAt = (s: number): number =>
    this.field.profile[c.sampleIndex(s)] * 0.97

  /** Stage the whole field around the player: a few cars ahead (so the frame
   *  has depth) and the rest strung out behind, all at racing pace. */
  const put = (s: number, lateral: number, speed?: number): void => {
    const AHEAD = [17, 33, 54]
    // KEEP THE FIELD ON THE ROAD — see `laneOffset` in track/circuit.ts.
    this.field.cars.forEach((car, i) => {
      let off
      if (i === 0) off = 0
      else if (i <= AHEAD.length) off = AHEAD[i - 1]
      // ~19 m at racing pace is ~0.22 s — a close but readable timing tower.
      else off = -(14 + (i - AHEAD.length) * 19)
      const at = c.wrapS(s + off)
      const lat = i === 0 ? lateral : laneOffset(c, at, i % 2 ? 1 : -1)
      car.vehicle.reset({
        s: at,
        lateral: lat,
        speed: i === 0 ? (speed ?? paceAt(at)) : paceAt(at),
      })
    })
    void P
  }

  /** Stage a moving shot upstream of `s` so that after the harness's ~90
   *  warm frames (1.5 s) the car is actually AT the point we chose. */
  const lead = (s: number): number => c.wrapS(s - paceAt(s) * 1.45)

  /** A photogenic medium-fast corner: big enough radius to be taken at speed. */
  const findCorner = (): number => {
    let best = 0,
      bestSpeed = 0
    for (let i = 0; i < c.samples.length; i += 2) {
      const k = Math.abs(c.samples[i].curvature)
      if (k < 1 / 240 || k > 1 / 95) continue
      const v = this.field.profile[i]
      if (v > bestSpeed) {
        bestSpeed = v
        best = i
      }
    }
    return best * c.step
  }

  /**
   * PUT THE SUN WHERE THE SHOT NEEDS IT. A clock time alone does not decide
   * whether a frame has shadows in it; the BEARING of the sun relative to the
   * lens does. `grid` once photographed with literally no shadow on the
   * tarmac, and it was not the cascade ladder: at 10:24 the sun sat 173 deg
   * round from the camera — dead behind it — so every car's shadow fell along
   * the track and hid underneath its own caster (measured with
   * tools/_sunprobe.mjs).
   *
   * So author the bearing off the TRACK, not off the clock. `side` is which of
   * the driver's hands the sun stands over at `s` (+1 = right), which makes
   * shadows rake ACROSS the frame for any camera looking along the road.
   * Elevation still comes from the clock so the sky colour and the metered
   * exposure stay honest — only the compass bearing is a directorial choice.
   *
   * `skewDeg` rotates that bearing off the perpendicular. Dead square to the
   * road is right for a head-on shot but WRONG for a broadside one: a car seen
   * from the side with the sun square across the track throws its shadow along
   * its own 5.5 m length, underneath itself, and `tv` photographed with no
   * shadow for exactly that reason. Skewing puts the shadow diagonally out
   * from under the car where the lens can see it.
   */
  const stageSun = (
    hour: number,
    atS: number,
    side = 1,
    elevationDeg: number | null = null,
    skewDeg = 0,
  ): void => {
    // `?sunover=el,side,skew[,hour]` — sweep a shot's key light without an
    // edit/rebuild cycle. Any field may be `-` to keep the authored value.
    const ov = this._sunOverride
    if (ov) {
      if (ov[0] !== null) elevationDeg = ov[0]
      if (ov[1] !== null) side = ov[1]
      if (ov[2] !== null) skewDeg = ov[2]
      if (ov[3] !== null) hour = ov[3]
    }
    this.sky.setTimeOfDay(hour)
    const sm = c.sampleAt(atS)
    const k = THREE.MathUtils.degToRad(skewDeg) * side
    // Rotate `right` about +Y by the skew, staying in the ground plane.
    const x = sm.right.x * Math.cos(k) + sm.right.z * Math.sin(k)
    const z = -sm.right.x * Math.sin(k) + sm.right.z * Math.cos(k)
    const az = (Math.atan2(x * side, z * side) * 180) / Math.PI
    this.sky.setSun(elevationDeg ?? this.sky.elevation, az)
  }

  // Default look: mid-afternoon, dry, HUD off.
  this.sky.setTimeOfDay(15.2)
  this.weather.setState(this._weatherFlag ?? 'dry', { immediate: true })
  this.hud.setVisible(false)
  this.postfx.settings.dof.enabled = false
  this.postfx.settings.bloom.strength = 0.42
  this.postfx.settings.vignette = 0.32
  this.postfx.settings.flare = 0.32
  this.rig.orbitSpeed = 0

  // A corner with elevation and a good background, plus a long straight.
  const CORNER_S = c.wrapS(findCorner())
  const STRAIGHT_S = c.wrapS((c.drsZones[0]?.startS ?? 0) + 180)
  const HERO_S = c.wrapS(findCorner() + 260)

  switch (shot) {
    case 'cockpit':
      put(lead(CORNER_S), c.racingLineOffset(lead(CORNER_S)))
      this.rig.setMode('cockpit')
      break

    case 'tv':
      put(
        lead(c.wrapS(CORNER_S - 20)),
        c.racingLineOffset(lead(c.wrapS(CORNER_S - 20))),
      )
      // The clock's own bearing put the sun 22 deg off the lens axis: a world
      // feed straight into the sun, with everything showing the camera its
      // shaded side. A tower camera is broadside to the car, so the sun goes
      // three-quarter across the road (55 deg off square): the flank the lens
      // sees is lit, and the shadow rakes diagonally out from under the floor.
      stageSun(16.5, CORNER_S, +1, null, 55)
      this.rig.setMode('tv')
      // See the note in `updateVisuals`: a world feed is a long lens wide
      // open, and the shallow depth of field turns the foreground catch fence
      // from a hard black lattice into the grey veil a photograph shows.
      this.postfx.settings.dof.enabled = true
      this.postfx.settings.dof.aperture = 0.0009
      this.postfx.settings.dof.maxblur = 0.007
      break

    case 'beauty': {
      // Golden hour, keyed from the car's right — the side the hero rig orbits
      // to — so the flank the lens sees is the lit one and the shadow rakes
      // left of frame. At the clock's own 11 deg the car sat in the main
      // grandstand's shadow (a 15 m stand throws 75 m at that elevation) and
      // the frame had no contact shadow at all; 17 deg still reads as low sun.
      stageSun(17.6, HERO_S, +1, 17)
      put(HERO_S, 0, 0)
      this.frozen = true
      this.rig.setMode('hero')
      this.rig.orbitAngle = 0.72 // three-quarter front, from the car's right
      this.postfx.settings.dof.enabled = true
      this.postfx.settings.dof.focus = 8.8
      this.postfx.settings.dof.aperture = 0.0011
      this.postfx.settings.dof.maxblur = 0.008
      this.postfx.settings.bloom.strength = 0.55
      this.postfx.settings.flare = 0.5
      break
    }

    case 'wide':
      put(lead(CORNER_S), c.racingLineOffset(lead(CORNER_S)))
      // An elevated establishing shot looks DOWN on the cars, so the only
      // shadow it can see reaches out from under the floor. At the clock's
      // 36 deg a car throws 1.2 m — entirely inside its own 2 m width from
      // above — and the field read as decals on the tarmac. 26 deg doubles
      // that, and skewing 30 deg off square walks it past the front wing.
      stageSun(15.2, CORNER_S, -1, 26, 30)
      this.rig.setMode('wide')
      break

    case 'grid': {
      // Mid-morning, but raked ACROSS the grid rather than down it: at the
      // clock's own bearing every one of the twenty shadows fell along the
      // road and vanished under its own car. 38 deg is the trade — high
      // enough that the pit building and the main grandstand do not throw the
      // grid into shade, low enough that a car's shadow is 1.2x its own
      // height and reads as a contact shadow from 100 m.
      stageSun(10.4, c.gridSlot(0).s, +1, 38)
      this.field.cars.forEach((car, i) => {
        const slot = c.gridSlot(i)
        car.vehicle.reset({ s: slot.s, lateral: slot.lateral, speed: 0 })
      })
      this.frozen = true
      const g0 = c.gridSlot(0)
      // Behind the last row, elevated: the classic pre-start establishing shot.
      const eye = c.pointAt(c.wrapS(g0.s - 108), 0, 0)
      eye.y += 9.5
      const look = c.pointAt(c.wrapS(g0.s + 6), 0, 0)
      look.y += 1.0
      this._staticCam = { position: eye, lookAt: look, fov: 34 }
      break
    }

    case 'wheel': {
      put(HERO_S, 0, 0)
      this.frozen = true
      const car = this.player.model
      const hub = new THREE.Vector3(0.81, 0.36, -1.62)
        .applyQuaternion(P.quaternion)
        .add(P.position)
      const eye = hub
        .clone()
        .add(new THREE.Vector3(1.55, 0.42, -1.15).applyQuaternion(P.quaternion))
      this._staticCam = { position: eye, lookAt: hub, fov: 34 }
      this.postfx.settings.dof.enabled = true
      this.postfx.settings.dof.focus = eye.distanceTo(hub)
      this.postfx.settings.dof.aperture = 0.0038
      this.postfx.settings.dof.maxblur = 0.01
      void car
      break
    }

    case 'front': {
      this.sky.setTimeOfDay(16.8)
      put(HERO_S, 0, 0)
      this.frozen = true
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(P.quaternion)
      // Ahead of the nose, looking back down the centreline.
      const eye = P.position.clone().addScaledVector(fwd, 9.2)
      eye.y += 0.58
      const look = P.position.clone().addScaledVector(fwd, -0.4)
      look.y += 0.4
      this._staticCam = { position: eye, lookAt: look, fov: 30 }
      this.postfx.settings.dof.enabled = true
      this.postfx.settings.dof.focus = 9.2
      this.postfx.settings.dof.aperture = 0.0022
      break
    }

    case 'hud':
      put(lead(STRAIGHT_S), c.racingLineOffset(lead(STRAIGHT_S)))
      this.rig.setMode('chase')
      this.hud.setVisible(true)
      break

    case 'chase':
    default:
      put(lead(CORNER_S), c.racingLineOffset(lead(CORNER_S)))
      this.rig.setMode('chase')
      break
  }

  this.session._poseForCapture(shot)
  this.postfx.applySettings()
  this.lighting.syncToSky()
  this.lighting.refreshEnvironment()

  this.field.syncModels()
  this._target.speed = P.speed
  this._applyShotCamera(frameIndex)
  this.rig.snap()
  this.rig.update(FIXED_DT)
  // The rig knows its own subject distance; a rig-driven DOF shot should focus
  // there rather than on a hard-coded number that drifts when the camera moves.
  if (
    !this._staticCam &&
    this.postfx.settings.dof.enabled &&
    this.rig.focusDistance > 0.1
  ) {
    this.postfx.settings.dof.focus = this.rig.focusDistance
    this.postfx.applySettings()
  }
  this.field.syncModels()
  await this.settle()
  return true
}
