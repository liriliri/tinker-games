/**
 * Gamepad helpers shared by the in-game controls and the main menu.
 *
 * Both read the same physical pad layout (left stick + d-pad), so the button
 * mapping lives here instead of being duplicated per consumer.
 */

/** Dead zone while driving — tight, so stick drift cannot creep the tank. */
export const DRIVE_GAMEPAD_DEADZONE = 0.28

/** Dead zone while navigating menus — looser, the stick acts as a cursor. */
export const MENU_GAMEPAD_DEADZONE = 0.45

/**
 * How long one pad snapshot is reused.
 *
 * The frame reads the pads several times (driving, pause, HUD), and every
 * navigator.getGamepads() call hands back a fresh copy. A short cache keeps
 * those reads consistent and cuts the browser calls to about one per frame,
 * while still refreshing between frames.
 */
const SNAPSHOT_MS = 4

let snapshot: (Gamepad | null)[] = []
let snapshotAt = -Infinity

/** The pads of the current frame. */
export function getGamepads(): (Gamepad | null)[] {
  const now = performance.now()
  if (now - snapshotAt > SNAPSHOT_MS) {
    snapshot = Array.from(navigator.getGamepads?.() ?? [])
    snapshotAt = now
  }
  return snapshot
}

/**
 * Reads a pad's left stick plus d-pad into a normalised axis pair.
 * The d-pad wins over the stick, matching console layout conventions.
 */
export function readPadAxes(pad: Gamepad, deadzone: number) {
  let x = pad.axes[0] ?? 0
  let y = pad.axes[1] ?? 0
  if (Math.abs(x) < deadzone) x = 0
  if (Math.abs(y) < deadzone) y = 0

  if (pad.buttons[14]?.pressed) x = -1
  if (pad.buttons[15]?.pressed) x = 1
  if (pad.buttons[12]?.pressed) y = -1
  if (pad.buttons[13]?.pressed) y = 1

  return { x, y }
}
