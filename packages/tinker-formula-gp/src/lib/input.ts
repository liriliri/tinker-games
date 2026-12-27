/**
 * FORMULA GP — normalises keyboard and gamepad input into one control state;
 * keyboard axes ramp like analog input, while gamepad axes use a deadzone and
 * response curve.
 */
import { clamp, lerp, smoothstep } from 'tinker-share/lib/math'
import { gamepads, type GamepadState } from 'tinker-share/lib/gamepad'

interface ControlState {
  /** -1 (full left) .. +1 (full right). */
  steer: number
  /** throttle / brake: 0 .. 1. */
  throttle: number
  brake: number
  brakeHeld: boolean
  drs: boolean
  ers: boolean
  lookBack: boolean
}

/** Edge-triggered actions, cleared by `endFrame()`. */
interface InputActions {
  camera: boolean
  reset: boolean
}

type InputListener = () => void

const KEYMAP: Readonly<Record<string, readonly string[] | undefined>> = {
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  throttle: ['ArrowUp', 'KeyW'],
  brake: ['ArrowDown', 'KeyS'],
  drs: ['KeyF'],
  ers: ['KeyR'],
  camera: ['KeyC'],
  reset: ['KeyX'],
  look: ['KeyV'],
}

// Time in seconds for a keyboard axis to travel from zero to full input.
const STEER_IN_SLOW = 0.16
const STEER_IN_LOW_SPEED = 0.32
const STEER_IN_FAST = 0.3
const STEER_CENTER = 0.11
const STEER_CENTER_LOW_SPEED = 0.08
const THROTTLE_PRESS = 0.22
const THROTTLE_RELEASE = 0.11
const BRAKE_PRESS = 0.15
const BRAKE_RELEASE = 0.1
const DEADZONE = 0.08

function approach(
  current: number,
  target: number,
  rate: number,
  dt: number,
): number {
  return (
    current +
    Math.sign(target - current) *
      Math.min(Math.abs(target - current), rate * dt)
  )
}

export class Input {
  target: EventTarget
  keys: Set<string>

  private keySteer = 0
  deadzone: number

  state: ControlState

  actions: InputActions
  _listeners: Map<string, InputListener[]>
  readonly _actions: (keyof InputActions)[]
  // Preserve taps shorter than one physics step.
  _tapped: Set<string>

  _onKeyDown: (e: Event) => void
  _onKeyUp: (e: Event) => void
  _onBlur: () => void

  constructor(target: EventTarget = window) {
    this.target = target
    this.keys = new Set<string>()

    this.deadzone = DEADZONE

    this.state = {
      steer: 0,
      throttle: 0,
      brake: 0,
      brakeHeld: false,
      drs: false,
      ers: false,
      lookBack: false,
    }

    this.actions = {
      camera: false,
      reset: false,
    }
    this._listeners = new Map<string, InputListener[]>()
    this._actions = Object.keys(this.actions) as Array<keyof InputActions>
    this._tapped = new Set<string>()

    this._onKeyDown = (e: Event): void => {
      const code = (e as KeyboardEvent).code
      if (!this.keys.has(code)) this._tapped.add(code)
      this.keys.add(code)
      if (code === 'Space' || code.startsWith('Arrow')) e.preventDefault()
    }
    this._onKeyUp = (e: Event): void => {
      this.keys.delete((e as KeyboardEvent).code)
    }
    this._onBlur = (): void => {
      this.keys.clear()
      this._tapped.clear()
    }

    target.addEventListener('keydown', this._onKeyDown)
    target.addEventListener('keyup', this._onKeyUp)
    target.addEventListener('blur', this._onBlur)
  }

  isDown(action: string): boolean {
    const codes = KEYMAP[action]
    return codes ? codes.some((c) => this.keys.has(c)) : this.keys.has(action)
  }

  _pressed(action: string): boolean {
    const codes = KEYMAP[action] ?? [action]
    return codes.some((c) => this._tapped.has(c))
  }

  on(name: string, cb: InputListener): this {
    let list = this._listeners.get(name)
    if (!list) {
      list = []
      this._listeners.set(name, list)
    }
    list.push(cb)
    return this
  }

  _emit(name: string): void {
    const l = this._listeners.get(name)
    if (l) for (const cb of l) cb()
  }

  _readGamepad(): GamepadState | null {
    return gamepads.first()
  }

  _curve(v: number): number {
    const dz = this.deadzone
    const s = Math.sign(v)
    const a = Math.abs(v)
    if (a < dz) return 0
    const n = (a - dz) / (1 - dz)
    return s * lerp(n, n * n, 0.4)
  }

  update(dt: number, speed: number): ControlState {
    const s = this.state

    const pad = this._readGamepad()

    if (pad) {
      this.keySteer = 0
      s.steer = this._curve(pad.leftStick.x)
      // Triggers stay analog; A is a digital full-throttle fallback.
      s.throttle = pad.buttons[7]?.value ?? 0
      s.brake = pad.buttons[6]?.value ?? 0
      s.brakeHeld = s.brake > 0.15
      if (pad.A) s.throttle = Math.max(s.throttle, 1)
      s.drs = pad.X
      s.ers = pad.Y
    } else {
      // Round the ends of the key ramp so short corrections at speed stay small.
      const want =
        Number(this.isDown('right') || this._pressed('right')) -
        Number(this.isDown('left') || this._pressed('left'))
      const returning = want === 0 || want * this.keySteer < 0
      const lowSpeed = 1 - smoothstep(5, 19, speed)
      const speedBlend = smoothstep(16, 56, speed)
      const steerTime = returning
        ? lerp(STEER_CENTER, STEER_CENTER_LOW_SPEED, lowSpeed)
        : lerp(
            lerp(STEER_IN_SLOW, STEER_IN_FAST, speedBlend),
            STEER_IN_LOW_SPEED,
            lowSpeed,
          )
      this.keySteer = approach(
        this.keySteer,
        returning ? 0 : want,
        1 / steerTime,
        dt,
      )
      const magnitude = Math.abs(this.keySteer)
      s.steer =
        Math.sign(this.keySteer) *
        lerp(
          lerp(magnitude, smoothstep(0, 1, magnitude), 0.25),
          magnitude ** 1.8,
          lowSpeed,
        )
      const tTarget = this.isDown('throttle') ? 1 : 0
      s.brakeHeld = this.isDown('brake')
      const bTarget = s.brakeHeld ? 1 : 0
      s.throttle = approach(
        s.throttle,
        tTarget,
        1 / (tTarget ? THROTTLE_PRESS : THROTTLE_RELEASE),
        dt,
      )
      s.brake = approach(
        s.brake,
        bTarget,
        1 / (bTarget ? BRAKE_PRESS : BRAKE_RELEASE),
        dt,
      )
      s.drs = this.isDown('drs')
      s.ers = this.isDown('ers')
      s.lookBack = this.isDown('look')
    }

    s.steer = clamp(s.steer, -1, 1)
    s.throttle = clamp(s.throttle, 0, 1)
    s.brake = clamp(s.brake, 0, 1)

    this.actions.camera = this._pressed('camera')
    this.actions.reset = this._pressed('reset')

    for (const name of this._actions) if (this.actions[name]) this._emit(name)

    this._tapped.clear()
    return s
  }

  endFrame(): void {
    for (const k of this._actions) {
      this.actions[k] = false
    }
  }

  reset() {
    this._onBlur()
    this.endFrame()
    this.keySteer = 0
    this.state.steer = this.state.throttle = this.state.brake = 0
    this.state.brakeHeld = false
    this.state.lookBack = this.state.drs = this.state.ers = false
  }

  dispose(): void {
    this.target.removeEventListener('keydown', this._onKeyDown)
    this.target.removeEventListener('keyup', this._onKeyUp)
    this.target.removeEventListener('blur', this._onBlur)
  }
}
