export const BOARD_WIDTH = 10
export const VISIBLE_ROWS = 19
export const HIDDEN_ROWS = 4
export const BOARD_ROWS = HIDDEN_ROWS + VISIBLE_ROWS

export const EMPTY_CELL = -1

export const DAS_DELAY = 0.17
export const ARR_RATE = 0.05
export const SOFT_DROP_INTERVAL = 0.05
export const LOCK_DELAY = 0.5
export const MAX_LOCK_RESETS = 15
export const NEXT_COUNT = 5

export const SOFT_DROP_SCORE = 1
export const HARD_DROP_SCORE = 2

/** Solo marathon: one level per 10 lines, capped like the reference game. */
export const SOLO_LINES_PER_LEVEL = 10
export const SOLO_MAX_LEVEL = 15
/** Versus: the shared level rises as both players clear lines together. */
export const VERSUS_LINES_PER_LEVEL = 8
export const VERSUS_MAX_LEVEL = 10

export const MIN_GRAVITY_INTERVAL = 1 / 120

/** At most this many queued garbage rows may enter on a single lock. */
export const GARBAGE_CAP_PER_LOCK = 8
export const COMBO_SEND_CAP = 5
