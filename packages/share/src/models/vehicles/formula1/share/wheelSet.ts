/**
 * The wheel set: four corners, their spin, heat and links.
 *
 * The wishbones, track rod and pushrod are unit-length aerofoil sections re-oriented every frame between a chassis-side pickup and an upright-side pickup, so the linkage genuinely follows the wheel.
 */

import { assets } from './assets'
import { mergeGeometries } from '../../../../lib/three/geometry'
import { clamp } from '../../../../lib/math'
import { hashSeed, makeRng } from '../../../../textures/share/noise'
import { setEnvGain } from './materialEnv'
import {
  COVER_OUTER,
  COVER_ROUGH_GLSL,
  COVER_SHADE_GLSL,
  DISC_BAND_IN,
  DISC_RADIUS,
  _a,
  _b,
  _up,
  applyHeat,
  blurTexture,
  buildAeroLinkGeometry,
  buildBandGeometry,
  buildBrakeDiscGeometry,
  buildBrakeDuctGeometry,
  buildCaliperGeometry,
  buildMarbleGeometry,
  buildRimBarrelGeometry,
  buildRimFlangeGeometry,
  buildTyreGeometry,
  buildUprightGeometry,
  buildWheelCoverGeometry,
  buildWheelNutGeometry,
  coverPlaneX,
  mirrorU,
  orientLink,
} from './wheelGeometry'
import {
  LINK_TEXTURE_KEYS,
  type CornerSpec,
  type TyreMaps,
  type Wheel,
  type WheelLink,
  type WheelMaterials,
  type WheelOptions,
} from './wheelTypes'
import {
  BRAKE_FLOOR,
  COMPOUNDS,
  DISC_SOAK,
  RIM_RADIUS,
  TYRE_HALF_WIDTH_FRONT,
  TYRE_HALF_WIDTH_REAR,
  TYRE_RADIUS,
  TYRE_SQUASH_STATIC,
  V_TREAD_IN,
  V_TREAD_OUT,
  WET_COMPOUNDS,
  bandColour,
  liveryBaseColour,
  profileAtV,
  tyreMaps,
} from './wheelTyre'
import * as THREE from 'three'
import { chainCompile } from '../../../../shaders/share/chainCompile'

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
  _tyreGeo: {
    front: THREE.BufferGeometry
    rear: THREE.BufferGeometry
    frontM: THREE.BufferGeometry
    rearM: THREE.BufferGeometry
  }
  _flangeMat?: THREE.MeshPhysicalMaterial
  _nutMat?: THREE.MeshPhysicalMaterial
  _bandMat?: THREE.MeshPhysicalMaterial
  _coverMat?: THREE.MeshPhysicalMaterial
  _linkMat?: THREE.MeshPhysicalMaterial
  _marbleMat?: THREE.MeshStandardMaterial
  _blurMat?: THREE.MeshBasicMaterial
  _autoBlur?: number
  _blurOverride?: number
  _restoreBrakeHeat?: () => void

  constructor(materials: WheelMaterials, opts: WheelOptions) {
    this.materials = materials
    this.opts = opts
    this.group = new THREE.Group()
    this.group.name = 'Wheels'
    this.wheels = []
    this.compound = 'soft'
    this.steerAngle = 0
    this.blur = 0
    this.pickup = 0.3
    this.high = (opts.detail ?? 'high') === 'high'

    const high = this.high
    const maps = tyreMaps(this.compound)

    const geoKey = (n: string): string => `wheels/${n}`
    const frontGeo = assets.geometry(
      geoKey(`tyre/${TYRE_HALF_WIDTH_FRONT}/slick`),
      () => buildTyreGeometry(TYRE_HALF_WIDTH_FRONT, false),
    )
    const rearGeo = assets.geometry(
      geoKey(`tyre/${TYRE_HALF_WIDTH_REAR}/slick`),
      () => buildTyreGeometry(TYRE_HALF_WIDTH_REAR, false),
    )
    const tyreGeo = {
      front: frontGeo,
      rear: rearGeo,
      frontM: assets.geometry(
        geoKey(`tyre/${TYRE_HALF_WIDTH_FRONT}/slick/m`),
        () => mirrorU(frontGeo),
      ),
      rearM: assets.geometry(
        geoKey(`tyre/${TYRE_HALF_WIDTH_REAR}/slick/m`),
        () => mirrorU(rearGeo),
      ),
    }
    this._tyreGeo = tyreGeo

    const marbleGeo = assets.geometry(geoKey('marble'), buildMarbleGeometry)

    // Per-corner tyre materials: each carries its own spin/squash/heat state.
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

      // --- tyre ----------------------------------------------------------
      const tyreMat = this._makeTyreMaterial(maps, hw)
      this.tyreMaterials.push(tyreMat)
      const tyre = new THREE.Mesh(
        c.side > 0
          ? tyreGeo[c.front ? 'front' : 'rear']
          : tyreGeo[c.front ? 'frontM' : 'rearM'],
        tyreMat,
      )
      tyre.scale.x = c.side // v = 1 (the lettered bead) always faces out
      tyre.castShadow = true
      tyre.receiveShadow = true
      spinGroup.add(tyre)

      const bandMat = this._bandMaterial()
      const band = new THREE.Mesh(
        assets.geometry(geoKey(`band/${hw}`), () => buildBandGeometry(hw)),
        bandMat,
      )
      band.scale.x = c.side
      spinGroup.add(band)

      // SHADOW BUDGET. Everything from here to the brake duct lives INSIDE the
      // tyre or immediately behind it, so its shadow is entirely contained in the
      // tyre's own. With four cascades and twenty cars each of these cost four
      // extra draw calls per frame for a silhouette nobody can see: the wheels
      // alone were ~1900 of the ~3600 calls in the `front` frame.
      // --- rim -----------------------------------------------------------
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
          this._coverMaterial(),
        )
        cover.scale.x = c.side
        spinGroup.add(cover)

        const flange = new THREE.Mesh(
          assets.geometry(geoKey(`flange/${hw}`), () =>
            buildRimFlangeGeometry(hw),
          ),
          this._flangeMaterial(),
        )
        flange.scale.x = c.side
        spinGroup.add(flange)

        const nut = new THREE.Mesh(
          assets.geometry(geoKey(`nut/${hw}`), () => buildWheelNutGeometry(hw)),
          this._nutMaterial(),
        )
        nut.scale.x = c.side
        spinGroup.add(nut)
      } else {
        // One mesh for the whole wheel at distance. The barrel and the nut live
        // inside the tyre, so the COVER material is the one that has to be
        // right: a dark-metal disc at 70 m loses the team colour that reads at 3 m.
        const rim = new THREE.Mesh(
          assets.geometry(geoKey(`rimLow/${hw}`), () =>
            mergeGeometries([
              buildRimBarrelGeometry(hw),
              buildWheelCoverGeometry(hw),
              buildWheelNutGeometry(hw),
              buildRimFlangeGeometry(hw),
            ]),
          ),
          this._coverMaterial(),
        )
        rim.scale.x = c.side
        spinGroup.add(rim)
      }

      // --- brakes --------------------------------------------------------
      const discMat = this._discMaterial()
      this.discMaterials.push(discMat)
      const disc = new THREE.Mesh(
        assets.geometry(geoKey(`disc/${high ? 'hi' : 'lo'}`), () =>
          buildBrakeDiscGeometry(high),
        ),
        discMat,
      )
      disc.scale.x = c.side
      spinGroup.add(disc)

      // --- upright / caliper / duct (steer but do not spin) --------------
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

      const ductMat = this._ductMaterial(c.side)
      this.ductMaterials.push(ductMat)
      const duct = new THREE.Mesh(
        assets.geometry(geoKey(`duct/${c.side}/${c.front}/${high}`), () =>
          buildBrakeDuctGeometry(c.side, c.front, high, hw),
        ),
        ductMat,
      )
      steerPivot.add(duct)

      // --- marbles + rotation blur (player detail only) -------------------
      let marbles: THREE.InstancedMesh | null = null
      let blurPlane: THREE.Mesh | null = null
      if (high) {
        const MARBLES = 34
        marbles = new THREE.InstancedMesh(
          marbleGeo,
          this._marbleMaterial(),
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
          this._blurMaterial(),
        )
        blurPlane.rotation.y = Math.PI / 2
        blurPlane.position.x = c.side * (coverPlaneX(hw) + 0.026)
        blurPlane.visible = false
        steerPivot.add(blurPlane)
      }

      // --- suspension linkage --------------------------------------------
      const links = this._cornerLinks(c, hubX)
      let linkMeshes: THREE.Mesh[] | null = null
      if (high) {
        const linkGeo = (chord: number, thick: number): THREE.BufferGeometry =>
          assets.geometry(geoKey(`link/${chord}/${thick}`), () =>
            buildAeroLinkGeometry(chord, thick),
          )
        linkMeshes = links.map((l) => {
          // SUSPENSION LINKS ARE LACQUERED BLACK CARBON, NOT BARE METAL and not
          // the pale floor weave either — see `_linkMaterial()`. `l.bare` is
          // left as the hook for anything that genuinely is exposed metal.
          const m = new THREE.Mesh(
            linkGeo(l.chord, l.thick),
            l.bare ? materials.titanium : this._linkMaterial(),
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

    if (!high) this._buildStaticLinkage()

    this.setRubberPickup(this.pickup)
    this.setTyreTemp([85, 85, 85, 85])
    this.setBrakeGlow(0)
    this._updateLinks()

    // The sim drives brake heat through the shared material bundle
    // (ai/opponents.js -> model.materials.setBrakeHeat). Forward it to the
    // per-corner discs so every corner can glow independently.
    const sharedSetBrakeHeat = materials.setBrakeHeat.bind(materials)
    this._restoreBrakeHeat = () => {
      materials.setBrakeHeat = sharedSetBrakeHeat
    }
    materials.setBrakeHeat = (t) => {
      sharedSetBrakeHeat(t)
      this.setBrakeGlow(t)
    }
  }

  // -- material factories ---------------------------------------------------

  /** @see chainCompile in wheelShader.ts */
  static _chainCompile(
    m: THREE.Material,
    key: string,
    extra: (
      shader: THREE.WebGLProgramParametersWithUniforms,
      renderer: THREE.WebGLRenderer,
    ) => void,
  ): THREE.Material {
    return chainCompile(m, key, extra)
  }

  /**
   * One corner's tyre.
   *
   * DERIVED FROM `materials.tyre`, NOT BUILT FROM SCRATCH. A bare
   * `MeshPhysicalMaterial` compiles with the stock envmap chunk, and three
   * overwrites `envMapIntensity` with `scene.environmentIntensity` for any
   * material that has no `envMap` of its own — so the `0.85` set here was
   * silently replaced by 2.15 before every draw, and the tyre (the largest object
   * in most car frames) was mirroring the sky at more than twice physical, with
   * no horizon in the probe and no way for `setTyreTemp` to change it. Cloning
   * the bundle's patched material inherits the gain uniform and the grounded
   * probe; `_chainCompile` then composes the squash/spin deformation ON TOP of
   * that patch instead of replacing it.
   */
  _makeTyreMaterial(
    maps: TyreMaps,
    halfWidth: number,
  ): THREE.MeshPhysicalMaterial {
    const m = this.materials.tyre.clone()
    m.map = maps.map
    m.normalMap = maps.normalMap
    // 1.42 -> 0.72, against a Sobel run at 1.9 instead of 5.0 over grain laid on
    // at 0.38 instead of 0.66: about a seventh of round 5's slope, end to end.
    // The normal map is the millimetre grain and NOTHING ELSE; the
    // crown/shoulder/sidewall split is the roughness map's job.
    m.normalScale = new THREE.Vector2(0.72, 0.72)
    m.aoMap = m.roughnessMap = m.metalnessMap = maps.ormMap
    m.roughness = 1.0
    m.metalness = 0.0
    m.color = new THREE.Color(0xffffff)
    // SHEEN IS A VELVET LOBE. Retroreflective, applied uniformly over the whole
    // material, and INDEPENDENT of `roughnessMap` — so at 0.42 it laid the same
    // fuzzy grazing-angle glow over crown, shoulder and sidewall alike and
    // cancelled most of the difference between them. With round 5's normal noise
    // that is the "coral / astroturf" reading: felt, not rubber. Kept only as the
    // faint dusty rim response real rubber has.
    m.sheen = 0.15
    m.sheenRoughness = 0.8
    m.sheenColor = new THREE.Color(0x33353d)
    setEnvGain(m, 0.85, 1.3)
    m.userData.uniforms = null
    WheelSet._chainCompile(m, 'apex-tyre', (shader) => {
      shader.uniforms.uSpin = { value: 0 }
      shader.uniforms.uSquash = { value: TYRE_SQUASH_STATIC }
      shader.uniforms.uBulge = { value: 0.055 }
      shader.uniforms.uHalfWidth = { value: halfWidth }
      shader.vertexShader =
        `
        uniform float uSpin; uniform float uSquash; uniform float uBulge; uniform float uHalfWidth;
      ` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
        vec3 transformed = position;
        {
          float cs = cos(uSpin), sn = sin(uSpin);
          // spin group rotates about local X -> take the vertex to hub space
          float py = transformed.y * cs - transformed.z * sn;
          float pz = transformed.y * sn + transformed.z * cs;
          float R = ${TYRE_RADIUS.toFixed(4)};
          float floorY = -(R - uSquash);
          float contact = 1.0 - smoothstep(-R, -R * 0.62, py);
          if (py < floorY) py = floorY - (floorY - py) * 0.10;
          float sw = smoothstep(0.30, 1.0, abs(transformed.x) / uHalfWidth);
          transformed.x *= 1.0 + uBulge * contact * sw;
          transformed.y = py * cs + pz * sn;
          transformed.z = -py * sn + pz * cs;
        }
      `,
        )
      m.userData.uniforms = shader.uniforms
    })
    return m
  }

  /**
   * The turned rim flange. Bare 7000-series aluminium, cut on a lathe: very
   * smooth, fully metallic, and anisotropic ALONG THE CUT — which on a lathed
   * ring is circumferential.
   *
   * The direction comes for free. `materials.metal` carries `brushDirectionMap`,
   * a constant (1, 0) tangent-space direction, and both primitives in
   * `buildRimFlangeGeometry` are surfaces of revolution whose `u` runs around the
   * circumference, so the anisotropic lobe smears the way a real turned surface
   * does without a bespoke map.
   */
  _flangeMaterial(): THREE.MeshPhysicalMaterial {
    if (!this._flangeMat) {
      const m = this.materials.metal.clone()
      m.color = new THREE.Color(0xb6bac0)
      // `metal` is authored at 0.95 for cast suspension furniture; a machined
      // flange is a mirror by comparison, and it has to be, or the streak this
      // part exists for spreads into a flat grey band.
      m.roughness = 0.22
      m.metalness = 1.0
      m.anisotropy = 0.72
      m.side = THREE.DoubleSide // see buildRimFlangeGeometry
      // A metal has no diffuse term at all, so the reflection IS the material.
      setEnvGain(m, 1.0, 1.35)
      this._flangeMat = m
    }
    return this._flangeMat
  }

  /** Anodised titanium centre-lock nut, clip and cover bolts. */
  _nutMaterial(): THREE.MeshPhysicalMaterial {
    if (!this._nutMat) {
      const m = this.materials.titanium.clone()
      m.color = new THREE.Color(0x8d7f6e)
      m.roughness = 0.3
      m.metalness = 1.0
      m.anisotropy = 0.55
      setEnvGain(m, 1.0, 1.3)
      this._nutMat = m
    }
    return this._nutMat
  }

  _bandMaterial(): THREE.MeshPhysicalMaterial {
    if (!this._bandMat) {
      this._bandMat = new THREE.MeshPhysicalMaterial({
        color: bandColour(this.compound),
        roughness: 0.62,
        metalness: 0.0,
        clearcoat: 0.25,
        clearcoatRoughness: 0.5,
        envMapIntensity: 0.55,
      })
    }
    return this._bandMat
  }

  _coverMaterial(): THREE.MeshPhysicalMaterial {
    if (!this._coverMat) {
      // An aero cover is PAINTED BODYWORK in the team's base coat, not a carbon
      // part: a fairing bolted over the wheel and sprayed with the rest of the
      // car. Base off `paintSecondary` (`paint` minus the livery canvas, so it
      // keeps the flake clearcoat) and re-tint.
      const m = this.materials.paintSecondary.clone()
      // Recessed inside the wheel well, so it lives in the tyre's own shadow —
      // at full body-panel value it reads as a flat fluorescent plastic lid.
      //
      // The neutral blend is not decoration. A livery hex like #c8102e is linear
      // (0.575, 0.008, 0.028): green and blue are essentially ZERO, so under sun
      // irradiance red clips while the other two stay at 0 and the part renders
      // as pure #ff0000 plastic. Real automotive red has a few per cent of
      // broadband reflectance from the pigment binder, and it is what stops the
      // highlight going neon. The look grade pushes saturation ABOUT LUMINANCE,
      // and a Rec.709 red's luminance is almost all in G — so a pigment with
      // G ~= 0 has `G - luma` strongly negative and the grade drives it through
      // zero and clamps. The albedo has to carry enough broadband reflectance to
      // survive that: scale the base coat down, then add a WHITE binder floor
      // proportional to the coat's own strongest channel — proportional, not
      // absolute, or a dark livery is washed to grey while a bright one stays
      // neon.
      const base = liveryBaseColour(this.materials.paint)
      const mx = Math.max(base.r, base.g, base.b, 1e-4)
      //
      // Calibrated against the CAR, the only reference that matters: at `wheel`
      // the sidepod flank measures rgb(193, 77, 94), saturation 0.60, and the
      // bodywork clips 86 % red at `beauty`. The cover has to sit a shade under
      // that in hue and value. 0.19 / 0.40 still photographed as a flat salmon
      // lid, rgb(205, 110, 118) at `wheel`, lighter than the tarmac it sits on
      // and the sidepod above it — the wheel read as moulded plastic rather than
      // a painted part in a shadowed well. A wheel cover is 40 mm inside a barrel
      // with a tyre wall on both sides: it sees maybe a quarter of the hemisphere
      // and is the DARKEST painted surface on the car.
      //
      // Cutting the ALBEDO was the wrong lever: the specular was never reaching
      // the GPU to be cut instead (see `_chainCompile` — the cover compiled with
      // the stock envmap chunk at `scene.environmentIntensity` = 1.0 while this
      // file believed it was running at 0.38), so trimming the coat just left a
      // black disc. With the gain actually bound the split goes where it
      // belongs — a real base coat close to the bodywork, and the recess paid
      // for by the specular and by COVER_SHADE_GLSL's well gradient: same paint,
      // less sky.
      const K = 0.2 // base coat, referenced to the flank
      const BINDER = 0.32 // broadband reflectance, fraction of `mx`
      m.color = base.multiplyScalar(K).addScalar(mx * K * BINDER)
      // A LACQUERED FAIRING, not a moulding: roughness 0.44 with a 0.30 coat is
      // a satin plastic lid. The cover is sprayed and polished with the rest of
      // the car and it is the one large surface on the corner whose normal
      // sweeps the WHOLE hemisphere between hub and flange, so a sharp coat over
      // a grounded probe draws a horizon arc straight across it and the arc
      // travels as the wheel moves.
      m.roughness = 0.28
      m.metalness = 0.0
      m.clearcoat = 1.0
      m.clearcoatRoughness = 0.085
      // Now that this actually reaches the shader: a wheel well sees roughly a
      // quarter of the hemisphere, so the ambient term is cut hard while the
      // REFLECTION runs at the bodywork's own value — the well darkens the fill,
      // it does not delete the sky off a lacquered surface.
      setEnvGain(m, 0.55, 0.78)
      m.vertexColors = false
      // The turning marks are carried in ROUGHNESS rather than by an
      // anisotropic lobe. three's anisotropy is driven by `anisotropyVector` in
      // TANGENT space plus an optional map, and this part is an `ExtrudeGeometry`
      // whose UVs are Cartesian — there is no tangent frame here in which 'along
      // the cut' is a constant direction, so a map would need a bespoke polar
      // unwrap for a 45 mm annulus. A per-fragment roughness corduroy at the
      // real tool pitch buys the same read for one sine.
      WheelSet._chainCompile(m, 'apex-wheelcover', (shader) => {
        shader.vertexShader =
          'varying float vCoverR;\nvarying float vCoverA;\n' +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
           vCoverR = length(position.yz) * ${(1 / COVER_OUTER).toFixed(5)};
           vCoverA = atan(position.z, position.y);`,
          )
        shader.fragmentShader =
          'varying float vCoverR;\nvarying float vCoverA;\n' +
          shader.fragmentShader
            .replace(
              '#include <color_fragment>',
              `#include <color_fragment>\n${COVER_SHADE_GLSL}`,
            )
            .replace(
              '#include <roughnessmap_fragment>',
              `#include <roughnessmap_fragment>\n${COVER_ROUGH_GLSL}`,
            )
      })
      this._coverMat = m
    }
    return this._coverMat
  }

  /**
   * Suspension links. `carbonMatte` is authored for the FLOOR — albedo 0xdad8d6
   * over a pale weave, tiled 3.4x for bodywork-scale UVs — and on a 60 mm
   * aerofoil catching the sun square-on it integrates to near-white: the
   * critics' "bare silver slats". A wishbone fairing is lacquered black carbon,
   * so pull the albedo to a real carbon value and retile the weave for UVs that
   * run 0..1 across a 130 mm perimeter and 0..1 along ~0.45 m.
   */
  _linkMaterial(): THREE.MeshPhysicalMaterial {
    if (!this._linkMat) {
      const m = this.materials.carbonMatte.clone()
      // The ORM is one texture in three slots — clone it ONCE or the part costs
      // three samplers for one image.
      const seen = new Map<THREE.Texture, THREE.Texture>()
      for (const k of LINK_TEXTURE_KEYS) {
        const t = m[k]
        if (!t) continue
        let c = seen.get(t)
        if (!c) {
          c = t.clone()
          c.repeat.set(0.55, 1.85)
          c.needsUpdate = true
          seen.set(t, c)
        }
        m[k] = c
      }
      m.color = new THREE.Color(0x3a3b3f)
      m.roughness = 1.0
      m.metalness = 0.1
      m.normalScale = new THREE.Vector2(0.55, 0.55)
      m.clearcoat = 0.65
      m.clearcoatRoughness = 0.24
      setEnvGain(m, 0.9, 0.72)
      this._linkMat = m
    }
    return this._linkMat
  }

  /**
   * One brake disc. The incandescence is a RADIAL RAMP evaluated in the shader
   * from the vertex's own disc radius, not a flat emissive on the whole part.
   *
   * A flat emissive is what produced "two small blown-out white blobs": the bell,
   * the drive pegs and the vent walls all glowed as hard as the friction band, so
   * the only shape the eye could find was the outline of the cover slot. With a
   * ramp the bell stays black carbon and the pad sweep is a distinct ring, as
   * seen through the slots on a real car under braking.
   *
   * The radius comes from object-space `position.yz`, so it survives the spin
   * group's rotation about X and the per-side `scale.x = ±1` for free.
   */
  _discMaterial(): THREE.MeshPhysicalMaterial {
    const m = this.materials.brakeDisc.clone()
    // Carbon-carbon is a warm mid grey once bedded in — a near-black disc simply
    // disappears behind the wheel cover.
    m.color = new THREE.Color(0x585450)
    m.roughness = 0.72
    m.metalness = 0.22
    setEnvGain(m, 0.85, 1.3)
    // The ramp owns emissive outright; leave the built-in term at zero.
    m.emissive = new THREE.Color(0x000000)
    m.emissiveIntensity = 1.0
    m.userData.heat = 0
    m.userData.heatUniforms = null
    WheelSet._chainCompile(m, 'apex-brakedisc', (shader) => {
      shader.uniforms.uGlowHot = { value: new THREE.Color(0, 0, 0) }
      shader.uniforms.uGlowCool = { value: new THREE.Color(0, 0, 0) }
      shader.vertexShader =
        'varying float vDiscR;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
         vDiscR = length(position.yz) * ${(1 / DISC_RADIUS).toFixed(5)};`,
        )
      shader.fragmentShader =
        `
        uniform vec3 uGlowHot; uniform vec3 uGlowCool; varying float vDiscR;
      ` +
        shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
         {
           // Near-black at the bell, full heat across the pad sweep, and the
           // last 7 % of the radius dumps into the airstream.
           float g = smoothstep(${DISC_BAND_IN.toFixed(3)}, 0.790, vDiscR);
           g *= 1.0 - 0.34 * smoothstep(0.930, 1.005, vDiscR);
           totalEmissiveRadiance += mix(uGlowCool, uGlowHot, smoothstep(0.12, 0.96, g)) * g;
         }`,
        )
      m.userData.heatUniforms = shader.uniforms
      applyHeat(m, m.userData.heat)
    })
    return m
  }

  /**
   * The brake drum, with the disc's own glow bleeding onto it.
   *
   * A cover slot is a 6 mm gap 120 mm in front of the disc, so at any oblique
   * angle most slots have no line of sight to the friction band at all — three
   * of twelve did, and the other nine read as black holes. On a real car the
   * whole aperture glows, because a 1000 K disc radiates onto the drum liner and
   * backplate it sits inside. That one-bounce GI term is faked here as a cheap
   * analytic one, banded to the same radii as the disc and at 0.20 of its
   * radiance so the disc still reads as the source.
   */
  _ductMaterial(side: number): THREE.MeshPhysicalMaterial {
    const m = this.materials.brakeDuct.clone()
    m.emissive = new THREE.Color(0x000000)
    m.emissiveIntensity = 1.0
    m.userData.heat = 0
    m.userData.heatUniforms = null
    WheelSet._chainCompile(m, 'apex-brakeduct', (shader) => {
      shader.uniforms.uGlowHot = { value: new THREE.Color(0, 0, 0) }
      shader.uniforms.uGlowCool = { value: new THREE.Color(0, 0, 0) }
      shader.uniforms.uOut = { value: side }
      // `vDuctA` is object-space axial distance measured OUTBOARD. The geometry
      // bakes the side in, so the sign has to come back out through a uniform.
      shader.vertexShader =
        'varying float vDuctR;\nvarying float vDuctA;\nuniform float uOut;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
         vDuctR = length(position.yz) * ${(1 / DISC_RADIUS).toFixed(5)};
         vDuctA = position.x * uOut;`,
        )
      shader.fragmentShader =
        `
        uniform vec3 uGlowHot; uniform vec3 uGlowCool; varying float vDuctR; varying float vDuctA;
      ` +
        shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
         {
           // Banded to sit UNDER the cover's vent ring (r 0.146..0.192, i.e.
           // 0.89..1.17 of DISC_RADIUS) — with the shroud closing the aperture
           // this is the glow you actually see through the slots, so the band
           // has to be where the slots are rather than where the disc is.
           float g = smoothstep(0.44, 0.86, vDuctR) * (1.0 - smoothstep(1.20, 1.58, vDuctR));
           totalEmissiveRadiance += mix(uGlowCool, uGlowHot, 0.46) * g * 0.78;

           // Cold-brake aperture fill. With the brakes off there is no glow, and
           // the shroud 40 mm behind the vent ring gets no direct sun and no
           // bounce, so every slot rendered as a punched black hole — "reads as a
           // hole, not as machined depth", which is the finding. A real wheel is
           // open on its inboard side and through the duct mouth, so skylight
           // does reach the drum: this is that one bounce, weighted by how far
           // OUTBOARD the surface is (only the shroud sees the aperture) and by
           // how much sky its normal faces. Small — it lifts black to charcoal
           // and lets the cone and its ribs shade, nothing more.
           vec3 wN = inverseTransformDirection(normal, viewMatrix);
           float sky = 0.34 + 0.66 * clamp(wN.y * 0.5 + 0.5, 0.0, 1.0);
           // 0.030 was a twentieth of a stop above black, so the twelve slots
           // still measured as dead holes. A wheel is open on its inboard face,
           // through the duct mouth and around the disc, and the drum interior is
           // a bright-ish carbon shroud a few centimetres from a sunlit road —
           // the bounce into it is real light. Ramped across the radius too,
           // because the shroud cone nearest the vent ring is the part that
           // actually sees out.
           //
           // MEASURED: painting this term pure green and re-shooting shows
           // exactly which pixels in the apertures belong to the shroud — a
           // little over half of each slot, the rest the cover's own slot wall.
           // At 0.086 the shroud half measured p50 luma 8-40 on a 0-255 frame,
           // i.e. still black. 2.4x puts the shroud into charcoal, where the
           // cone, its twelve ribs and the dark slot wall in front of them
           // separate into three tones — which is what makes an aperture read as
           // DEPTH.
           float aperture = smoothstep(0.010, 0.070, vDuctA)
             * mix(0.55, 1.0, smoothstep(0.30, 1.10, vDuctR));
           totalEmissiveRadiance += vec3(0.207, 0.216, 0.242) * sky * aperture;
           // A warm floor from the road bounce, so a slot never reads as a
           // blue-grey card either.
           totalEmissiveRadiance += vec3(0.168, 0.117, 0.079) * aperture;
         }`,
        )
      m.userData.heatUniforms = shader.uniforms
      applyHeat(m, m.userData.heat, false)
    })
    return m
  }

  _marbleMaterial(): THREE.MeshStandardMaterial {
    if (!this._marbleMat) {
      this._marbleMat = new THREE.MeshStandardMaterial({
        color: 0x1a1a1c,
        roughness: 0.72,
        metalness: 0.0,
        envMapIntensity: 0.7,
      })
    }
    return this._marbleMat
  }

  _blurMaterial(): THREE.MeshBasicMaterial {
    if (!this._blurMat) {
      // THE ROTATION-BLUR OVERLAY HAS TO LOOK LIKE THE WHEEL IT IS BLURRING.
      //
      // `blurTexture()` is a neutral grey ring stack, and on an UNLIT
      // MeshBasicMaterial at 0.80 opacity it simply replaced the wheel face with
      // a flat mid-grey plate: measured off `tv`, the front wheel came out
      // rgb(68, 46, 70) — a lavender disc on a red car — where the cover under
      // it is rgb(42, 6, 21). Two errors compounding: the plate carried no team
      // colour, and being unlit it did not darken with the sun.
      //
      // It stays a MeshBasic (a blur overlay must not take a lighting pass of
      // its own, and the wheel spins ~0.8 of a revolution per frame, which no
      // 24-tap reconstruction filter can resolve), but it is tinted with the
      // cover's own base colour lifted toward neutral — an angular average of a
      // coloured wheel IS that colour, desaturated by the specular sweep — and
      // the peak opacity comes down so the cover reads through it.
      const cover = this._coverMaterial().color
      const lift = 0.55 // fraction of the average that is specular sweep
      const tint = cover
        .clone()
        .multiplyScalar(1 - lift)
        .addScalar(Math.max(cover.r, cover.g, cover.b) * lift + 0.02)
      this._blurMat = new THREE.MeshBasicMaterial({
        map: blurTexture(),
        color: tint,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: true,
      })
    }
    return this._blurMat
  }

  // -- linkage --------------------------------------------------------------

  /**
   * Pickup points for one corner.
   *   `a` chassis-side, car-local. `b` upright-side, relative to the hub.
   * Fronts are pushrod-actuated, rears pullrod-actuated (as on a modern car),
   * which is why the rear rocker pickup sits low and the front one high.
   */
  _cornerLinks(c: CornerSpec, hubX: number): WheelLink[] {
    const zi = c.z
    const inX = c.side * (c.front ? 0.215 : 0.245)
    const outX = c.side * (c.track / 2 - 0.075) - hubX
    const fore = c.front ? -1 : 1
    return [
      // upper wishbone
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
      // lower wishbone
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
      // track rod / toe link
      {
        a: new THREE.Vector3(inX * 0.86, 0.205, zi + fore * 0.245),
        b: new THREE.Vector3(outX - c.side * 0.01, -0.03, fore * 0.092),
        chord: 0.048,
        thick: 0.015,
        steers: true,
      },
      // pushrod (front) / pullrod (rear)
      c.front
        ? {
            a: new THREE.Vector3(inX * 0.62, 0.43, zi + 0.235),
            b: new THREE.Vector3(outX - c.side * 0.01, -0.128, 0.005),
            chord: 0.052,
            thick: 0.017,
            dark: true,
          }
        : {
            a: new THREE.Vector3(inX * 0.62, 0.13, zi - 0.29),
            b: new THREE.Vector3(outX - c.side * 0.01, 0.12, 0.005),
            chord: 0.052,
            thick: 0.017,
            dark: true,
          },
    ]
  }

  /** Distant cars get one merged, static linkage mesh instead of 24 movers. */
  _buildStaticLinkage(): void {
    const geo = assets.geometry('wheels/linkage/static', () => {
      const parts = []
      const scratch = new THREE.Mesh(new THREE.BufferGeometry())
      for (const w of this.wheels) {
        for (const l of w.links) {
          const g = buildAeroLinkGeometry(l.chord, l.thick)
          _a.copy(l.a)
          _b.copy(l.b).add(w.travelPivot.position)
          orientLink(scratch, _a, _b)
          scratch.updateMatrix()
          g.applyMatrix4(scratch.matrix)
          parts.push(g)
        }
      }
      return mergeGeometries(parts)
    })
    // Same material as the per-corner links above, or the LOD swap changes the
    // colour of the suspension as a car crosses 70 m.
    const m = new THREE.Mesh(geo, this._linkMaterial())
    m.castShadow = true
    this.group.add(m)
  }

  _updateLinks(): void {
    for (const w of this.wheels) {
      if (!w.linkMeshes) continue
      const hub = w.travelPivot.position
      for (let i = 0; i < w.links.length; i++) {
        const l = w.links[i]
        _a.copy(l.a)
        _b.copy(l.b)
        if (l.steers) _b.applyAxisAngle(_up, w.steerPivot.rotation.y)
        _b.add(hub)
        orientLink(w.linkMeshes[i], _a, _b)
      }
    }
  }

  // -- public API -----------------------------------------------------------

  setSteer(rad: number): void {
    this.steerAngle = rad
    for (const w of this.wheels) {
      if (!w.front) continue
      // Ackermann: the inside wheel turns more.
      const ack =
        1 +
        (w.side === Math.sign(rad) ? 0.14 : -0.1) *
          Math.min(1, Math.abs(rad) * 4)
      w.steerPivot.rotation.y = -rad * ack
    }
    this._updateLinks()
  }

  /**
   * Absolute wheel angle per corner. The frame-to-frame delta also drives the
   * rotation blur, so no extra plumbing is needed to make wheels smear.
   */
  setSpin(angles: number[]): void {
    let fastest = 0
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i]
      const d = Math.abs(angles[i] - w.spin)
      w.prevSpin = w.spin
      w.spin = angles[i]
      w.spinGroup.rotation.x = angles[i]
      const u = w.tyreMat.userData.uniforms
      if (u) u.uSpin.value = angles[i]
      // The physics wraps nothing, so guard against reset jumps.
      if (d < 3) fastest = Math.max(fastest, d)
    }
    // ~1/60 s per call; 0.9 rad/frame ~= 54 rad/s ~= 70 km/h.
    this._autoBlur = clamp((fastest - 0.55) / 1.5, 0, 1)
    if (this._blurOverride === undefined) this._applyBlur(this._autoBlur)
  }

  /** Travel in metres, positive = suspension compressed (wheel moves up). */
  setSuspension(travel: number[]): void {
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i]
      w.travel = travel[i]
      // More load -> deeper contact patch and a fatter sidewall bulge.
      w.squash = clamp(TYRE_SQUASH_STATIC + travel[i] * 0.22, 0.0025, 0.02)
      w.travelPivot.position.y = TYRE_RADIUS - w.squash + travel[i]
      const u = w.tyreMat.userData.uniforms
      if (u) {
        u.uSquash.value = w.squash
        u.uBulge.value = 0.03 + (w.squash / 0.02) * 0.055
      }
    }
    this._updateLinks()
  }

  setCompound(compound: string): void {
    if (
      compound === this.compound ||
      !(COMPOUNDS as readonly string[]).includes(compound)
    )
      return
    const wasWet = WET_COMPOUNDS.has(this.compound)
    this.compound = compound
    const maps = tyreMaps(compound)
    for (const m of this.tyreMaterials) {
      m.map = maps.map
      m.normalMap = maps.normalMap
      m.aoMap = m.roughnessMap = m.metalnessMap = maps.ormMap
      m.needsUpdate = true
    }
    this._bandMaterial().color.copy(bandColour(compound))

    // Wet compounds carry real tread blocks, so the carcass geometry changes.
    const isWet = WET_COMPOUNDS.has(compound)
    if (isWet !== wasWet) {
      const kind = isWet ? 'wet' : 'slick'
      for (const w of this.wheels) {
        const hw = w.halfWidth
        const base = assets.geometry(`wheels/tyre/${hw}/${kind}`, () =>
          buildTyreGeometry(hw, isWet),
        )
        const geo =
          w.side > 0
            ? base
            : assets.geometry(`wheels/tyre/${hw}/${kind}/m`, () =>
                mirrorU(base),
              )
        const tyreMesh = w.spinGroup.children.find(
          (o) => (o as THREE.Mesh).material === w.tyreMat,
        ) as THREE.Mesh
        tyreMesh.geometry = geo
      }
    }
  }

  /** 0..1 of peak disc temperature; scalar or per-corner. */
  setBrakeGlow(vals: number | number[]): void {
    const arr = Array.isArray(vals) ? vals : [vals, vals, vals, vals]
    for (let i = 0; i < 4; i++) {
      // Fronts do ~65 % of the braking, so they run visibly hotter.
      // DISC_SOAK is the floor of the 400-900 C band a carbon-carbon disc holds
      // for a whole lap, and it is dull cherry down the straights as well as
      // under braking: a staged shot resets the cars, so `telemetry.brakeTemp`
      // starts at ambient and the discs render stone cold. The sim still drives
      // everything above the floor.
      const t =
        Math.max(clamp(arr[i], 0, 1), BRAKE_FLOOR, DISC_SOAK) *
        (i < 2 ? 1.0 : 0.82)
      applyHeat(this.discMaterials[i], t)
      if (this.ductMaterials[i]) applyHeat(this.ductMaterials[i], t, false)
    }
  }

  /**
   * Tyre carcass temperature in deg C. Hot rubber goes greasy and picks up a
   * wet-looking sheen; cold rubber is flat and matte.
   */
  setTyreTemp(temps: number[]): void {
    for (let i = 0; i < 4; i++) {
      const t = clamp((temps[i] - 70) / 65, 0, 1)
      const m = this.tyreMaterials[i]
      // The MAP now owns the crown/shoulder/sidewall split (see `tyreMaps`), so
      // this is only the greasy film a hot carcass puts over all of it. At the
      // old 0.34 it flattened the very split the map exists to draw.
      m.roughness = 1.0 - t * 0.15
      m.sheen = 0.13 + t * 0.16
      m.sheenRoughness = 0.84 - t * 0.22
      // `envMapIntensity` is dead on this car — the IBL arrives via
      // `scene.environment`, so the renderer overwrites it every draw. The live
      // handle is the patched gain.
      setEnvGain(m, 0.85, 1.15 + t * 0.75)
    }
  }

  /** 0..1 marbles and rubber pickup on the tyre shoulders. */
  setRubberPickup(t: number): void {
    this.pickup = clamp(t, 0, 1)
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const p = new THREE.Vector3()
    const s = new THREE.Vector3()
    for (const w of this.wheels) {
      if (!w.marbles) continue
      const slots = w.marbles.userData.slots
      for (let i = 0; i < slots.length; i++) {
        const sl = slots[i]
        const k = clamp(this.pickup * 1.4 - (i / slots.length) * 0.5, 0, 1)
        p.set(sl.x, sl.y, sl.z)
        s.setScalar(sl.s * k)
        m.compose(p, q, s)
        w.marbles.setMatrixAt(i, m)
      }
      w.marbles.instanceMatrix.needsUpdate = true
      w.marbles.visible = this.pickup > 0.02
    }
  }

  /** Manual override for the rotation blur; pass `null` to go back to auto. */
  setWheelBlur(t: number | null | undefined): void {
    this._blurOverride =
      t === null || t === undefined ? undefined : clamp(t, 0, 1)
    this._applyBlur(this._blurOverride ?? this._autoBlur ?? 0)
  }

  _applyBlur(t: number): void {
    if (this.blur === t) return
    this.blur = t
    if (!this._blurMat) return
    // 0.80 buried the cover entirely; post's own velocity blur is already
    // smearing the wheel, so this only has to carry the part of the spin the
    // reconstruction filter cannot reach.
    this._blurMat.opacity = t * 0.55
    const on = t > 0.02
    for (const w of this.wheels) if (w.blurPlane) w.blurPlane.visible = on
  }

  update(): void {
    /* the setters do all the work; nothing is time-integrated here */
  }

  dispose(): void {
    this._restoreBrakeHeat?.()
    for (const m of this.tyreMaterials) m.dispose()
    for (const m of this.discMaterials) m.dispose()
    for (const m of this.ductMaterials) m.dispose()
    this._bandMat?.dispose()
    this._coverMat?.dispose()
    this._flangeMat?.dispose()
    this._nutMat?.dispose()
    for (const k of LINK_TEXTURE_KEYS) {
      const t = this._linkMat?.[k]
      if (t && t !== this.materials.carbonMatte[k]) t.dispose()
    }
    this._linkMat?.dispose()
    this._marbleMat?.dispose()
    this._blurMat?.dispose()
  }
}

export function buildWheelSet(
  materials: WheelMaterials,
  opts: WheelOptions,
): WheelSet {
  const set = new WheelSet(materials, opts)
  ;(opts.chassis ?? new THREE.Group()).add(set.group)
  return set
}
