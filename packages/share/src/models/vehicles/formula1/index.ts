export { formula1Definition } from './share/definition'
export type { Formula1Instance } from './share/definition'
export { createCarModel, type CarModel } from './share/buildCar'
export { buildWheelSet, type WheelSet } from './share/wheels/wheelSet'
export { COMPOUNDS, tyreMaps } from './share/wheels/tyre'
export { steeringDisplay } from './share/steering/controller'
export {
  controlWeaveOptions,
  controlKnitOptions,
} from './share/steering/surfaces'
export {
  STEERING_WHEEL_SCALE,
  WHEEL_TILT,
  steeringAngle,
} from './share/steering/geometry'
export { bodySurfaceMaps } from './share/livery/surface'
export type { TyreCompound } from './share/wheels/tyre'
export { createCarMaterials } from './share/materials/createMaterials'
export {
  createCarbonTwill,
  disposeCarbonTwill,
  type CarbonTwillMaps,
} from './share/materials/carbonTwill'
export { flakeNormalMap } from './share/materials/maps'
export type { CarMaterials } from './share/materials/types'
export {
  gloves as driverGloves,
  wristPoint as driverWristPoint,
} from './share/driver/gloves'
export { sleeveMap, torsoMap } from './share/driver/suit'
export { paintHelmet, helmetTextureKey } from './share/driver/helmet'
export {
  numberPanelTexture,
  numberPanelTextureKey,
} from './share/livery/decals'
export { rearWingTexture } from './share/livery/rearWing'
export { buildLiveryTexture, liveryTextureKey } from './share/livery/texture'
export { liveryBaseColour, setLiveryBaseColour } from './share/livery/baseColour'
export type {
  CarEntry,
  DetailLevel,
  Driver,
  Formula1Options,
  FormulaKit,
  GridEntry,
  LiveryPainter,
  Team,
  TeamStyle,
  TeamTone,
} from './share/types'

export { assets } from './share/assets'
export { w17, default as w17Kit } from './w17'
export { sf26, default as sf26Kit } from './sf26'
export { mcl40, default as mcl40Kit } from './mcl40'
export { rb22, default as rb22Kit } from './rb22'
export { raceDriver, steeringWheel } from './crew'
export { createDistantCar } from './share/distant'
