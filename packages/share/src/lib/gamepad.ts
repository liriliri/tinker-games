import isMac from 'licia/isMac'
import LocalStore from 'licia/LocalStore'
import toNum from 'licia/toNum'

const STANDARD_MAPPING = 'standard'

/**
 * The legacy macOS HID backend appends the vendor and product pair to the
 * id, while the GameController backend used since Chromium 147 omits it.
 */
const LEGACY_HID_ID = /Vendor:\s*([0-9a-f]{4})\s+Product:\s*([0-9a-f]{4})/i

/**
 * Controllers whose HID report is up-positive while the macOS standard
 * mapping forwards the Y axis unchanged, so the runtime reports up as +1.
 */
const INVERTED_Y_DEVICES = new Set(['045e:028e'])

/**
 * Chromium 147 switched to the GameController backend, which negates the
 * axis itself; earlier runtimes report the inverted value.
 */
const FIXED_FROM_CHROMIUM = 147

function isLegacyRuntime(): boolean {
  if (typeof navigator === 'undefined') return true
  const match = /Chrome\/(\d+)/.exec(navigator.userAgent ?? '')
  if (!match) return true
  return toNum(match[1]) < FIXED_FROM_CHROMIUM
}

/**
 * The id only proves which backend built it, so the runtime is checked too:
 * a later runtime could keep the suffix while already reporting a correct
 * sign, and flipping it again would invert the axis.
 */
function needsYInversion(id: string, mapping: string): boolean {
  if (!isMac || !isLegacyRuntime()) return false
  if (mapping !== STANDARD_MAPPING) return false
  const match = LEGACY_HID_ID.exec(id)
  if (!match) return false
  const key = `${match[1].toLowerCase()}:${match[2].toLowerCase()}`
  return INVERTED_Y_DEVICES.has(key)
}

/** Buttons the standard mapping reserves. */
const BUTTON_A = 0
const BUTTON_B = 1
const BUTTON_X = 2
const BUTTON_Y = 3
const BUTTON_L1 = 4
const BUTTON_R1 = 5
const BUTTON_L2 = 6
const BUTTON_R2 = 7
const BUTTON_SELECT = 8
const BUTTON_START = 9
const BUTTON_L3 = 10
const BUTTON_R3 = 11
const BUTTON_UP = 12
const BUTTON_DOWN = 13
const BUTTON_LEFT = 14
const BUTTON_RIGHT = 15

/**
 * How long one poll snapshot is reused. A frame reads the pads through the
 * getters several times, so a short cache keeps every read on the same
 * snapshot and cuts the browser calls to about one per frame.
 */
const SNAPSHOT_MS = 4

/** How long a stick push stays usable as a reference for a d-pad press. */
const REFERENCE_MS = 300

/** The browser's own pad. */
type RawPad = Gamepad

export interface Stick {
  x: number
  y: number
}

export interface GamepadButton {
  pressed: boolean
  value: number
}

type YFactors = Record<string, number>

/** The learned signs, kept between sessions. */
const store = new LocalStore('tinker-share-gamepad')

/**
 * The key a learned sign is stored under: one controller in one layout, so
 * a pad that reports another layout later starts from its own guess again.
 */
function factorKey(id: string, mapping: string): string {
  return `${id}::${mapping}`
}

function loadYFactor(key: string): number | null {
  const factors = store.get<YFactors>('yFactors') ?? {}
  const factor = factors[key]
  return factor === 1 || factor === -1 ? factor : null
}

function saveYFactor(key: string, factor: number) {
  const factors = store.get<YFactors>('yFactors') ?? {}
  store.set('yFactors', { ...factors, [key]: factor })
}

/**
 * The vertical sign a controller starts with.
 *
 * The browser applied the W3C standard layout means the raw axis already
 * reports up as negative, so the sign stays. A legacy macOS runtime is the
 * exception: it keeps the standard layout but forwards the inverted axis,
 * so the sign starts flipped.
 *
 * Outside the standard layout the convention belongs to the device, where up
 * is usually positive, so the raw value has to be flipped. A learned sign
 * overrides both guesses, because it was measured on the device.
 */
function resolveFactor(id: string, mapping: string): number {
  const learned = loadYFactor(factorKey(id, mapping))
  if (learned !== null) return learned
  if (mapping === STANDARD_MAPPING) {
    return needsYInversion(id, mapping) ? -1 : 1
  }
  return -1
}

function pressed(pad: RawPad, index: number): boolean {
  return !!pad.buttons[index]?.pressed
}

/**
 * The vertical sign of one controller.
 *
 * The d-pad is the only direction a browser states for sure, so holding the
 * stick while tapping a d-pad direction reveals the sign, which is then
 * remembered per controller and layout.
 */
class PadSign {
  private deviceKey = ''
  private rawSign = 0
  private rawAt = -Infinity
  private factor = 1

  update(pad: RawPad, now: number): number {
    const mapping = pad.mapping ?? ''
    const key = factorKey(pad.id, mapping)
    if (key !== this.deviceKey) {
      this.deviceKey = key
      this.factor = resolveFactor(pad.id, mapping)
      this.rawSign = 0
      this.rawAt = -Infinity
    }

    const raw = pad.axes[1] ?? 0
    if (Math.abs(raw) >= 0.2) {
      this.rawSign = Math.sign(raw)
      this.rawAt = now
    }

    const up = pressed(pad, BUTTON_UP)
    const down = pressed(pad, BUTTON_DOWN)
    if ((up || down) && this.rawSign && now - this.rawAt <= REFERENCE_MS) {
      const learned = up ? -this.rawSign : this.rawSign
      if (learned !== this.factor) {
        this.factor = learned
        saveYFactor(key, learned)
      }
    }
    return this.factor
  }
}

/**
 * One controller, shaped like a Phaser gamepad: the same fields the browser
 * and Phaser expose, with the sticks turned into screen directions.
 */
export class GamepadState {
  readonly id: string
  readonly index: number
  connected = false
  /** The sticks, in screen directions: up is negative. */
  leftStick: Stick = { x: 0, y: 0 }
  rightStick: Stick = { x: 0, y: 0 }
  /** The d-pad, under the standard mapping. */
  up = false
  down = false
  left = false
  right = false
  A = false
  B = false
  X = false
  Y = false
  L1 = false
  L2 = false
  R1 = false
  R2 = false
  L3 = false
  R3 = false
  start = false
  select = false
  /** Every button, in the browser's order. */
  buttons: GamepadButton[] = []

  constructor(id: string, index: number) {
    this.id = id
    this.index = index
  }
}

export type GamepadEventName = 'connected' | 'disconnected' | 'down' | 'up'

/** Every event carries the pad and its index; button events add the button. */
type AnyListener = (
  pad: GamepadState,
  index: number,
  button: number,
  value: number,
) => void

interface ListenerEntry {
  handler: AnyListener
  context?: unknown
}

/** What the manager keeps for one controller between polls. */
interface PadTracker {
  sign: PadSign
  /** The button flags of the previous poll, used to spot the edges. */
  wasDown: boolean[]
}

/**
 * Reads the controllers, shaped like Phaser's gamepad plugin but with the
 * vertical sign fixed.
 */
export class GamepadManager {
  private states: GamepadState[] = []
  private trackers: (PadTracker | undefined)[] = []
  private polledAt = -Infinity
  private listeners: { [K in GamepadEventName]: ListenerEntry[] } = {
    connected: [],
    disconnected: [],
    down: [],
    up: [],
  }

  constructor() {
    if (typeof window === 'undefined') return
    // The browser only reports a pad once it is touched, so the poll has to
    // run on the connect events too.
    window.addEventListener('gamepadconnected', () => this.refresh())
    window.addEventListener('gamepaddisconnected', () => this.refresh())
  }

  /** The number of connected controllers. */
  get total(): number {
    this.update()
    let total = 0
    for (const state of this.states) {
      if (state?.connected) total++
    }
    return total
  }

  /** Every connected controller. */
  getAll(): GamepadState[] {
    this.update()
    return this.states.filter((state) => state.connected)
  }

  /** The controller at a browser index, or null when it is not connected. */
  getPad(index: number): GamepadState | null {
    this.update()
    const state = this.states[index]
    return state && state.connected ? state : null
  }

  /** The first connected controller. */
  first(): GamepadState | null {
    return this.getAll()[0] ?? null
  }

  on(
    event: 'connected' | 'disconnected',
    handler: (pad: GamepadState, index: number) => void,
    context?: unknown,
  ): void
  on(
    event: 'down' | 'up',
    handler: (
      pad: GamepadState,
      index: number,
      button: number,
      value: number,
    ) => void,
    context?: unknown,
  ): void
  on(event: GamepadEventName, handler: AnyListener, context?: unknown): void {
    this.listeners[event].push({ handler, context })
  }

  off(event: GamepadEventName, handler: AnyListener, context?: unknown): void {
    const list = this.listeners[event]
    const index = list.findIndex(
      (entry) => entry.handler === handler && entry.context === context,
    )
    if (index >= 0) list.splice(index, 1)
  }

  /** Polls the browser and refreshes every controller. Call it once a frame. */
  update() {
    const now = performance.now()
    if (now - this.polledAt < SNAPSHOT_MS) return
    this.polledAt = now

    const pads = navigator.getGamepads?.() ?? []
    for (let index = 0; index < pads.length; index++) {
      const raw = pads[index]
      if (!raw) continue
      let state = this.states[index]
      if (!state) {
        state = new GamepadState(raw.id, index)
        this.states[index] = state
      }
      this.sync(state, raw, now)
    }

    for (let index = 0; index < this.states.length; index++) {
      const state = this.states[index]
      if (!state?.connected || pads[index]) continue
      state.connected = false
      this.emit('disconnected', state, index)
    }
  }

  private sync(state: GamepadState, raw: RawPad, now: number) {
    const wasConnected = state.connected
    const tracker = (this.trackers[state.index] ??= {
      sign: new PadSign(),
      wasDown: [],
    })
    const factor = tracker.sign.update(raw, now)

    state.connected = raw.connected

    state.leftStick.x = raw.axes[0] ?? 0
    state.leftStick.y = factor * (raw.axes[1] ?? 0)
    state.rightStick.x = raw.axes[2] ?? 0
    state.rightStick.y = factor * (raw.axes[3] ?? 0)

    state.up = pressed(raw, BUTTON_UP)
    state.down = pressed(raw, BUTTON_DOWN)
    state.left = pressed(raw, BUTTON_LEFT)
    state.right = pressed(raw, BUTTON_RIGHT)
    state.A = pressed(raw, BUTTON_A)
    state.B = pressed(raw, BUTTON_B)
    state.X = pressed(raw, BUTTON_X)
    state.Y = pressed(raw, BUTTON_Y)
    state.L1 = pressed(raw, BUTTON_L1)
    state.L2 = pressed(raw, BUTTON_L2)
    state.R1 = pressed(raw, BUTTON_R1)
    state.R2 = pressed(raw, BUTTON_R2)
    state.L3 = pressed(raw, BUTTON_L3)
    state.R3 = pressed(raw, BUTTON_R3)
    state.start = pressed(raw, BUTTON_START)
    state.select = pressed(raw, BUTTON_SELECT)

    this.readButtons(state, raw)
    if (!wasConnected) this.emit('connected', state, state.index)
    this.reportEdges(state, tracker)
  }

  /**
   * Copies the button values into the state. The objects stay in place, so a
   * poll does not allocate a new set of them.
   */
  private readButtons(state: GamepadState, raw: RawPad) {
    const buttons = state.buttons
    const rawButtons = raw.buttons
    for (let i = 0; i < rawButtons.length; i++) {
      const rawButton = rawButtons[i]
      const button = buttons[i]
      if (button) {
        button.pressed = rawButton.pressed
        button.value = rawButton.value
      } else {
        buttons.push({ pressed: rawButton.pressed, value: rawButton.value })
      }
    }
    if (buttons.length > rawButtons.length) buttons.length = rawButtons.length
  }

  /** Reports the buttons that changed since the last poll. */
  private reportEdges(state: GamepadState, tracker: PadTracker) {
    const previous = tracker.wasDown
    for (let i = 0; i < state.buttons.length; i++) {
      const button = state.buttons[i]
      const was = previous[i] ?? false
      if (button.pressed && !was) {
        this.emit('down', state, state.index, i, button.value)
      } else if (!button.pressed && was) {
        this.emit('up', state, state.index, i, button.value)
      }
      previous[i] = button.pressed
    }
  }

  /** Polls right away, ignoring the snapshot cache. */
  private refresh() {
    this.polledAt = -Infinity
    this.update()
  }

  private emit(
    event: GamepadEventName,
    pad: GamepadState,
    index: number,
    button = -1,
    value = 0,
  ) {
    for (const entry of this.listeners[event]) {
      entry.handler.call(entry.context, pad, index, button, value)
    }
  }
}

/** The shared controller reader, mirroring `scene.input.gamepad`. */
export const gamepads = new GamepadManager()
