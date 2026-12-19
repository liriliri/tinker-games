import { RELAYOUT_EVENT, createScale } from 'tinker-share/lib/scale'
import { GAME_HEIGHT, GAME_WIDTH } from './layout'

/**
 * The size the game is authored against, in design pixels. The render scale
 * fits it to the window.
 */
const scale = createScale({ width: GAME_WIDTH, height: GAME_HEIGHT })

export { RELAYOUT_EVENT }
export const s = scale.s
export const applyRenderScale = scale.apply
export const bindRenderScale = scale.bind
