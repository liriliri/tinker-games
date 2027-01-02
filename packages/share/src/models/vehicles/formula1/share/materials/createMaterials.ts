import { assets } from '../assets'
import { canvas2d } from '../../../../../lib/textures/canvas'
import { rubber } from '../../../../../textures/materials/rubber'
import {
  cloneMaps,
  mapsToMaterial,
  setRepeat,
} from '../../../../../lib/textures/surface'
import { clamp, lerp } from '../../../../../lib/math'
import { rearWingTexture } from '../livery/rearWing'
import { buildTeamDecals } from '../livery/decals'
import { bodySurfaceMaps } from '../livery/surface'
import {
  CARBON_ENV,
  CARBON_MATTE_ENV,
  PAINT_ENV,
  envResponse,
} from './environment'
import {
  brushDirectionMap,
  flakeNormalMap,
  flakeTiled,
  metalMaps,
} from './maps'
import type { CarMaterials } from './types'
import { createCarbonTwill, disposeCarbonTwill } from './carbonTwill'
import type { Team } from '../types'
import {
  MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial,
} from 'three/webgpu'
import * as THREE from 'three'

/**
 * Carbon fibre's real albedo is 0.02-0.04, so at racing distance the parts
 * merge into one black silhouette; this lifts them into a dark grey that
 * still reads as carbon.
 */
const CARBON_ALBEDO_LIFT = 2.2

export function createCarMaterials(
  team: Team,
  liveryMap: THREE.Texture | null | undefined,
  { carbonWeave = true } = {},
): CarMaterials {
  const weave = carbonWeave
    ? assets.get('mat:carbonWeave', () => createCarbonTwill(), disposeCarbonTwill)
    : null
  const body = bodySurfaceMaps()
  const flake = flakeNormalMap() // body UV, ~60 mm tile
  const flakeMetric = flakeTiled('metric', 8, 8) // metric UV, ~50 mm tile

  const carbonTiling = (key: string, rx: number, ry: number) =>
    weave &&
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
  ): MeshPhysicalNodeMaterial =>
    new MeshPhysicalNodeMaterial({
      ...(maps && weave
        ? {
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
          }
        : {
            color: 0x252832,
            roughness: gloss ? 0.32 : 0.64,
            metalness: 0.25,
          }),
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
  carbon.color.setRGB(
    CARBON_ALBEDO_LIFT,
    CARBON_ALBEDO_LIFT,
    CARBON_ALBEDO_LIFT * 1.02,
    THREE.LinearSRGBColorSpace,
  )
  const carbonMatte = envResponse(
    makeCarbon(floorWeave, false),
    CARBON_MATTE_ENV[0],
    CARBON_MATTE_ENV[1],
    CARBON_MATTE_ENV[2],
  )
  if (weave) {
    carbonMatte.color = new THREE.Color().setRGB(
      0.75,
      0.79,
      0.87,
      THREE.LinearSRGBColorSpace,
    )
  }

  const paint = envResponse(
    new MeshPhysicalNodeMaterial({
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

  const rearWingPaint = envResponse(
    new MeshPhysicalNodeMaterial({
      map: rearWingTexture(team),
      roughness: 0.34,
      metalness: 0.15,
      clearcoat: 0.8,
      clearcoatRoughness: 0.08,
    }),
    PAINT_ENV[0],
    PAINT_ENV[1],
    PAINT_ENV[2],
  )

  const accent = envResponse(
    new MeshPhysicalNodeMaterial({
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
    new MeshPhysicalNodeMaterial({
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
  darkMetal.color = new THREE.Color(0x565b64)
  darkMetal.roughness = 1.05

  const titanium = envResponse(
    new MeshPhysicalNodeMaterial({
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
    new MeshStandardNodeMaterial({
      color: 0x4a443f,
      roughness: 0.36,
      metalness: 1,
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
    new MeshPhysicalNodeMaterial({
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
    new MeshPhysicalNodeMaterial({
      color: 0xb3c2cb,
      roughness: 0.085,
      metalness: 0.94,
      clearcoat: 0.25,
      clearcoatRoughness: 0.04,
    }),
    1.0,
    2.2,
  )

  const cockpitPanel = envResponse(
    new MeshPhysicalNodeMaterial({
      ...mapsToMaterial(
        metalMaps('cockpit-panel', { roughBase: 0.68, anisotropy: 0 }, [4, 4]),
      ),
      color: 0x4a4845,
      metalness: 0.55,
      roughness: 1,
      normalScale: new THREE.Vector2(0.22, 0.22),
      specularIntensity: 0.5,
    }),
    0.65,
    0.65,
  )

  const cockpitWell = envResponse(
    new MeshPhysicalNodeMaterial({
      color: 0x383633,
      vertexColors: true,
      roughness: 0.96,
      specularIntensity: 0.25,
    }),
    0.75,
    0.3,
  )

  const cockpitTrim = envResponse(
    new MeshPhysicalNodeMaterial({
      color: 0x262a33,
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
    new MeshPhysicalNodeMaterial({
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
    new MeshPhysicalNodeMaterial({
      map: floorWeave?.map ?? null,
      normalMap: floorWeave?.normalMap ?? null,
      normalScale: new THREE.Vector2(0.9, 0.9),
      aoMap: floorWeave?.ormMap ?? null,
      roughnessMap: floorWeave?.ormMap ?? null,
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
    new MeshPhysicalNodeMaterial({
      color: new THREE.Color(team.accent),
      roughness: 0.3,
      metalness: 0.9,
      clearcoat: 0.4,
      clearcoatRoughness: 0.2,
    }),
    1.0,
    1.25,
  )

  const decal = envResponse(
    new MeshStandardNodeMaterial({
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

  return {
    carbon,
    carbonMatte,
    paint,
    paintSecondary,
    rearWingPaint,
    accent,
    metal,
    darkMetal,
    titanium,
    exhaust,
    rainLight: new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(3, 0.025, 0.008),
      toneMapped: false,
      alphaTest: 0.5,
      alphaMap: assets.texture('car/rainLight/dot', () => {
        const size = 64
        const { c, x } = canvas2d(size, size)
        x.fillStyle = '#000'
        x.fillRect(0, 0, size, size)
        x.fillStyle = '#fff'
        x.beginPath()
        x.arc(size / 2, size / 2, size * 0.43, 0, Math.PI * 2)
        x.fill()
        const tex = new THREE.CanvasTexture(c)
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping
        tex.colorSpace = THREE.NoColorSpace
        return tex
      }),
    }),
    tyre,
    glass,
    cockpitPanel,
    cockpitTrim,
    cockpitWell,
    brakeDisc,
    brakeDuct,
    caliper,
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
