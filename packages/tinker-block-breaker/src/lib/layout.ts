/**
 * The design area is landscape, like the classic: an information panel on
 * each side and the field between them. A narrow window scales the whole
 * picture down rather than reflowing it.
 */
export const DESIGN_WIDTH = 1012
export const DESIGN_HEIGHT = 800

/** Outer margin of the whole layout. */
export const MARGIN = 12
/** Width of the information panel on each side of the field. */
export const PANEL_WIDTH = 150
/** Gap between a panel and the field. */
export const PANEL_GAP = 12
export const LEFT_PANEL_X = MARGIN
export const RIGHT_PANEL_X = DESIGN_WIDTH - MARGIN - PANEL_WIDTH
export const PANEL_TOP = MARGIN
export const PANEL_HEIGHT = DESIGN_HEIGHT - MARGIN * 2
