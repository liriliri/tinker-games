import Phaser from 'phaser'

export interface GameHandlers {
  /** Space launches a parked ball and fires the lasers. */
  onAction?: () => void
  /** Escape or P pauses the game. */
  onPause?: () => void
}

export interface ControlBinding {
  /** The direction the paddle should move, or 0 when it holds still. */
  readonly direction: -1 | 0 | 1
  destroy(): void
}

/** What one device asks for at the moment. */
interface DeviceBinding {
  readonly direction: -1 | 0 | 1
  destroy(): void
}

const MOVE_LEFT_KEYS = new Set(['ArrowLeft', 'KeyA'])
const MOVE_RIGHT_KEYS = new Set(['ArrowRight', 'KeyD'])

/**
 * Phaser collects DOM key events in a queue that is emptied at the end of
 * the frame, so a key tapped inside a single frame arrives twice: once for
 * the press, and again when the release replays the queue. The replay hands
 * over the very same event, so a press that was already handled can be
 * spotted and skipped. Every listener needs its own guard, because each one
 * has to see the press for the first time.
 */
export function createKeyPressGuard(): (event: KeyboardEvent) => boolean {
  const seen = new WeakSet<KeyboardEvent>()
  return (event) => {
    if (seen.has(event)) return false
    seen.add(event)
    return true
  }
}

/**
 * The keys are handled as a held state instead of a stream of events, so a
 * key repeat cannot make the paddle jump across the field.
 */
function bindGameKeys(
  scene: Phaser.Scene,
  handlers: GameHandlers,
): DeviceBinding {
  const held = new Set<string>()
  const isFirstPress = createKeyPressGuard()
  let direction: -1 | 0 | 1 = 0

  const applyHeld = () => {
    let sum = 0
    for (const code of held) {
      if (MOVE_LEFT_KEYS.has(code)) sum -= 1
      if (MOVE_RIGHT_KEYS.has(code)) sum += 1
    }
    direction = sum > 0 ? 1 : sum < 0 ? -1 : 0
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.repeat) return
    if (!isFirstPress(event)) return
    const code = event.code

    if (MOVE_LEFT_KEYS.has(code) || MOVE_RIGHT_KEYS.has(code)) {
      event.preventDefault()
      held.add(code)
      applyHeld()
      return
    }

    if (code === 'Space' || code === 'ArrowUp' || code === 'KeyW') {
      event.preventDefault()
      handlers.onAction?.()
      return
    }

    if (code === 'Escape' || code === 'KeyP') {
      event.preventDefault()
      handlers.onPause?.()
    }
  }

  const onKeyUp = (event: KeyboardEvent) => {
    if (!held.has(event.code)) return
    held.delete(event.code)
    applyHeld()
  }

  scene.input.keyboard?.on('keydown', onKeyDown)
  scene.input.keyboard?.on('keyup', onKeyUp)

  return {
    get direction() {
      return direction
    },
    destroy() {
      scene.input.keyboard?.off('keydown', onKeyDown)
      scene.input.keyboard?.off('keyup', onKeyUp)
      held.clear()
      direction = 0
    },
  }
}

/** Standard-mapping button indices, so every controller layout lines up. */
const BUTTON_A = 0
const BUTTON_START = 9
const STICK_ENGAGE = 0.5

/**
 * The stick and the d-pad drive the paddle, the face button launches and
 * fires, and the start button pauses the game.
 */
function bindGamepad(
  scene: Phaser.Scene,
  handlers: GameHandlers,
): DeviceBinding {
  let stickHorizontal = 0
  let actionPressed = false
  let startPressed = false
  let primed = false
  let direction: -1 | 0 | 1 = 0

  const poll = () => {
    const pad = scene.input.gamepad?.pad1
    if (!pad) {
      stickHorizontal = 0
      actionPressed = false
      startPressed = false
      // A controller that goes away must not leave the paddle running.
      direction = 0
      return
    }

    const stick = pad.leftStick.x
    if (Math.abs(stick) < STICK_ENGAGE) {
      stickHorizontal = 0
    } else {
      stickHorizontal = stick > 0 ? 1 : -1
    }

    // A button that was already down when the scene appeared must not fire
    // right away, otherwise it would trigger the screen that just opened.
    if (!primed) {
      primed = true
      actionPressed = pad.buttons[BUTTON_A]?.pressed ?? false
      startPressed = pad.buttons[BUTTON_START]?.pressed ?? false
      return
    }

    const dpad = (pad.right ? 1 : 0) - (pad.left ? 1 : 0)
    const horizontal = stickHorizontal !== 0 ? stickHorizontal : dpad
    direction = horizontal > 0 ? 1 : horizontal < 0 ? -1 : 0

    const action = pad.buttons[BUTTON_A]?.pressed ?? false
    if (action && !actionPressed) handlers.onAction?.()
    actionPressed = action

    const start = pad.buttons[BUTTON_START]?.pressed ?? false
    if (start && !startPressed) handlers.onPause?.()
    startPressed = start
  }

  scene.events.on(Phaser.Scenes.Events.UPDATE, poll)

  return {
    get direction() {
      return direction
    },
    destroy() {
      scene.events.off(Phaser.Scenes.Events.UPDATE, poll)
      direction = 0
    },
  }
}

/**
 * Binds the keyboard and the controller in one go, so a scene only has to
 * know which handlers it wants and not how many devices answer them.
 */
export function bindControls(
  scene: Phaser.Scene,
  handlers: GameHandlers,
): ControlBinding {
  const keys = bindGameKeys(scene, handlers)
  const pad = bindGamepad(scene, handlers)

  return {
    get direction() {
      // The keyboard wins while a key is held, so a controller player is not
      // fighting a key that is still down.
      return keys.direction !== 0 ? keys.direction : pad.direction
    },
    destroy() {
      keys.destroy()
      pad.destroy()
    },
  }
}
