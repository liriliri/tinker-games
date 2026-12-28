import type { DetailLevel } from '../types'
import { WheelMaterialFactory } from './materials'
import { assets } from '../assets'
import { mergeGeometries } from '../../../../../lib/models/geometry'
import { clamp } from '../../../../../lib/math'
import { hashSeed, makeRng } from '../../../../../lib/textures/noise'
import { setEnvGain } from '../materials/environment'
import {
  buildBandGeometry,
  buildLowRimGeometry,
  buildMarbleGeometry,
  buildRimBarrelGeometry,
  buildRimFlangeGeometry,
  buildTyreGeometry,
  buildWheelCoverGeometry,
  buildWheelNutGeometry,
  coverPlaneX,
  mirrorU,
} from './geometry'
import {
  type CornerSpec,
  type Wheel,
  type WheelLink,
  type WheelMaterials,
  type WheelOptions,
} from './types'
import {
  BRAKE_FLOOR,
  COMPOUNDS,
  DISC_SOAK,
  RIM_RADIUS,
  TYRE_HALF_WIDTH_FRONT,
  TYRE_HALF_WIDTH_REAR,
  TYRE_RADIUS,
  TYRE_SQUASH_STATIC,
  tyreBulge,
  V_TREAD_IN,
  V_TREAD_OUT,
  bandColour,
  profileAtV,
  tyreMaps,
} from './tyre'
import * as THREE from 'three'

import {
  buildBrakeDiscGeometry,
  buildCaliperGeometry,
  buildBrakeDuctGeometry,
  applyHeat,
} from './brakes'
import {
  buildUprightGeometry,
  buildAeroLinkGeometry,
  _a,
  _b,
  _up,
  orientLink,
} from './suspension'

function tyreGeometry(
  halfWidth: number,
  side: number,
  detail: DetailLevel,
  segments?: number,
) {
  const key = segments === undefined
    ? `wheels/tyre/${halfWidth}/slick/${detail}`
    : `wheels/tyre/${halfWidth}/slick/${detail}/segments-${segments}`
  const base = assets.geometry(key, () =>
    buildTyreGeometry(halfWidth, detail, segments),
  )
  return side > 0 ? base : assets.geometry(`${key}/m`, () => mirrorU(base))
}

// All per-wheel arrays use front left, front right, rear left, rear right.
export class WheelSet {
  materials: WheelMaterials
  opts: WheelOptions
  group: THREE.Group
  wheels: Wheel[]
  compound: string
  steerAngle: number
  blur: number
  pickup: number
  high: boolean
  tyreMaterials: THREE.MeshPhysicalMaterial[]
  discMaterials: THREE.MeshPhysicalMaterial[]
  ductMaterials: THREE.MeshPhysicalMaterial[]
  private readonly factory: WheelMaterialFactory
  _autoBlur?: number
  _blurOverride?: number
  _restoreBrakeHeat?: () => void

  constructor(materials: WheelMaterials, opts: WheelOptions) {
    this.materials = materials
    this.factory = new WheelMaterialFactory(materials)
    this.opts = opts
    this.group = new THREE.Group()
    this.group.name = 'Wheels'
    this.wheels = []
    this.compound = 'soft'
    this.steerAngle = 0
    this.blur = 0
    this.pickup = 0.3
    const detail = opts.detail ?? 'high'
    this.high = detail === 'high'

    const high = this.high
    const maps = tyreMaps(this.compound)

    const geoKey = (n: string): string => `wheels/${n}`

    this.tyreMaterials = []
    this.discMaterials = []
    this.ductMaterials = []

    const corners: CornerSpec[] = [
      { front: true, side: -1, z: opts.frontZ, track: opts.frontTrack },
      { front: true, side: 1, z: opts.frontZ, track: opts.frontTrack },
      { front: false, side: -1, z: opts.rearZ, track: opts.rearTrack },
      { front: false, side: 1, z: opts.rearZ, track: opts.rearTrack },
    ]

    for (const c of corners) {
      const hw = c.front ? TYRE_HALF_WIDTH_FRONT : TYRE_HALF_WIDTH_REAR
      const hubX = (c.side * c.track) / 2
      const travelPivot = new THREE.Group()
      travelPivot.position.set(hubX, TYRE_RADIUS - TYRE_SQUASH_STATIC, c.z)
      const steerPivot = new THREE.Group()
      const spinGroup = new THREE.Group()
      travelPivot.add(steerPivot)
      steerPivot.add(spinGroup)
      this.group.add(travelPivot)

      const { tyreMat, deformation } = this.factory.makeTyre(maps, hw)
      this.tyreMaterials.push(tyreMat)
      const tyre = new THREE.Mesh(tyreGeometry(hw, c.side, detail), tyreMat)
      tyre.scale.x = c.side // v = 1 (the lettered bead) always faces out
      tyre.castShadow = true
      tyre.receiveShadow = true
      spinGroup.add(tyre)

      const bandMat = this.factory.band(this.compound)
      const band = new THREE.Mesh(
        assets.geometry(geoKey(`band/${hw}/${detail}`), () =>
          buildBandGeometry(hw, detail),
        ),
        bandMat,
      )
      band.scale.x = c.side
      spinGroup.add(band)

      if (high) {
        const barrel = new THREE.Mesh(
          assets.geometry(geoKey(`barrel/${hw}`), () =>
            buildRimBarrelGeometry(hw),
          ),
          materials.darkMetal,
        )
        barrel.scale.x = c.side
        spinGroup.add(barrel)

        const cover = new THREE.Mesh(
          assets.geometry(geoKey(`cover/${hw}`), () =>
            buildWheelCoverGeometry(hw),
          ),
          this.factory.cover(),
        )
        cover.scale.x = c.side
        spinGroup.add(cover)

        const flange = new THREE.Mesh(
          assets.geometry(geoKey(`flange/${hw}`), () =>
            buildRimFlangeGeometry(hw),
          ),
          this.factory.flange(),
        )
        flange.scale.x = c.side
        spinGroup.add(flange)

        const nut = new THREE.Mesh(
          assets.geometry(geoKey(`nut/${hw}`), () => buildWheelNutGeometry(hw)),
          this.factory.nut(),
        )
        nut.scale.x = c.side
        spinGroup.add(nut)
      } else {
        const rim = new THREE.Mesh(
          assets.geometry(geoKey(`rim/${detail}/${hw}`), () =>
            detail === 'low'
              ? buildLowRimGeometry(hw)
              : mergeGeometries([
                  buildRimBarrelGeometry(hw),
                  buildWheelCoverGeometry(hw),
                  buildWheelNutGeometry(hw),
                  buildRimFlangeGeometry(hw),
                ]),
          ),
          this.factory.cover(),
        )
        rim.scale.x = c.side
        spinGroup.add(rim)
      }

      let discMat = null
      if (detail !== 'low') {
        discMat = this.factory.disc()
        this.discMaterials.push(discMat)
        const disc = new THREE.Mesh(
          assets.geometry(geoKey(`disc/${detail}`), () =>
            buildBrakeDiscGeometry(detail),
          ),
          discMat,
        )
        disc.scale.x = c.side
        spinGroup.add(disc)

        const upright = new THREE.Mesh(
          assets.geometry(geoKey(`upright/${c.front}`), () =>
            buildUprightGeometry(c.front),
          ),
          materials.titanium,
        )
        upright.position.x = -c.side * 0.055
        steerPivot.add(upright)

        const caliper = new THREE.Mesh(
          assets.geometry(geoKey(`caliper/${c.side}`), () =>
            buildCaliperGeometry(c.side),
          ),
          materials.caliper,
        )
        steerPivot.add(caliper)

        const ductMat = this.factory.duct(c.side)
        this.ductMaterials.push(ductMat)
        const duct = new THREE.Mesh(
          assets.geometry(geoKey(`duct/${c.side}/${c.front}/${high}`), () =>
            buildBrakeDuctGeometry(c.side, c.front, high, hw),
          ),
          ductMat,
        )
        steerPivot.add(duct)
      }

      let marbles: THREE.InstancedMesh | null = null
      let blurPlane: THREE.Mesh | null = null
      if (high) {
        const MARBLES = 34
        marbles = new THREE.InstancedMesh(
          assets.geometry(geoKey('marble'), buildMarbleGeometry),
          this.factory.marble(),
          MARBLES,
        )
        marbles.frustumCulled = false
        const rng = makeRng(hashSeed(`marbles/${c.front}/${c.side}`))
        marbles.userData.slots = []
        for (let i = 0; i < MARBLES; i++) {
          const a = rng() * Math.PI * 2
          const v =
            rng() > 0.5
              ? V_TREAD_OUT + 0.015 + rng() * 0.085
              : V_TREAD_IN - 0.015 - rng() * 0.085
          const [r, aF] = profileAtV(v)
          marbles.userData.slots.push({
            x: aF * hw * 1.02,
            y: Math.cos(a) * (r + 0.004),
            z: Math.sin(a) * (r + 0.004),
            s: 0.008 + rng() * 0.014,
          })
        }
        spinGroup.add(marbles)

        blurPlane = new THREE.Mesh(
          assets.geometry(
            geoKey('blurPlane'),
            () => new THREE.PlaneGeometry(RIM_RADIUS * 2, RIM_RADIUS * 2),
          ),
          this.factory.blur(),
        )
        blurPlane.rotation.y = Math.PI / 2
        blurPlane.position.x = c.side * (coverPlaneX(hw) + 0.026)
        blurPlane.visible = false
        steerPivot.add(blurPlane)
      }

      const links = high ? this._cornerLinks(c) : []
      let linkMeshes: THREE.Mesh[] | null = null
      if (high) {
        const linkGeo = (chord: number, thick: number): THREE.BufferGeometry =>
          assets.geometry(geoKey(`link/${chord}/${thick}`), () =>
            buildAeroLinkGeometry(chord, thick),
          )
        linkMeshes = links.map((l) => {
          const m = new THREE.Mesh(
            linkGeo(l.chord, l.thick),
            this.factory.link(),
          )
          m.castShadow = true
          this.group.add(m)
          return m
        })
      }

      this.wheels.push({
        front: c.front,
        side: c.side,
        hubX,
        z: c.z,
        halfWidth: hw,
        restY: TYRE_RADIUS - TYRE_SQUASH_STATIC,
        travelPivot,
        steerPivot,
        spinGroup,
        links,
        linkMeshes,
        tyre,
        deformation,
        tyreMat,
        discMat,
        marbles,
        blurPlane,
        spin: 0,
        prevSpin: 0,
        travel: 0,
        squash: TYRE_SQUASH_STATIC,
      })
    }

    if (!high) this._buildStaticLinkage(detail === 'low')

    if (high) this.setRubberPickup(this.pickup)
    this.setTyreTemp([85, 85, 85, 85])
    if (detail === 'low') return
    this.setBrakeGlow(0)
    if (high) for (const w of this.wheels) this._updateLinks(w)

    // Route the shared brake hook to the per-wheel materials until disposal.
    const sharedSetBrakeHeat = materials.setBrakeHeat.bind(materials)
    this._restoreBrakeHeat = () => {
      materials.setBrakeHeat = sharedSetBrakeHeat
    }
    materials.setBrakeHeat = (t) => {
      sharedSetBrakeHeat(t)
      this.setBrakeGlow(t)
    }
  }

  _cornerLinks(c: Pick<CornerSpec, 'front' | 'side' | 'z'>): WheelLink[] {
    const zi = c.z
    if (!c.front) {
      const upperJoint = new THREE.Vector3(-c.side * 0.065, 0.132, 0)
      const lowerJoint = new THREE.Vector3(-c.side * 0.065, -0.132, 0)
      // The paired arms converge on the upright. Keep the aft lower
      // pickup on the gearbox above the diffuser as the wheel droops.
      return [
        {
          a: new THREE.Vector3(c.side * 0.14, 0.46, zi - 0.31),
          b: upperJoint,
          chord: 0.052,
          thick: 0.017,
        },
        {
          a: new THREE.Vector3(c.side * 0.065, 0.426, zi + 0.25),
          b: upperJoint,
          chord: 0.052,
          thick: 0.017,
        },
        {
          a: new THREE.Vector3(c.side * 0.14, 0.218, zi - 0.31),
          b: lowerJoint,
          chord: 0.058,
          thick: 0.019,
        },
        {
          a: new THREE.Vector3(c.side * 0.045, 0.32, zi + 0.26),
          b: lowerJoint,
          chord: 0.058,
          thick: 0.019,
        },
        {
          a: new THREE.Vector3(c.side * 0.078, 0.334, zi + 0.19),
          b: new THREE.Vector3(-c.side * 0.065, -0.03, 0.09),
          chord: 0.034,
          thick: 0.012,
        },
        {
          a: new THREE.Vector3(c.side * 0.125, 0.252, zi - 0.22),
          b: new THREE.Vector3(-c.side * 0.14, 0.108, -0.018),
          chord: 0.038,
          thick: 0.013,
        },
      ]
    }

    const inX = c.side * 0.215
    const outX = -c.side * 0.075
    return [
      {
        a: new THREE.Vector3(inX * 0.8, 0.352, zi - 0.335),
        b: new THREE.Vector3(outX, 0.128, -0.02),
        chord: 0.062,
        thick: 0.02,
      },
      {
        a: new THREE.Vector3(inX * 0.8, 0.34, zi + 0.355),
        b: new THREE.Vector3(outX, 0.128, 0.02),
        chord: 0.062,
        thick: 0.02,
      },
      {
        a: new THREE.Vector3(inX, 0.118, zi - 0.36),
        b: new THREE.Vector3(outX, -0.14, -0.022),
        chord: 0.072,
        thick: 0.024,
      },
      {
        a: new THREE.Vector3(inX, 0.112, zi + 0.385),
        b: new THREE.Vector3(outX, -0.14, 0.022),
        chord: 0.072,
        thick: 0.024,
      },
      {
        a: new THREE.Vector3(inX * 0.86, 0.205, zi - 0.245),
        b: new THREE.Vector3(outX - c.side * 0.01, -0.03, -0.092),
        chord: 0.048,
        thick: 0.015,
        steers: true,
      },
      {
        a: new THREE.Vector3(inX * 0.62, 0.43, zi + 0.235),
        b: new THREE.Vector3(outX - c.side * 0.01, -0.128, 0.005),
        chord: 0.052,
        thick: 0.017,
      },
    ]
  }

  _buildStaticLinkage(low: boolean): void {
    const { frontZ, rearZ, frontTrack, rearTrack } = this.opts
    const geo = assets.geometry(
      `wheels/linkage/${low ? 'low' : 'medium'}/${frontZ}/${rearZ}/${frontTrack}/${rearTrack}`,
      () => {
        const parts = []
        const scratch = new THREE.Object3D()
        for (const w of this.wheels) {
          for (const l of this._cornerLinks(w)) {
            const g = low
              ? new THREE.BoxGeometry(l.thick, 1, l.chord).translate(0, 0.5, 0)
              : buildAeroLinkGeometry(l.chord, l.thick)
            _a.copy(l.a)
            _b.copy(l.b).add(w.travelPivot.position)
            orientLink(scratch, _a, _b)
            scratch.updateMatrix()
            g.applyMatrix4(scratch.matrix)
            parts.push(g)
          }
        }
        return mergeGeometries(parts)
      },
    )
    const m = new THREE.Mesh(geo, this.factory.link())
    m.castShadow = true
    this.group.add(m)
  }

  private _updateLinks(w: Wheel, steerOnly = false): void {
    if (!w.linkMeshes) return
    const hub = w.travelPivot.position
    for (let i = 0; i < w.links.length; i++) {
      const l = w.links[i]
      if (steerOnly && !l.steers) continue
      _a.copy(l.a)
      _b.copy(l.b)
      if (l.steers) _b.applyAxisAngle(_up, w.steerPivot.rotation.y)
      _b.add(hub)
      orientLink(w.linkMeshes[i], _a, _b)
    }
  }

  setSteer(rad: number): void {
    if (this.steerAngle === rad) return
    this.steerAngle = rad
    for (const w of this.wheels) {
      if (!w.front) continue
      const ack =
        1 +
        (w.side === Math.sign(rad) ? 0.14 : -0.1) *
          Math.min(1, Math.abs(rad) * 4)
      w.steerPivot.rotation.y = -rad * ack
      if (this.high) this._updateLinks(w, true)
    }
  }

  setSpin(angles: number[]): void {
    let fastest = 0
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i]
      // Forward is local -Z, so positive travel rolls around local -X.
      const angle = -angles[i]
      const d = Math.abs(angle - w.spin)
      w.prevSpin = w.spin
      w.spin = angle
      w.spinGroup.rotation.x = angle
      w.deformation.uSpin.value = angle
      if (d < 3) fastest = Math.max(fastest, d)
    }
    this._autoBlur = clamp((fastest - 0.55) / 1.5, 0, 1)
    if (this._blurOverride === undefined) this._applyBlur(this._autoBlur)
  }

  setSuspension(travel: number[]): void {
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i]
      if (w.travel === travel[i]) continue
      w.travel = travel[i]
      w.squash = clamp(TYRE_SQUASH_STATIC + travel[i] * 0.22, 0.0025, 0.02)
      w.travelPivot.position.y = TYRE_RADIUS - w.squash + travel[i]
      w.deformation.uSquash.value = w.squash
      w.deformation.uBulge.value = tyreBulge(w.squash)
      if (this.high) this._updateLinks(w)
    }
  }

  setCompound(compound: string): void {
    if (
      compound === this.compound ||
      !(COMPOUNDS as readonly string[]).includes(compound)
    )
      return
    this.compound = compound
    const maps = tyreMaps(compound)
    for (const m of this.tyreMaterials) {
      m.map = maps.map
      m.normalMap = maps.normalMap
      m.aoMap = m.roughnessMap = m.metalnessMap = maps.ormMap
      m.needsUpdate = true
    }
    this.factory.band(this.compound).color.copy(bandColour(compound))
  }

  setBrakeGlow(vals: number | number[]): void {
    for (let i = 0; i < this.discMaterials.length; i++) {
      const t =
        Math.max(
          clamp(typeof vals === 'number' ? vals : vals[i], 0, 1),
          BRAKE_FLOOR,
          DISC_SOAK,
        ) * (i < 2 ? 1.0 : 0.82)
      applyHeat(this.discMaterials[i], t)
      if (this.ductMaterials[i]) applyHeat(this.ductMaterials[i], t, false)
    }
  }

  setTyreSegments(segments: number): void {
    const detail = this.opts.detail ?? 'high'
    for (const wheel of this.wheels) {
      wheel.tyre.geometry = tyreGeometry(
        wheel.halfWidth,
        wheel.side,
        detail,
        segments,
      )
    }
  }

  setTyreTemp(temps: number[]): void {
    for (let i = 0; i < 4; i++) {
      const t = clamp((temps[i] - 70) / 65, 0, 1)
      const m = this.tyreMaterials[i]
      m.roughness = 1.0 - t * 0.15
      m.sheen = 0.13 + t * 0.16
      m.sheenRoughness = 0.84 - t * 0.22
      setEnvGain(m, 0.85, 1.15 + t * 0.75)
    }
  }

  setRubberPickup(t: number): void {
    this.pickup = clamp(t, 0, 1)
    if (!this.high) return
    const m = new THREE.Matrix4()
    for (const w of this.wheels) {
      if (!w.marbles) continue
      const slots = w.marbles.userData.slots
      for (let i = 0; i < slots.length; i++) {
        const sl = slots[i]
        const k = clamp(this.pickup * 1.4 - (i / slots.length) * 0.5, 0, 1)
        const size = sl.s * k
        m.makeScale(size, size, size).setPosition(sl.x, sl.y, sl.z)
        w.marbles.setMatrixAt(i, m)
      }
      w.marbles.instanceMatrix.needsUpdate = true
      w.marbles.visible = this.pickup > 0.02
    }
  }

  setWheelBlur(t: number | null | undefined): void {
    this._blurOverride =
      t === null || t === undefined ? undefined : clamp(t, 0, 1)
    this._applyBlur(this._blurOverride ?? this._autoBlur ?? 0)
  }

  _applyBlur(t: number): void {
    if (this.blur === t) return
    this.blur = t
    if (!this.factory.blurMaterial) return
    this.factory.blurMaterial.opacity = t * 0.55
    const on = t > 0.02
    for (const w of this.wheels) if (w.blurPlane) w.blurPlane.visible = on
  }

  update(): void {}

  dispose(): void {
    this._restoreBrakeHeat?.()
    for (const w of this.wheels) w.marbles?.dispose()
    for (const m of this.tyreMaterials) m.dispose()
    for (const m of this.discMaterials) m.dispose()
    for (const m of this.ductMaterials) m.dispose()
    this.factory.dispose()
  }
}

export function buildWheelSet(
  materials: WheelMaterials,
  opts: WheelOptions,
): WheelSet {
  const set = new WheelSet(materials, opts)
  opts.chassis?.add(set.group)
  return set
}
