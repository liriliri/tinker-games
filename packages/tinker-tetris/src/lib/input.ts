import type { Action } from '../game/player'

export interface KeyBinding {
  action: Action
  /** Physical key from KeyboardEvent.code, stable across keyboard layouts. */
  code: string
}

/** Player 1 owns the arrow cluster, which is the natural left-hand position. */
export const P1_BINDINGS: KeyBinding[] = [
  { action: 'left', code: 'ArrowLeft' },
  { action: 'right', code: 'ArrowRight' },
  { action: 'softDrop', code: 'ArrowDown' },
  { action: 'rotateCW', code: 'ArrowUp' },
  { action: 'rotateCW', code: 'KeyX' },
  { action: 'rotateCCW', code: 'KeyZ' },
  { action: 'hold', code: 'KeyC' },
  { action: 'hardDrop', code: 'Space' },
]

/** Player 2 uses the left-hand letter block, away from the arrow keys. */
export const P2_BINDINGS: KeyBinding[] = [
  { action: 'left', code: 'KeyA' },
  { action: 'right', code: 'KeyD' },
  { action: 'softDrop', code: 'KeyS' },
  { action: 'rotateCW', code: 'KeyW' },
  { action: 'rotateCCW', code: 'KeyQ' },
  { action: 'hold', code: 'KeyE' },
  { action: 'hardDrop', code: 'ShiftLeft' },
  { action: 'hardDrop', code: 'ShiftRight' },
]

/** Solo play has no second player, so the letter block is free as well. */
export const SOLO_EXTRA_BINDINGS: KeyBinding[] = [
  { action: 'left', code: 'KeyA' },
  { action: 'right', code: 'KeyD' },
  { action: 'softDrop', code: 'KeyS' },
  { action: 'rotateCW', code: 'KeyW' },
  { action: 'rotateCCW', code: 'KeyQ' },
  { action: 'hold', code: 'KeyE' },
]

export interface PlayerKeyBinding {
  destroy(): void
}

interface KeyHandlers {
  onPress: (action: Action) => void
  onRelease: (action: Action) => void
}

/**
 * Auto-repeat is ignored: the player logic owns the delay between a tap and
 * the auto-shift that follows a hold. Some browsers also emit a duplicate
 * keydown right after the first one, so identical codes arriving in quick
 * succession are collapsed into a single press.
 */
const DUPLICATE_GUARD_MS = 40

export function bindPlayerKeys(
  scene: Phaser.Scene,
  bindings: KeyBinding[],
  handlers: KeyHandlers,
): PlayerKeyBinding {
  const lookup = new Map<string, Action[]>()
  for (const binding of bindings) {
    const list = lookup.get(binding.code) ?? []
    list.push(binding.action)
    lookup.set(binding.code, list)
  }
  const lastPress = new Map<string, number>()

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.repeat) return
    const actions = lookup.get(event.code)
    if (!actions) return
    const now = event.timeStamp
    const previous = lastPress.get(event.code)
    if (previous !== undefined && now - previous < DUPLICATE_GUARD_MS) return
    lastPress.set(event.code, now)
    event.preventDefault()
    for (const action of actions) handlers.onPress(action)
  }

  const onKeyUp = (event: KeyboardEvent) => {
    const actions = lookup.get(event.code)
    if (!actions) return
    event.preventDefault()
    for (const action of actions) handlers.onRelease(action)
  }

  scene.input.keyboard?.on('keydown', onKeyDown)
  scene.input.keyboard?.on('keyup', onKeyUp)

  return {
    destroy() {
      scene.input.keyboard?.off('keydown', onKeyDown)
      scene.input.keyboard?.off('keyup', onKeyUp)
    },
  }
}

interface MenuKeyHandlers {
  onConfirm?: () => void
  onBack?: () => void
  onPause?: () => void
}

export interface GamepadBinding {
  destroy(): void
}

export interface GamepadHandlers {
  onPress: (action: Action) => void
  onRelease: (action: Action) => void
  /** The start button pauses the match. */
  onPause?: () => void
}

export interface MenuGamepadHandlers {
  onNavigate?: (direction: 'up' | 'down') => void
  onConfirm?: () => void
}

/** Standard-mapping button indices, so every controller layout lines up. */
const BUTTON_A = 0
const BUTTON_B = 1
const BUTTON_X = 2
const BUTTON_Y = 3
const BUTTON_LB = 4
const BUTTON_RB = 5
const BUTTON_START = 9

const STICK_ENGAGE = 0.5
const STICK_RELEASE = 0.35

const PAD_ACTIONS: Action[] = [
  'left',
  'right',
  'softDrop',
  'rotateCW',
  'rotateCCW',
  'hardDrop',
  'hold',
]

/** One controller read for the current frame. */
interface PadSnapshot {
  up: boolean
  down: boolean
  left: boolean
  right: boolean
  a: boolean
  b: boolean
  x: boolean
  y: boolean
  lb: boolean
  rb: boolean
  start: boolean
  stickX: number
  stickY: number
}

/**
 * Phaser lists the controllers in the order they were plugged in, so player
 * one always gets the first controller that showed up.
 */
function gamepadAt(
  scene: Phaser.Scene,
  index: number,
): Phaser.Input.Gamepad.Gamepad | undefined {
  const plugin = scene.input.gamepad
  if (!plugin) return undefined
  let seen = 0
  for (const pad of plugin.gamepads) {
    if (!pad) continue
    if (seen === index) return pad
    seen++
  }
  return undefined
}

function buttonPressed(
  pad: Phaser.Input.Gamepad.Gamepad,
  index: number,
): boolean {
  return pad.buttons[index]?.pressed ?? false
}

function readPad(pad: Phaser.Input.Gamepad.Gamepad): PadSnapshot {
  return {
    up: pad.up,
    down: pad.down,
    left: pad.left,
    right: pad.right,
    a: buttonPressed(pad, BUTTON_A),
    b: buttonPressed(pad, BUTTON_B),
    x: buttonPressed(pad, BUTTON_X),
    y: buttonPressed(pad, BUTTON_Y),
    lb: buttonPressed(pad, BUTTON_LB),
    rb: buttonPressed(pad, BUTTON_RB),
    start: buttonPressed(pad, BUTTON_START),
    stickX: pad.leftStick.x,
    stickY: pad.leftStick.y,
  }
}

/** Stick direction with hysteresis, so a tilted stick does not chatter. */
function stickDirection(value: number, current: number): number {
  if (current !== 0) {
    if (Math.abs(value) < STICK_RELEASE) return 0
    return value < 0 ? -1 : 1
  }
  if (Math.abs(value) < STICK_ENGAGE) return 0
  return value < 0 ? -1 : 1
}

/**
 * Reads one controller and turns it into the same actions the keyboard
 * produces: the D-pad and the left stick share the movement axis, the face
 * buttons cover rotate, hold and hard drop.
 */
export function bindGamepad(
  scene: Phaser.Scene,
  padIndex: number,
  handlers: GamepadHandlers,
): GamepadBinding {
  const held: Record<Action, boolean> = {
    left: false,
    right: false,
    softDrop: false,
    rotateCW: false,
    rotateCCW: false,
    hardDrop: false,
    hold: false,
  }
  let stickHorizontal = 0
  let stickVertical = 0
  let startPressed = false
  let primed = false

  const setHeld = (action: Action, active: boolean) => {
    if (held[action] === active) return
    held[action] = active
    if (active) {
      handlers.onPress(action)
    } else {
      handlers.onRelease(action)
    }
  }

  const poll = () => {
    const pad = gamepadAt(scene, padIndex)
    if (!pad) {
      for (const action of PAD_ACTIONS) setHeld(action, false)
      stickHorizontal = 0
      stickVertical = 0
      primed = false
      return
    }

    const state = readPad(pad)
    stickHorizontal = stickDirection(state.stickX, stickHorizontal)
    stickVertical = stickDirection(state.stickY, stickVertical)

    // A button that was already down when the scene appeared must not fire
    // right away, otherwise it would trigger the screen that just opened.
    if (!primed) {
      primed = true
      startPressed = state.start
      const dpad = (state.right ? 1 : 0) - (state.left ? 1 : 0)
      const horizontal = stickHorizontal !== 0 ? stickHorizontal : dpad
      setHeld('left', horizontal < 0)
      setHeld('right', horizontal > 0)
      setHeld('softDrop', state.down || stickVertical > 0)
      setHeld('rotateCW', state.up || stickVertical < 0 || state.x || state.rb)
      setHeld('rotateCCW', state.y || state.lb)
      setHeld('hold', state.a)
      setHeld('hardDrop', state.b)
      return
    }

    const dpadHorizontal = (state.right ? 1 : 0) - (state.left ? 1 : 0)
    const horizontal = stickHorizontal !== 0 ? stickHorizontal : dpadHorizontal

    setHeld('left', horizontal < 0)
    setHeld('right', horizontal > 0)
    setHeld('softDrop', state.down || stickVertical > 0)
    setHeld('rotateCW', state.up || stickVertical < 0 || state.x || state.rb)
    setHeld('rotateCCW', state.y || state.lb)
    setHeld('hold', state.a)
    setHeld('hardDrop', state.b)

    if (state.start && !startPressed) handlers.onPause?.()
    startPressed = state.start
  }

  scene.events.on(Phaser.Scenes.Events.UPDATE, poll)

  return {
    destroy() {
      scene.events.off(Phaser.Scenes.Events.UPDATE, poll)
      for (const action of PAD_ACTIONS) held[action] = false
    },
  }
}

/** Menu navigation for a controller: up and down pick an item, A confirms. */
export function bindMenuGamepad(
  scene: Phaser.Scene,
  padIndex: number,
  handlers: MenuGamepadHandlers,
): GamepadBinding {
  let stickVertical = 0
  let up = false
  let down = false
  let confirm = false
  let primed = false

  const poll = () => {
    const pad = gamepadAt(scene, padIndex)
    if (!pad) {
      up = false
      down = false
      confirm = false
      stickVertical = 0
      primed = false
      return
    }

    const state = readPad(pad)
    stickVertical = stickDirection(state.stickY, stickVertical)

    const upNow = state.up || stickVertical < 0
    const downNow = state.down || stickVertical > 0

    // Ignore whatever was held when the screen opened, so the button that
    // closed the previous screen cannot press the first item right away.
    if (!primed) {
      primed = true
      up = upNow
      down = downNow
      confirm = state.a
      return
    }

    if (upNow && !up) handlers.onNavigate?.('up')
    if (downNow && !down) handlers.onNavigate?.('down')
    up = upNow
    down = downNow

    if (state.a && !confirm) handlers.onConfirm?.()
    confirm = state.a
  }

  scene.events.on(Phaser.Scenes.Events.UPDATE, poll)

  return {
    destroy() {
      scene.events.off(Phaser.Scenes.Events.UPDATE, poll)
    },
  }
}

export function bindMenuKeys(
  scene: Phaser.Scene,
  handlers: MenuKeyHandlers,
): PlayerKeyBinding {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.repeat) return
    if (event.code === 'Space' || event.code === 'Enter') {
      event.preventDefault()
      handlers.onConfirm?.()
    } else if (event.code === 'Escape') {
      event.preventDefault()
      handlers.onBack?.()
    } else if (event.code === 'KeyP') {
      event.preventDefault()
      handlers.onPause?.()
    }
  }

  scene.input.keyboard?.on('keydown', onKeyDown)

  return {
    destroy() {
      scene.input.keyboard?.off('keydown', onKeyDown)
    },
  }
}
