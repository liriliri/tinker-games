/**
 * Standard pit-bay dimensions, metres. One bay of the pit building.
 */
export const GARAGE = {
  /** Bay pitch — the width of one bay. */
  width: 17.0,
  /** Bay depth. */
  depth: 15.0,
  /** Eaves height. */
  eaves: 7.4,
  /** Door opening width. */
  openingWidth: 11.6,
  /** Door opening height. */
  openingHeight: 4.7,
  /** Depth of the lit working bay. */
  bayDepth: 7.2,
} as const

/** Interior width — the opening plus a little slack on each side. */
export const GARAGE_INTERIOR_WIDTH = GARAGE.openingWidth + 1.0
