import { RELAYOUT_EVENT, createCanvasScale } from 'tinker-share/lib/scale'
import { DESIGN_HEIGHT, DESIGN_WIDTH } from './layout'

/**
 * The size the game is authored against, in design pixels. The canvas covers
 * the whole window and the design area sits centred inside it.
 */
const scale = createCanvasScale({
  width: DESIGN_WIDTH,
  height: DESIGN_HEIGHT,
})

export { RELAYOUT_EVENT }
export const s = scale.s
export const getRenderScale = scale.getRenderScale
export const toDesignX = scale.toDesignX
export const getVisibleArea = scale.getVisibleArea
export const getVisibleDesignArea = scale.getVisibleDesignArea
export const centerDesignArea = scale.centerDesignArea
export const bindRenderScale = scale.bind
