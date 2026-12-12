import LocalStore from 'licia/LocalStore'

const STANDARD_MAPPING = 'standard'

/** Buttons the standard mapping reserves for the d-pad. */
const DPAD_UP = 12
const DPAD_DOWN = 13
const DPAD_LEFT = 14
const DPAD_RIGHT = 15

/** How long a stick push stays usable as a reference for a d-pad press. */
const REFERENCE_MS = 300

/**
 * How long one pad snapshot is reused. A frame reads the pads several times
 * and every call hands back a fresh copy, so a short cache keeps those
 * reads consistent and cuts the browser calls to about one per frame.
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

/** The first connected pad. */
export function firstGamepad(): Gamepad | null {
  for (const pad of getGamepads()) {
    if (pad) return pad
  }
  return null
}

/**
 * The browser applied the W3C standard layout. Its Y axis reports up as
 * negative, which already matches screen coordinates.
 */
export function isStandardMapping(mapping: string) {
  return mapping === STANDARD_MAPPING
}

/**
 * Outside the standard mapping the layout is the device's own, where the
 * vertical axis usually reports up as positive, so the raw value has to be
 * flipped. A learned sign overrides that guess.
 */
export function resolveYFactor(mapping: string, learned: number | null) {
  if (isStandardMapping(mapping)) return 1
  return learned ?? -1
}

/** The d-pad, in screen directions: up is negative. */
export function readDpad(pad: Gamepad): { x: number; y: number } {
  let x = 0
  let y = 0
  if (pad.buttons[DPAD_LEFT]?.pressed) x = -1
  if (pad.buttons[DPAD_RIGHT]?.pressed) x = 1
  if (pad.buttons[DPAD_UP]?.pressed) y = -1
  if (pad.buttons[DPAD_DOWN]?.pressed) y = 1
  return { x, y }
}

const store = new LocalStore('tinker-share-gamepad')

type YFactors = Record<string, number>

/**
 * Resolves the vertical sign of a pad and learns it from the d-pad, the only
 * direction a browser reports unambiguously. Holding the stick while tapping
 * a d-pad direction turns the raw sign into the screen sign. The learned
 * sign is stored per controller, so every game shares what was learned.
 */
export class PadSignResolver {
  private deviceKey = ''
  private factor = 1
  private rawSign = 0
  private rawAt = -Infinity

  /** The factor to apply to the raw vertical axis of this pad. */
  update(pad: Gamepad, now: number): number {
    const key = `${pad.id}::${pad.mapping}`
    if (key !== this.deviceKey) {
      this.deviceKey = key
      this.factor = resolveYFactor(pad.mapping, this.load(pad.id))
      this.rawSign = 0
      this.rawAt = -Infinity
    }

    const raw = pad.axes[1] ?? 0
    if (Math.abs(raw) >= 0.2) {
      this.rawSign = Math.sign(raw)
      this.rawAt = now
    }

    const dpad = readDpad(pad)
    if (dpad.y !== 0 && this.rawSign && now - this.rawAt <= REFERENCE_MS) {
      const learned = dpad.y < 0 ? -this.rawSign : this.rawSign
      if (learned !== this.factor) {
        this.factor = learned
        this.save(pad.id, learned)
      }
    }
    return this.factor
  }

  private load(id: string): number | null {
    const factors = store.get<YFactors>('yFactors') ?? {}
    const factor = factors[id]
    return factor === 1 || factor === -1 ? factor : null
  }

  private save(id: string, factor: number) {
    const factors = store.get<YFactors>('yFactors') ?? {}
    store.set('yFactors', { ...factors, [id]: factor })
  }
}

/** The resolver every game shares, so a learned sign counts for all of them. */
export const padSign = new PadSignResolver()

/**
 * Reads a pad's left stick plus d-pad into a normalised axis pair.
 * The d-pad wins over the stick, matching console layout conventions.
 */
export function readPadAxes(pad: Gamepad, deadzone: number) {
  const factor = padSign.update(pad, performance.now())
  let x = pad.axes[0] ?? 0
  let y = pad.axes[1] ?? 0
  if (Math.abs(x) < deadzone) x = 0
  if (Math.abs(y) < deadzone) y = 0

  const dpad = readDpad(pad)
  if (dpad.x !== 0) x = dpad.x
  if (dpad.y !== 0) y = dpad.y
  else y *= factor

  return { x, y }
}
