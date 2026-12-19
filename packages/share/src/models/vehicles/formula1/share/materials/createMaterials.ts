import { assets } from '../assets'
import { rubber } from '../../../../../textures/materials/rubber'
import {
  cloneMaps,
  mapsToMaterial,
  setRepeat,
} from '../../../../../textures/share/surface'
import { clamp, lerp } from '../../../../../lib/math'
import { buildTeamDecals } from '../livery/decals'
import { bodySurfaceMaps } from '../livery/surface'
import {
  CARBON_ENV,
  CARBON_MATTE_ENV,
  CARBON_MATTE_WET,
  PAINT_ENV,
  envResponse,
  setEnvGain,
} from './environment'
import {
  brushDirectionMap,
  flakeNormalMap,
  flakeTiled,
  metalMaps,
} from './maps'
import type { CarMaterials } from './types'
import { carbonTwill } from '../../../../../textures/materials/carbonTwill'
import type { Team } from '../types'
import * as THREE from 'three'

export function createCarMaterials(
  team: Team,
  liveryMap: THREE.Texture | null | undefined,
): CarMaterials {
  const weave = assets.get(
    'mat:carbonWeave',
    () => carbonTwill.create(),
    carbonTwill.dispose,
  )
  const body = bodySurfaceMaps()
  const flake = flakeNormalMap() // body UV, ~60 mm tile
  const flakeMetric = flakeTiled('metric', 8, 8) // metric UV, ~50 mm tile

  const carbonTiling = (key: string, rx: number, ry: number) =>
    assets.maps(`mat:weaveTiled:${key}`, () => {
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
    maps: typeof wingWeave,
    gloss: boolean,
  ): THREE.MeshPhysicalMaterial =>
    new THREE.MeshPhysicalMaterial({
      map: maps.map,
      normalMap: maps.normalMap,
      normalScale: weave.normalScale.clone(),
      aoMap: maps.ormMap,
      roughnessMap: maps.ormMap,
      metalnessMap: maps.ormMap,
      roughness: 1,
      metalness: 1,
      color: 0xffffff,
      anisotropy: gloss ? 0.95 : 0.82,
      anisotropyMap: maps.anisotropyMap,
      clearcoat: gloss ? 1.0 : 0.8,
      clearcoatRoughness: gloss ? 0.055 : 0.12,
      clearcoatNormalMap: flakeMetric,
      clearcoatNormalScale: new THREE.Vector2(0.1, 0.1),
      specularIntensity: 1.0,
    })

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
  carbonMatte.color = new THREE.Color().setRGB(
    0.365,
    0.385,
    0.425,
    THREE.LinearSRGBColorSpace,
  )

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

  const alu = metalMaps('alu', { roughBase: 0.26, anisotropy: 1.0 }, [3, 3])
  const tita = metalMaps(
    'titanium',
    { roughBase: 0.34, anisotropy: 1.4 },
    [5, 1.4],
  )
  const brushDir = brushDirectionMap()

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

  const rubberMaps = assets.maps('mat:tyreMaps', () => {
    const m = cloneMaps(rubber.create({ scuff: 0.35 }))
    setRepeat(m, 6, 2)
    return m
  })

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

  const tipCoat = new THREE.Color(team.accent)
  const tipMax = Math.max(tipCoat.r, tipCoat.g, tipCoat.b, 1e-4)
  tipCoat.multiplyScalar(0.78 / tipMax).addScalar(0.03)

  const haloTip = envResponse(
    new THREE.MeshPhysicalMaterial({
      color: tipCoat,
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

    extra: [],

    decorate(entry) {
      return buildTeamDecals(entry, this)
    },

    setBrakeHeat(t) {
      const k = Math.pow(Math.max(0, t), 2.2)
      brakeDisc.emissiveIntensity = k * 7.0
      brakeDisc.emissive.setRGB(
        1.0,
        0.1 + t * 0.34,
        0.01 + t * 0.07,
        THREE.LinearSRGBColorSpace,
      )
      brakeDisc.roughness = lerp(0.85, 0.62, k)
    },

    setRainLight(on) {
      rainLight.emissiveIntensity = on ? 5.0 : 0.0
    },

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
      setEnvGain(
        carbon,
        CARBON_ENV[0],
        lerp(CARBON_ENV[1], 1.85, x),
        lerp(CARBON_ENV[2], 0.15, x),
      )
      carbonMatte.clearcoat = lerp(0.8, 0.95, x)
      carbonMatte.clearcoatRoughness = lerp(0.12, 0.06, x)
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
