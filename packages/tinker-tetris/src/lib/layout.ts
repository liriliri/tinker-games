import { BOARD_WIDTH, VISIBLE_ROWS } from '../game/constants'

export const DESIGN_WIDTH = 960
export const DESIGN_HEIGHT = 560

/** Size of one board cell in design pixels. */
export const CELL = 22
export const BOARD_PIXEL_WIDTH = BOARD_WIDTH * CELL
export const BOARD_PIXEL_HEIGHT = VISIBLE_ROWS * CELL

/** Breathing room above the top bar, so the header text is not flush. */
export const HEADER_TOP = 18

const TOP_BAR_HEIGHT = 72
export const BOARD_TOP = TOP_BAR_HEIGHT + 12
/** Thickness of the coloured frame around the well, in design pixels. */
export const BOARD_FRAME_THICKNESS = 7

export const HOLD_BOX_SIZE = 64
/** The next column is as wide as the hold box, so both previews match. */
export const NEXT_BOX_WIDTH = HOLD_BOX_SIZE
/** Largest block a preview may draw; each box fits itself below this. */
export const PREVIEW_CELL = 18

const BLOCK_GAP = 16
const SIDE_GAP = 40

export interface PlayerLayout {
  index: number
  holdX: number
  boardX: number
  nextX: number
}

/**
 * Places the play blocks of one or two players. A block is the hold box, the
 * board and the next queue side by side; two blocks are mirrored around the
 * centre so the screen stays balanced.
 */
export function playerLayouts(count: number): PlayerLayout[] {
  const blockWidth =
    HOLD_BOX_SIZE + BLOCK_GAP + BOARD_PIXEL_WIDTH + BLOCK_GAP + NEXT_BOX_WIDTH
  const total = count * blockWidth + (count - 1) * SIDE_GAP
  const left = Math.round((DESIGN_WIDTH - total) / 2)

  const layouts: PlayerLayout[] = []
  for (let i = 0; i < count; i++) {
    const origin = left + i * (blockWidth + SIDE_GAP)
    layouts.push({
      index: i,
      holdX: origin,
      boardX: origin + HOLD_BOX_SIZE + BLOCK_GAP,
      nextX: origin + HOLD_BOX_SIZE + BLOCK_GAP + BOARD_PIXEL_WIDTH + BLOCK_GAP,
    })
  }
  return layouts
}
