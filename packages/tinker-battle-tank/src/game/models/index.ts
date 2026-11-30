export { TANK_PALETTES, resolveBotPalette, powerUpFlashAmount } from './palette'
export type { TankPalette } from './palette'
export {
  createShieldModel,
  createBulletModel,
  createEagleModel,
  createPowerUpModel,
  preloadEagleModel,
  EAGLE_GLOW_ALIVE,
} from './props'
export {
  brickTintRgb,
  createBrickGeometry,
  createBrickMaps,
  createBrickMaterial,
} from './brick'
export {
  createSteelGeometry,
  createSteelMaps,
  createSteelMaterial,
} from './steel'
export {
  createGroundPlane,
  createConcreteMaps,
  createConcreteMaterial,
} from './concrete'
export type { ConcreteMaps } from './concrete'
export {
  createSlabMaps,
  createSlabMaterial,
  createWorldUvRoundedBox,
} from './slab'
export {
  buildSnowWallCells,
  createSnowGeometry,
  createSnowMaps,
  createSnowMaskTexture,
  createSnowMaterial,
} from './snow'
export type { SnowMaps } from './snow'
export { createCraterMaps, createCraterMaterial } from './crater'
export type { CraterMaps } from './crater'
export { createTreeGeometry, createTreeMaterial } from './tree'
export {
  RIVER_DEPTH,
  RIVER_WATER_OFFSET,
  createRiverCurbGeometry,
  createRiverCurbMaterial,
  createRiverFloorMaterial,
  createRiverMaterial,
} from './river'
export { createTankModel, tankTrackHalfWidth } from './buildTank'
export { applyCamoMap } from './camo'
