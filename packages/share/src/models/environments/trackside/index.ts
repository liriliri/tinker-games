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
export { tecProBlock } from './tecProBlock'
export { tyreStack } from './tyreStack'
export { tyreBelt } from './tyreBelt'
export { tyreBand } from './tyreBand'
export { grandstandModule } from './grandstandModule'
export { grandstandScreen } from './grandstandScreen'
export { startGantry } from './startGantry'
