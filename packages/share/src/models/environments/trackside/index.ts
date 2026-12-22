import { armcoPost as linePost } from './armcoPost'
import { armcoGate as gatePost } from './armcoGate'
import { debrisFencePost as fencePost } from './debrisFencePost'
import { withTracksideBarrierPreview } from './tracksideBarrier'

export const armcoPost = withTracksideBarrierPreview(linePost, 'armco')
export const armcoGate = withTracksideBarrierPreview(gatePost, 'armco-gate')
export const debrisFencePost = withTracksideBarrierPreview(
  fencePost,
  'debris-fence',
)

export { armcoPostGeometry, armcoPostMaterial } from './armcoPost'
export { armcoGateGeometry } from './armcoGate'
export {
  debrisFencePostGeometry,
  debrisFencePostMaterial,
} from './debrisFencePost'
export { createTracksidePost, tracksidePostParts } from './tracksidePost'
export { createTracksideBarrier } from './tracksideBarrier'
export type { TracksidePostOptions, TracksidePostType } from './tracksidePost'
export type { TracksideBarrierOptions } from './tracksideBarrier'
export { tecProBlock, tecProBlockGeometry, tecProMaterial } from './tecProBlock'
export { tyreStack, tyreStackGeometry, tyreWallMaterial } from './tyreStack'
export { tyreBelt, tyreBeltGeometry, tyreBeltMaterial } from './tyreBelt'
export { tyreBand, tyreBandGeometry, tyreBandMaterial } from './tyreBand'
export {
  grandstandModule,
  grandstandModuleGeometry,
  grandstandMaterial,
} from './grandstandModule'
export {
  grandstandScreen,
  grandstandScreenGeometry,
  grandstandScreenMaterial,
} from './grandstandScreen'
export {
  DEFAULT_GANTRY_SPAN,
  startGantry,
  startGantryGeometry,
  startGantryMaterial,
} from './startGantry'
export type { GantryOptions } from './startGantry'
