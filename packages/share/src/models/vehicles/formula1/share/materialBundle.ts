/**
 * The per-car material bundle.
 *
 * One bundle per car. The expensive maps are baked once and shared through the asset registry; only colour and a couple of scalars differ between teams, so twenty cars cost twenty small material objects.
 */

import { assets } from './assets'
import { rubber } from '../../../../textures/materials/rubber'
import {
  cloneMaps,
  mapsToMaterial,
  setRepeat,
} from '../../../../textures/share/surface'
import { clamp, lerp } from '../../../../lib/math'
import { buildTeamDecals } from './liveryDecals'
import { bodySurfaceMaps } from './liverySurface'
import {
  CARBON_ENV,
  CARBON_MATTE_ENV,
  CARBON_MATTE_WET,
  PAINT_ENV,
  envResponse,
  setEnvGain,
} from './materialEnv'
import {
  brushDirectionMap,
  flakeNormalMap,
  flakeTiled,
  metalMaps,
} from './materialMaps'
import type { CarMaterials, WeaveTextureSet } from './materialTypes'
import { carbonWeaveMaps } from './materialWeave'
import type { Team } from './types'
import * as THREE from 'three'

/**
 * @param {object} team          entry from car/livery.js TEAMS
 * @param {THREE.Texture} liveryMap  body albedo in body-UV space
 */
export function createCarMaterials(
  team: Team,
  liveryMap: THREE.Texture | null | undefined,
): CarMaterials {
  const weave = carbonWeaveMaps()
  const body = bodySurfaceMaps()
  const flake = flakeNormalMap() // body UV, ~60 mm tile
  const flakeMetric = flakeTiled('metric', 8, 8) // metric UV, ~50 mm tile

  // --- carbon fibre --------------------------------------------------------
  // Two tilings: the wing bucket is unwrapped chordwise/spanwise, the floor and
  // aero furniture are unwrapped in world metres. Both land on ~5 mm tows.
  const carbonTiling = (key: string, rx: number, ry: number) =>
    assets.get(`mat:weaveTiled:${key}`, () => {
      const t = {
        map: weave.map.clone(),
        normalMap: weave.normalMap.clone(),
        ormMap: weave.ormMap.clone(),
        anisotropyMap: weave.anisotropyMap.clone(),
      }
      for (const tex of Object.values(t)) {
        tex.repeat.set(rx, ry)
        tex.needsUpdate = true
      }
      return t
    })

  const wingWeave = carbonTiling('wing', 4, 8)
  const floorWeave = carbonTiling('floor', 3.4, 3.4)

  const makeCarbon = (
    maps: WeaveTextureSet,
    gloss: boolean,
  ): THREE.MeshPhysicalMaterial =>
    new THREE.MeshPhysicalMaterial({
      map: maps.map,
      normalMap: maps.normalMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      aoMap: maps.ormMap,
      roughnessMap: maps.ormMap,
      metalnessMap: maps.ormMap,
      roughness: 1,
      metalness: 1,
      color: 0xffffff,
      // Raised from 0.85/0.55: the albedo is now near-uniform, so the anisotropic
      // streak along the tows is what has to carry the weave. Matte stops at 0.65
      // rather than the reviewed 0.75 — see the roughness note in carbonWeaveMaps.
      anisotropy: gloss ? 0.95 : 0.82,
      anisotropyMap: maps.anisotropyMap,
      // Matte carbon's coat goes 0.35 -> 0.55 at 0.32 -> 0.20 roughness. This is
      // the "lost trailing-edge highlight": an aero element's edge is a 2 mm
      // radius seen at 80-plus degrees of incidence, where a coat's Schlick term
      // is near unity — so the crisp bright line r2 had along every element edge
      // is a CLEARCOAT product, and thinning the coat to 0.35 is what erased it.
      // Bumping the base lobe instead would have lit the whole panel.
      // ROUND 6 takes the matte coat further the same way, 0.55 -> 0.80 at 0.20 ->
      // 0.12, because that trailing-edge Schlick line is now doing double duty: it
      // is also what separates the four front-wing blades from each other once the
      // diffuse term is no longer bright enough to do it. `compare.mjs` on `front`
      // scored r5 at edge -37.3 % in r3c3 against r4 — "one black mass with the
      // element separation gone to mush" — and a crisper, brighter coat lobe is the
      // only lever that puts contrast BETWEEN two adjacent dark panels rather than
      // lifting both of them together.
      clearcoat: gloss ? 1.0 : 0.8,
      clearcoatRoughness: gloss ? 0.055 : 0.12,
      clearcoatNormalMap: flakeMetric,
      clearcoatNormalScale: new THREE.Vector2(0.1, 0.1),
      specularIntensity: 1.0,
    })

  // Gloss carbon keeps a strong reflection because the parts left in this bucket
  // are edge-on to the sky (rear plane, beam wing, DRS flap, mirror pods). Matte
  // carbon goes BELOW unity: with the env gain silently pinned at 1.0 the front
  // wing, endplates and footplates were rendering at a mid-grey luminance of 82
  // with a saturation of 0.06 — flat plastic slabs. Autoclaved carbon under a
  // satin coat is darker than that and gets its read from the anisotropic streak,
  // not from ambient.
  const carbon = envResponse(
    makeCarbon(wingWeave, true),
    CARBON_ENV[0],
    CARBON_ENV[1],
    CARBON_ENV[2],
  )
  const carbonMatte = envResponse(
    makeCarbon(floorWeave, false),
    CARBON_MATTE_ENV[0],
    CARBON_MATTE_ENV[1],
    CARBON_MATTE_ENV[2],
  )
  // The light-grey block dead-centre in `front`, logged in round 2 and round 3
  // and blamed both times on a missing texture. It is the FLOOR — raycast at
  // (770, 522) hits car-local (0.16, 0.03, -0.25) with normal (0, 1, 0), i.e.
  // the plank, seen through the gap under the nose — and it is textured. It was
  // a pale mirror pointed straight up at a probe whose lower hemisphere WAS the
  // sky, at `envGain.y` 0.80. Setting that gain to 0 alone made the block vanish
  // on the live frame, which is what identified it.
  //
  // Grounding the probe does most of the work; the rest is here. Both numbers
  // were swept together on `beauty` (front-wing legibility) and `front` (the
  // block), because a horizontal carbon panel is the same shading problem in
  // both: albedo 0.42/0.63/0.79 linear moved the wing barely at all — this
  // bucket is almost entirely specular-lit at golden hour — while the reflection
  // gain moved both hard. 0.85 is where the wing elements get their form and
  // their trailing-edge line back and the block still measures 44 against the
  // 120 that was logged.
  // WHITE, because the weave now carries a real reflectance of its own.
  //
  // 0xcfcdcb was a fudge factor standing in for a texture that was ten times too
  // dark (see the albedo note in `carbonWeaveMaps`). Measured on `beauty`, patch
  // (800,600,200x60) — the largest carbon area on the car:
  //
  //     r4 shipped                  10.1/18.5/48.9   B-R +38.7  sat 0.79  Y 18.9
  //     linear albedo + desat,      8.2/ 7.7/17.5    B-R  +9.3  sat 0.56  Y  8.5
  //       colour still 0xcfcdcb
  //     ... with colour 0xffffff   19.5/17.0/24.9    B-R  +5.4  sat 0.32  Y 18.1
  //
  // i.e. the cobalt is gone (B-R +38.7 -> +5.4, saturation 0.79 -> 0.32) at the
  // SAME luminance the frame had before, which is the half of this the review
  // was explicit about and the half a darker albedo would have failed.
  //
  // ROUND 6: white was right for the gloss bucket and wrong for this one. See
  // the measured table on CARBON_MATTE_ENV — at 1.0 the matte parts are diffuse
  // dominated and therefore wear the golden-hour sun's own hue. This is a
  // reflectance trim, in LINEAR working space (setRGB, not a hex, so it is not
  // silently sRGB-decoded a second time): ~0.38 of the shared weave albedo,
  // which lands the bucket at 0.008..0.015 linear — the value a cured pre-preg
  // panel under a satin coat actually measures — with a 3 % cool spread across
  // the channels for the resin. Three per cent, not r4's nineteen: the cast has
  // to survive as "graphite, slightly cool in shade" and never restack with a
  // sky reflection into navy. It cannot, because the specular is now 0.90
  // desaturated.
  carbonMatte.color = new THREE.Color().setRGB(
    0.365,
    0.385,
    0.425,
    THREE.LinearSRGBColorSpace,
  )

  // --- painted bodywork ----------------------------------------------------
  //
  // The livery map supplies all colour, so the base stays white.
  //
  // F1 PAINT IS A LABORATORY MIRROR. It is wet-sanded and machine-polished
  // between sessions and it reflects the barriers. `livery.js` now floors the
  // per-texel clearcoat roughness at 0.030 instead of 0.085 and lets swirl marks,
  // hand smears and dust own the falloff, so this side of the seam has to hold up
  // its half of the deal:
  //
  //   envGain [0.94, 0.42]  see PAINT_ENV. The ambient stays at unity so the
  //                         shadow side keeps its fill; the REFLECTION is halved,
  //                         because at unity the coat's grazing Schlick term was
  //                         out-radiating the pigment under it and the livery
  //                         simply vanished off the nose and the shoulders.
  //   clearcoatNormalScale 0.34  was 0.16, and with metalness only 0.17 that put
  //                         the flake below the visible threshold at 1600x900.
  //                         0.34 against the rebuilt `flakeNormalMap` (sparse
  //                         0.4 mm platelets) is what makes metallic red sparkle
  //                         when the sun tracks across it.
  //   normalScale 0.65      UNCHANGED, deliberately. The review also suggested
  //                         cutting this 4x to kill the orange peel, but that
  //                         normal map carries the panel lines, gills, shutlines
  //                         and fasteners at strength 3.4 — the good part — and
  //                         4x would erase them along with the fault. The fault
  //                         was the waviness TERM inside `paintRelief`, and it is
  //                         fixed there at source.
  //
  // KNOWN GAP, NOT MINE TO CLOSE: `render/lighting.js` builds the PMREM from
  // `sky.envMesh` alone, so the probe contains a sky gradient, clouds and the sun
  // and nothing else. A mirror coat therefore has a real horizon line and a real
  // sun to show, but no barrier verticals and no advertising colour. Adding the
  // trackside band and ground plane to `Lighting.envScene` is a one-line change
  // in a file I do not own; it would make this paint noticeably better.
  const paint = envResponse(
    new THREE.MeshPhysicalMaterial({
      map: liveryMap ?? null,
      color: liveryMap ? 0xffffff : new THREE.Color(team.primary),
      normalMap: body.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      aoMap: body.ormMap,
      roughnessMap: body.ormMap,
      metalnessMap: body.ormMap,
      roughness: 1,
      // THE FLANK IS A CURVED MIRROR, AND FRESNEL ALONE CANNOT MAKE IT ONE.
      //
      // The blind-test note is that a broadcast side-on shot reads a bright sky
      // band across the upper flank, a transition at the horizon and a dark
      // reflected-track band below it. Three rounds tried to buy that with the
      // clearcoat's env gain and it cannot be bought there: a tower camera is
      // ~30 deg off broadside, and a DIELECTRIC coat at 30 deg hands back F0 =
      // 0.04, about 5 %. Swept live on `tv` (tools/_r5.mjs, override applied
      // after staging), the whole probe retune — tarmac 0.130 -> 0.070, trackside
      // band 0.40 -> 0.26, sky curve gain 1.6 -> 2.1, reflection 0.95 -> 1.6 —
      // moved the flank patch by ONE code value. There is nothing wrong with the
      // probe; there is 5 % of it arriving.
      //
      // What is actually missing is that F1 livery is a METALLIC BASECOAT. An
      // aluminium-flake base has F0 = its own albedo, not 0.04, so it reflects the
      // environment at every angle and reflects it TINTED — which is why a real
      // red sidepod shows a dark red-black track band and a hot red-white sky
      // band instead of washing to grey. 0.175 (the old 0.25 * 0.70) is a solid
      // non-metallic lacquer. Swept at `tv`: 0.35 / 0.55 / 0.75 — the band appears
      // between 0.35 and 0.55, and by 0.75 the coat's micro-relief starts
      // silhouetting as a quilt on the engine cover. Flank patch saturation goes
      // 0.458 -> 0.487 across the change, i.e. the livery gets MORE saturated, not
      // washed, which is the difference between this lever and a bigger gain.
      metalness: clamp(0.24 + (team.metallic ?? 0.25) * 0.8, 0, 0.78),
      clearcoat: 1,
      clearcoatMap: body.clearcoatMap,
      clearcoatRoughness: 1,
      clearcoatRoughnessMap: body.clearcoatMap,
      clearcoatNormalMap: flake,
      clearcoatNormalScale: new THREE.Vector2(0.34, 0.34),
      specularIntensity: 1.0,
      sheen: 0.0,
    }),
    PAINT_ENV[0],
    PAINT_ENV[1],
    PAINT_ENV[2],
  )

  const paintSecondary = envResponse(
    paint.clone(),
    PAINT_ENV[0],
    PAINT_ENV[1],
    PAINT_ENV[2],
  )
  paintSecondary.map = null
  paintSecondary.normalMap = null
  paintSecondary.color = new THREE.Color(team.secondary)
  paintSecondary.clearcoatMap = null
  paintSecondary.clearcoatRoughnessMap = null
  paintSecondary.clearcoatRoughness = 0.035
  paintSecondary.roughnessMap = null
  paintSecondary.aoMap = null
  paintSecondary.metalnessMap = null
  paintSecondary.roughness = 0.34

  // Anodised accent — a coloured oxide over aluminium: metallic, slightly
  // rough, and it keeps its hue in reflection.
  const accent = envResponse(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(team.accent),
      roughness: 0.24,
      metalness: 0.85,
      clearcoat: 0.6,
      clearcoatRoughness: 0.1,
    }),
    1.0,
    1.35,
  )

  // --- metals --------------------------------------------------------------
  const alu = metalMaps('alu', { roughBase: 0.26, anisotropy: 1.0 }, [3, 3])
  const tita = metalMaps(
    'titanium',
    { roughBase: 0.34, anisotropy: 1.4 },
    [5, 1.4],
  )
  const brushDir = brushDirectionMap()

  // Bare metal is a pure specular surface — for a metal the diffuse gain does
  // nothing, and the reflection gain is the whole material. These are the
  // numbers this file always intended; until `envResponse` they were all 1.0.
  const metal = envResponse(
    new THREE.MeshPhysicalMaterial({
      ...mapsToMaterial(alu),
      color: 0xc4c8ce,
      roughness: 0.95,
      metalness: 1,
      anisotropy: 0.45,
      anisotropyMap: brushDir,
    }),
    1.0,
    1.5,
  )

  const darkMetal = envResponse(metal.clone(), 1.0, 1.15)
  darkMetal.color = new THREE.Color(0x3d4046)
  darkMetal.roughness = 1.05

  const titanium = envResponse(
    new THREE.MeshPhysicalMaterial({
      ...mapsToMaterial(tita),
      color: 0x9a9188,
      roughness: 0.9,
      metalness: 1,
      anisotropy: 0.8,
      anisotropyMap: brushDir,
    }),
    1.0,
    1.55,
  )

  // Inconel tailpipe. The blue/straw heat tint is a real thin film, so let the
  // iridescence layer produce it — it then shifts correctly with view angle.
  const exhaust = envResponse(
    new THREE.MeshPhysicalMaterial({
      color: 0x4a443f,
      roughness: 0.36,
      metalness: 1,
      iridescence: 0.85,
      iridescenceIOR: 1.9,
      iridescenceThicknessRange: [180, 720],
    }),
    1.0,
    1.35,
  )

  // --- rubber, glass, trim -------------------------------------------------
  const rubberMaps = assets.get('mat:tyreMaps', () => {
    const m = cloneMaps(rubber.create({ scuff: 0.35 }))
    setRepeat(m, 6, 2)
    return m
  })

  // NOTE: `car/wheels.js` bakes and owns the tyre the game actually renders
  // (its own profile maps, per-corner materials, squash/heat uniforms). This one
  // is kept for the bundle's contract and for anything that wants plain rubber.
  const tyre = envResponse(
    new THREE.MeshPhysicalMaterial({
      ...mapsToMaterial(rubberMaps),
      color: 0x17171a,
      roughness: 1,
      metalness: 0,
      sheen: 0.35,
      sheenRoughness: 0.9,
      sheenColor: new THREE.Color(0x30323a),
    }),
    0.6,
    0.45,
  )

  // Visor / camera lens. Iridescence gives the anti-reflective coating its
  // characteristic magenta-to-green shift.
  const glass = envResponse(
    new THREE.MeshPhysicalMaterial({
      color: 0x141c26,
      roughness: 0.05,
      metalness: 0.0,
      transparent: true,
      opacity: 0.55,
      iridescence: 0.55,
      iridescenceIOR: 1.35,
      iridescenceThicknessRange: [120, 460],
      clearcoat: 1,
      clearcoatRoughness: 0.02,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    1.0,
    2.2,
  )

  // Nomex / suede cockpit lining — properly matte, no env response.
  const cockpitTrim = envResponse(
    new THREE.MeshPhysicalMaterial({
      color: 0x101116,
      roughness: 0.94,
      metalness: 0.0,
      sheen: 0.5,
      sheenRoughness: 0.85,
      sheenColor: new THREE.Color(0x2a2c34),
    }),
    0.55,
    0.3,
  )

  const brakeDisc = envResponse(
    new THREE.MeshPhysicalMaterial({
      ...mapsToMaterial(
        metalMaps('brake', { roughBase: 0.62, anisotropy: 0.4 }, [8, 8]),
      ),
      color: 0x2e2a26,
      roughness: 0.85,
      metalness: 0.25,
      emissive: new THREE.Color(0xff3300),
      emissiveIntensity: 0.0,
    }),
    0.7,
    0.7,
  )

  const brakeDuct = envResponse(
    new THREE.MeshPhysicalMaterial({
      map: floorWeave.map,
      normalMap: floorWeave.normalMap,
      normalScale: new THREE.Vector2(0.9, 0.9),
      aoMap: floorWeave.ormMap,
      roughnessMap: floorWeave.ormMap,
      roughness: 1,
      metalness: 0.08,
      // A brake duct is a CARBON fairing. `0xbfbdbb` is a 0.75-albedo dielectric —
      // white plastic — and it multiplied a carbon weave that is already pale in
      // its own right, so the ducts read as cream-coloured tubes poking out of
      // every wheel and were the last thing on the car that looked like a toy.
      // Keep a touch of grey so the weave and the AO still read.
      color: 0x2e2f31,
      clearcoat: 0.3,
      clearcoatRoughness: 0.4,
    }),
    0.85,
    0.8,
  )

  const caliper = envResponse(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(team.accent),
      roughness: 0.3,
      metalness: 0.9,
      clearcoat: 0.4,
      clearcoatRoughness: 0.2,
    }),
    1.0,
    1.25,
  )

  const rainLight = envResponse(
    new THREE.MeshStandardMaterial({
      color: 0x1a0303,
      emissive: new THREE.Color(0xff1100),
      emissiveIntensity: 0.0,
      roughness: 0.22,
      metalness: 0,
    }),
    1.0,
    1.1,
  )

  // The sleeve's albedo is CLAMPED, and that is what stops it reading as a
  // butter-yellow pool noodle. A livery accent like #ffd400 is linear
  // (1.00, 0.66, 0.00): the red channel is at unity, i.e. a perfect reflector,
  // which no paint is. Head-on in the `front` capture the whole sleeve therefore
  // sat on the clip point with no terminator anywhere across it — a flat slab of
  // colour is what "no shading gradient at all" looks like. Real automotive
  // yellow tops out around 0.78 reflectance and carries a few per cent of
  // broadband binder, so the darker channels never sit at absolute zero either.
  // With both, the sun can actually draw a gradient down the tube.
  const tipCoat = new THREE.Color(team.accent)
  const tipMax = Math.max(tipCoat.r, tipCoat.g, tipCoat.b, 1e-4)
  tipCoat.multiplyScalar(0.78 / tipMax).addScalar(0.03)

  const haloTip = envResponse(
    new THREE.MeshPhysicalMaterial({
      color: tipCoat,
      // The halo sleeve is PAINTED CARBON under a clearcoat, and from the cockpit
      // camera it fills the bottom third of the frame. At roughness 0.24 plus a
      // full clearcoat the base lobe was as sharp as the coat, so the hoop picked
      // up one broad specular band down its length and read as a glossy rubber
      // hose. Let the clearcoat own the sharp highlight; the paint under it is
      // matte, which is what makes it read as a painted structural part.
      roughness: 0.46,
      metalness: 0.22,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
      clearcoatNormalMap: flakeMetric,
      clearcoatNormalScale: new THREE.Vector2(0.12, 0.12),
    }),
    0.88,
    0.85,
  )

  const decal = envResponse(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      transparent: true,
      roughness: 0.28,
      metalness: 0.0,
      depthWrite: false,
      alphaTest: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
    1.0,
    1.05,
  )

  const baseRough = { paint: 1, carbonCC: 0.055, tyre: 1 }

  return {
    carbon,
    carbonMatte,
    paint,
    paintSecondary,
    accent,
    metal,
    darkMetal,
    titanium,
    exhaust,
    tyre,
    glass,
    cockpitTrim,
    brakeDisc,
    brakeDuct,
    caliper,
    rainLight,
    haloTip,
    decal,

    /** Materials created lazily by `decorate()`; disposed with the bundle. */
    extra: [],

    /**
     * Per-car geometry that cannot live in the merged, shared chassis buckets:
     * rear-wing number panels and the coloured halo tip.
     * @param {{team:object, driver:object, seat:number}} entry
     * @returns {THREE.Group} car-local
     */
    decorate(entry) {
      return buildTeamDecals(entry, this)
    },

    /** Drives brake-disc incandescence. `t` is 0..1 of max temperature. */
    setBrakeHeat(t) {
      const k = Math.pow(Math.max(0, t), 2.2)
      brakeDisc.emissiveIntensity = k * 7.0
      brakeDisc.emissive.setRGB(
        1.0,
        0.1 + t * 0.34,
        0.01 + t * 0.07,
        THREE.LinearSRGBColorSpace,
      )
      // Hot discs also scale back: the surface oxidises to a matte grey.
      brakeDisc.roughness = lerp(0.85, 0.62, k)
    },

    setRainLight(on) {
      rainLight.emissiveIntensity = on ? 5.0 : 0.0
    },

    /**
     * Wet-track look. Water fills the micro-roughness, so everything flattens
     * toward a mirror and the environment reflection strengthens.
     *
     * The reflection ramps go through `userData.envGain.y`, NOT through
     * `envMapIntensity` — see `envResponse`. Written to `envMapIntensity` (as
     * they were) they were discarded by the renderer every frame and a wet car
     * looked exactly like a dry one.
     */
    setWetness(w) {
      const x = clamp(w, 0, 1)
      paint.clearcoatRoughness = lerp(1, 0.3, x)
      paint.roughness = lerp(baseRough.paint, 0.42, x)
      setEnvGain(
        paint,
        PAINT_ENV[0],
        lerp(PAINT_ENV[1], 1.6, x),
        lerp(PAINT_ENV[2], 0.1, x),
      )
      paintSecondary.userData.envGain.copy(paint.userData.envGain)
      carbon.clearcoatRoughness = lerp(baseRough.carbonCC, 0.02, x)
      // Wet carbon reflects a REAL image, so the desaturation that stops a dry
      // resin coat going cobalt is ramped out as the water film takes over.
      setEnvGain(
        carbon,
        CARBON_ENV[0],
        lerp(CARBON_ENV[1], 1.85, x),
        lerp(CARBON_ENV[2], 0.15, x),
      )
      carbonMatte.clearcoat = lerp(0.8, 0.95, x)
      carbonMatte.clearcoatRoughness = lerp(0.12, 0.06, x)
      // The wet endpoints move with the dry ones. The old pair (1.45, 0.15) was
      // written against a dry reflection of 1.05; leaving it under a dry 1.90
      // would have made a wet car reflect LESS than a dry one, and dropping the
      // desaturation to 0.15 on top of the stronger gain is exactly the stack
      // that produced cobalt carbon in the first place.
      setEnvGain(
        carbonMatte,
        CARBON_MATTE_ENV[0],
        lerp(CARBON_MATTE_ENV[1], CARBON_MATTE_WET[0], x),
        lerp(CARBON_MATTE_ENV[2], CARBON_MATTE_WET[1], x),
      )
      tyre.roughness = lerp(baseRough.tyre, 0.42, x)
      setEnvGain(tyre, 0.6, lerp(0.45, 1.6, x))
      setEnvGain(metal, 1.0, lerp(1.5, 1.9, x))
    },

    /** Grazing-angle rain-light halo used by weather.js. */
    setRainLightColour(hex) {
      rainLight.emissive.set(hex)
    },

    dispose() {
      for (const m of Object.values(this) as unknown[]) {
        const material = m as THREE.Material | null | undefined
        if (material && material.isMaterial) material.dispose()
      }
      for (const m of this.extra) m.dispose()
      this.extra.length = 0
    },
  }
}

// Kept for callers that want the raw weave (wheels, brake ducts, future parts).
