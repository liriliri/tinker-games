export { formula1 } from './f1'
export { REFERENCE_TEAM } from './share/reference'
export { setTeamRoster, teamIndex } from './share/roster'
export { formula1Definition } from './share/definition'
export type { Formula1Instance } from './share/definition'
export { createCarModel, type CarModel } from './share/chassis'
export { buildWheelSet, type WheelSet, type TyreCompound } from './share/wheels'
export { createCarMaterials, type CarMaterials } from './share/materials'
export { buildLiveryTexture } from './share/livery'
export type {
  CarEntry,
  DetailLevel,
  Driver,
  Formula1Options,
  GridEntry,
  LiveryPainter,
  Team,
  TeamStyle,
  TeamTone,
} from './share/types'

// The Formula 1 stack. The car model is built from it and the game drives it,
// so it is part of the family's public face.
export { assets } from './share/assets'
export {
  makeRng,
  hashSeed,
  rngFor,
  valueNoise,
  seamlessFbm,
  ridged,
  worley,
  type Rng,
  type FbmOptions,
} from './share/rng'
export {
  asphalt,
  brushedMetal,
  carbonFibre,
  cloneMaps,
  concrete,
  crowdSprite,
  fabric,
  grass,
  gravel,
  kerbStripe,
  makeCanvas,
  mapsToMaterial,
  paintedLine,
  setRepeat,
  dataTexture,
  setTextureAnisotropy,
  disposeAll,
  CROWD_COLS,
  CROWD_ROWS,
  type Canvas2D,
  type Ctx2D,
  type MaterialMaps,
  type BrushedMetalOptions,
} from './share/procedural'
