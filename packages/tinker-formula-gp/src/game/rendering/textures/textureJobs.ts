import { garageSignTexture } from 'tinker-share/scenes/track/world/environment/garage'
import {
  hoardBackTexture,
  pitBoxTexture,
  screenFeedTexture,
} from 'tinker-share/scenes/track/world/environment/staticTextures'
import * as THREE from 'three'
import {
  assets,
  buildLiveryTexture,
  liveryTextureKey,
  liveryBaseColour,
  setLiveryBaseColour,
  flakeNormalMap,
  bodySurfaceMaps,
  tyreMaps,
  steeringDisplay,
  sleeveMap,
  torsoMap,
  paintHelmet,
  helmetTextureKey,
  numberPanelTexture,
  numberPanelTextureKey,
  createCarbonTwill,
  disposeCarbonTwill,
  type CarbonTwillMaps,
} from 'tinker-share/models/vehicles/formula1'
import { facadeTexture } from 'tinker-share/textures/materials/facade'
import { garageInteriorTexture } from 'tinker-share/models/environments/pitlane'
import { chainLinkTexture } from 'tinker-share/textures/materials/chainLink'
import { asphalt } from 'tinker-share/textures/road/asphalt'
import { concrete } from 'tinker-share/textures/road/concrete'
import { kerbStripe } from 'tinker-share/textures/road/kerbStripe'
import { paintedLine } from 'tinker-share/textures/road/paintedLine'
import { turf } from 'tinker-share/textures/terrain/turf'
import { gravel } from 'tinker-share/textures/terrain/gravel'
import { fabric } from 'tinker-share/textures/materials/fabric'
import { rubber } from 'tinker-share/textures/materials/rubber'
import { brushedMetal } from 'tinker-share/textures/materials/brushedMetal'
import { asphaltDetail } from 'tinker-share/textures/road/asphaltDetail'
import { gridBox } from 'tinker-share/textures/decals/gridBox'
import { crowd } from 'tinker-share/textures/sprites/crowd'
import { smokePuff } from 'tinker-share/textures/sprites/smokePuff'
import { debris } from 'tinker-share/textures/sprites/debris'
import { swirlNormal } from 'tinker-share/textures/masks/swirlNormal'
import { lensDirt } from 'tinker-share/textures/masks/lensDirt'
import {
  surfacePixelTransfers,
  type SurfacePixels,
} from 'tinker-share/lib/textures/surface'
import { fullGrid, withLivery, type GridEntry } from '../../car/teams'
import {
  boardTextures,
  disposeBoardTextures,
  flagTexture,
  trackPaintTexture,
  SPONSORS,
} from 'tinker-share/scenes/track/world/environment/textures'
import type {
  BoardTexturesOptions,
  BoardTexturesResult,
} from 'tinker-share/scenes/track/world/environment/common'
import {
  brakingDistances,
  detectionSign,
  startSign,
  distanceSign,
} from 'tinker-share/scenes/track/world/environment/signTextures'
import { boardOptions } from 'tinker-share/scenes/track/textures/boardOptions'
import isNum from 'licia/isNum'
import { createGradeLut } from './lookOptions'
import {
  serviceRoadConcrete,
  trackAsphalt,
  trackKerbs,
  surfaceOptions,
} from 'tinker-share/scenes/track/textures/surfaceOptions'
import {
  packTexture,
  unpackTexture,
  textureTransfers,
  closeTexturePixels,
  type TexturePixels,
} from 'tinker-share/lib/textures/textureTransfer'

export type BakedTexture =
  | { kind: 'surface'; pixels: SurfacePixels }
  | { kind: 'texture'; pixels: TexturePixels }
  | {
      kind: 'maps'
      maps: Record<string, TexturePixels>
      liveryColour?: [number, number, number]
    }
  | {
      kind: 'board'
      map: TexturePixels
      tint?: TexturePixels
    }
  | {
      kind: 'carbon'
      maps: [TexturePixels, TexturePixels, TexturePixels, TexturePixels]
      size: number
      worldSize: number
      meanColor: [number, number, number]
      normalScale: [number, number]
    }

interface TextureJob {
  key: string
  bake(): BakedTexture
  install(result: BakedTexture): void
}

function surface<Options>(
  recipe: {
    bake(options: Options): SurfacePixels
    fromPixels(options: Options, pixels: SurfacePixels): unknown
  },
  options: Options,
  key: string,
): TextureJob {
  return {
    key,
    bake: () => ({ kind: 'surface', pixels: recipe.bake(options) }),
    install(result) {
      if (result.kind !== 'surface') throw new Error('Expected surface pixels')
      recipe.fromPixels(options, result.pixels)
    },
  }
}

function texture(
  key: string,
  create: () => THREE.Texture,
  assetKey = `tex:${key}`,
): TextureJob {
  return {
    key: assetKey,
    bake: () => ({ kind: 'texture', pixels: packTexture(create()) }),
    install(result) {
      if (result.kind !== 'texture') throw new Error('Expected texture pixels')
      assets.get(assetKey, () => unpackTexture(result.pixels))
    },
  }
}

function maps(
  key: string,
  create: () => Record<string, THREE.Texture>,
): TextureJob {
  return {
    key,
    bake: () => ({
      kind: 'maps',
      maps: Object.fromEntries(
        Object.entries(create()).map(([name, texture]) => [
          name,
          packTexture(texture),
        ]),
      ),
    }),
    install(result) {
      if (result.kind !== 'maps') throw new Error('Expected texture maps')
      assets.maps(key, () =>
        Object.fromEntries(
          Object.entries(result.maps).map(([name, pixels]) => [
            name,
            unpackTexture(pixels),
          ]),
        ),
      )
    },
  }
}

function board(key: string, options: BoardTexturesOptions): TextureJob {
  const cacheKey = `${key}::boards`
  return {
    key: cacheKey,
    bake() {
      const { map, tint } = boardTextures(key, options)
      return {
        kind: 'board',
        map: packTexture(map),
        tint: tint && packTexture(tint),
      }
    },
    install(result) {
      if (result.kind !== 'board') throw new Error('Expected board pixels')
      assets.get<BoardTexturesResult>(
        cacheKey,
        () => ({
          map: unpackTexture(result.map) as THREE.CanvasTexture,
          tint:
            result.tint && (unpackTexture(result.tint) as THREE.CanvasTexture),
        }),
        disposeBoardTextures,
      )
    },
  }
}

const CARBON_WEAVE: TextureJob = {
  key: 'mat:carbonWeave',
  bake() {
    const result = createCarbonTwill()
    try {
      const {
        map,
        normalMap,
        ormMap,
        anisotropyMap,
        size,
        worldSize,
        meanColor,
        normalScale,
      } = result
      return {
        kind: 'carbon',
        size,
        worldSize,
        maps: [
          packTexture(map),
          packTexture(normalMap),
          packTexture(ormMap),
          packTexture(anisotropyMap),
        ],
        meanColor: meanColor.toArray(),
        normalScale: normalScale.toArray(),
      }
    } finally {
      disposeCarbonTwill(result)
    }
  },
  install(result) {
    if (result.kind !== 'carbon') throw new Error('Expected carbon pixels')
    assets.get<CarbonTwillMaps>(
      this.key,
      () => {
        const [map, normalMap, ormMap, anisotropyMap] = result.maps.map(
          (pixels) => unpackTexture(pixels) as THREE.DataTexture,
        )
        return {
          map,
          normalMap,
          ormMap,
          anisotropyMap,
          size: result.size,
          worldSize: result.worldSize,
          meanColor: new THREE.Vector3(...result.meanColor),
          normalScale: new THREE.Vector2(...result.normalScale),
          get aoMap() {
            return this.ormMap
          },
          get roughnessMap() {
            return this.ormMap
          },
          get metalnessMap() {
            return this.ormMap
          },
        }
      },
      disposeCarbonTwill,
    )
  },
}

function textureImages(
  result: Exclude<BakedTexture, { kind: 'surface' }>,
): TexturePixels[] {
  switch (result.kind) {
    case 'texture':
      return [result.pixels]
    case 'maps':
      return Object.values(result.maps)
    case 'board':
      return result.tint ? [result.map, result.tint] : [result.map]
    case 'carbon':
      return result.maps
  }
}

export function bakedTextureTransfers(result: BakedTexture): Transferable[] {
  return result.kind === 'surface'
    ? surfacePixelTransfers(result.pixels)
    : [...new Set(textureImages(result).flatMap(textureTransfers))]
}

export function releaseBakedTexture(result: BakedTexture): void {
  if (result.kind !== 'surface')
    textureImages(result).forEach(closeTexturePixels)
}

function liveryJob(entry: GridEntry, highResolution = false): TextureJob {
  const { team, driver, seat } = entry
  const liveryKey = liveryTextureKey(team, driver, highResolution)
  const key = `prewarm:${liveryKey}`
  return {
    key,
    bake() {
      const livery = buildLiveryTexture(team, driver, seat, highResolution)
      const { r, g, b } = liveryBaseColour(livery)
      return {
        kind: 'maps',
        liveryColour: [r, g, b],
        maps: {
          [liveryKey]: packTexture(livery),
          [numberPanelTextureKey(team, driver)]: packTexture(
            numberPanelTexture(team, driver),
          ),
          [helmetTextureKey(entry, false)]: packTexture(
            paintHelmet(entry, false),
          ),
          ['sleeve/' + team.primary]: packTexture(sleeveMap(team.primary)),
          ['torso/' + team.primary]: packTexture(torsoMap(team.primary)),
        },
      }
    },
    install(result) {
      if (result.kind !== 'maps') throw new Error('Expected car textures')
      for (const [name, pixels] of Object.entries(result.maps)) {
        const texture = assets.texture(name, () => unpackTexture(pixels))
        if (name === liveryKey && result.liveryColour)
          setLiveryBaseColour(texture, result.liveryColour)
      }
      assets.get(key, () => true)
    },
  }
}

export const FIXED_TEXTURE_JOBS: TextureJob[] = [
  ...Object.entries(trackAsphalt).map(([name, options]) =>
    surface(asphalt, options, `asphalt/${name}`),
  ),
  surface(turf, {}, 'trackside turf'),
  surface(gravel, {}, 'gravel'),
  surface(concrete, serviceRoadConcrete, 'service road concrete'),
  surface(concrete, surfaceOptions.city, 'city'),
  surface(concrete, { stain: 0.55 }, 'trackside concrete'),
  surface(brushedMetal, { roughBase: 0.45 }, 'trackside galvanised steel'),
  surface(fabric, { size: 256, colour: [1, 1, 1] }, 'traffic seat fabric'),
  surface(rubber, { size: 256, scuff: 0.16 }, 'traffic tyres'),
  surface(concrete, surfaceOptions.negativeKerb, 'negative kerb'),
  surface(kerbStripe, trackKerbs.flat, 'flat kerb'),
  surface(kerbStripe, trackKerbs.sausage, 'sausage kerb'),
  surface(paintedLine, surfaceOptions.lines, 'track lines'),
  surface(fabric, surfaceOptions.cockpitKnit, 'cockpit knit'),
  surface(rubber, { scuff: 0.35 }, 'tyre rubber'),
  surface(
    brushedMetal,
    { roughBase: 0.26, anisotropy: 1, key: 'mat:metalSrc:alu' },
    'aluminium',
  ),
  surface(
    brushedMetal,
    { roughBase: 0.34, anisotropy: 1.4, key: 'mat:metalSrc:titanium' },
    'titanium',
  ),
  surface(
    brushedMetal,
    { roughBase: 0.62, anisotropy: 0.4, key: 'mat:metalSrc:brake' },
    'brakes',
  ),
  texture('flake normal', flakeNormalMap, 'mat:flakeNormal'),
  maps('livery/bodySurface', () => ({ ...bodySurfaceMaps() })),
  maps('wheels/tyremaps/soft', () => ({ ...tyreMaps('soft') })),
  texture('track/detail', asphaltDetail.create),
  texture('track/gridAtlas', gridBox.create),
  texture('env/facade', facadeTexture),
  texture('env/fenceTex', chainLinkTexture),
  texture('env/crowd', () => crowd.create({})),
  texture('env/flags', flagTexture),
  texture('env/garageSign', garageSignTexture),
  texture('env/garageInteriorSheet', garageInteriorTexture),
  ...Array.from({ length: 10 }, (_, index) => {
    const gear = index - 1
    return texture(`controls/gear/${gear}`, () => steeringDisplay(gear))
  }),
  texture('env/screenFeed', screenFeedTexture),
  texture('env/pitboxTex', pitBoxTexture),
  texture('env/hoardBack', hoardBackTexture),
  texture('env/signDrsDetect', detectionSign),
  texture('env/signDrsStart', startSign),
  ...brakingDistances.map((distance) =>
    texture(`env/signD${distance}`, () => distanceSign(distance)),
  ),
  ...Object.entries(boardOptions).map(([key, options]) => board(key, options)),
  ...SPONSORS.map((sponsor) => {
    const key = `env/paint-${sponsor.n}`
    return texture(key, () => trackPaintTexture(key, sponsor))
  }),
  CARBON_WEAVE,
  texture('effects/grade', createGradeLut),
  texture('effects/smoke', smokePuff.create),
  texture('effects/debris', debris.create),
  texture('effects/swirl', swirlNormal.create),
  texture('effects/lensDirt', lensDirt.create),
  ...fullGrid().map((entry) => liveryJob(entry)),
]

export type TextureRequest =
  | number
  | { driver: number; livery: number; highResolution?: boolean }

export function getTextureJob(request: TextureRequest): TextureJob {
  if (isNum(request)) return FIXED_TEXTURE_JOBS[request]
  return liveryJob(
    withLivery(fullGrid()[request.driver], request.livery),
    request.highResolution,
  )
}
