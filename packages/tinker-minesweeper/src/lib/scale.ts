import { RELAYOUT_EVENT, createScale } from 'tinker-share/lib/scale'
import {
  computeCellSize,
  computeGamePixelHeight,
} from '../game/objects/gridLayout'
import { FIELD_WIDTH, getReferenceGameHeight } from './layout'

/**
 * The game is fitted against the tallest level, so the render scale stays
 * the same when the player moves to another one. The canvas itself is only
 * as tall as the level on screen.
 */
const scale = createScale({
  width: FIELD_WIDTH,
  height: getReferenceGameHeight,
  renderHeight: () => computeGamePixelHeight(computeCellSize()),
})

export { RELAYOUT_EVENT }
export const s = scale.s
export const applyRenderScale = scale.apply
export const bindRenderScale = scale.bind
