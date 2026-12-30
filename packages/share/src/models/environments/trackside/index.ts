import { armcoPost as linePost } from './armcoPost'
import { armcoGate as gatePost } from './armcoGate'
import { debrisFencePost as fencePost } from './debrisFencePost'
import { withTracksideBarrierPreview } from './share/tracksideBarrier'

export const armcoPost = withTracksideBarrierPreview(linePost, 'armco')
export const armcoGate = withTracksideBarrierPreview(gatePost, 'armco-gate')
export const debrisFencePost = withTracksideBarrierPreview(
  fencePost,
  'debris-fence',
)
export { concreteWall } from './concreteWall'
export { tecProBlock } from './tecProBlock'
export { tyreStack } from './tyreStack'
export { grandstandModule } from './grandstandModule'
export { grandstandScreen } from './grandstandScreen'
export { startGantry } from './startGantry'
export { floodlight } from './floodlight'
export { sponsorBridge } from './sponsorBridge'
export { recoveryCrane } from './recoveryCrane'
export { chainLinkTexture } from './share/chainLink'
export {
  parkingLot,
  parkingFootprint,
  type ParkingLotOptions,
} from './parkingLot'
