import $class from 'licia/$class'
import each from 'licia/each'
import startWith from 'licia/startWith'
import { usesTouchControls } from 'tinker-share/lib/device'
import type { Direction } from '../game/types'
import { DRIVE_GAMEPAD_DEADZONE, readPadAxes } from './gamepad'
import { t } from './i18n'

interface PlayerInput {
  /** Direction the player wants to face, or null when no key is held. */
  direction: Direction | null
  fire: boolean
}

type Action = 'up' | 'down' | 'left' | 'right' | 'fire'

interface KeyBinding {
  player: 0 | 1
  action: Action
}

/**
 * Player 1 uses WASD and fires with J; player 2 uses the arrow keys and fires
 * with Slash.
 */
const KEY_BINDINGS: Record<string, KeyBinding> = {
  KeyW: { player: 0, action: 'up' },
  KeyA: { player: 0, action: 'left' },
  KeyS: { player: 0, action: 'down' },
  KeyD: { player: 0, action: 'right' },
  KeyJ: { player: 0, action: 'fire' },
  ArrowUp: { player: 1, action: 'up' },
  ArrowLeft: { player: 1, action: 'left' },
  ArrowDown: { player: 1, action: 'down' },
  ArrowRight: { player: 1, action: 'right' },
  Slash: { player: 1, action: 'fire' },
}

const TOUCH_STICK_RADIUS = 56
const TOUCH_STICK_DEADZONE = 8

function tryCapturePointer(target: EventTarget | null, pointerId: number) {
  try {
    ;(target as Element | null)?.setPointerCapture?.(pointerId)
  } catch {
    // Capture can fail on some targets; window listeners still work.
  }
}

interface TouchStick {
  originX: number
  originY: number
  x: number
  y: number
}

export class GameInput {
  private readonly pressed = new Set<string>()
  private readonly touchSticks = new Map<number, TouchStick>()
  /** Pointer ids currently holding the fire button. */
  private readonly touchFire = new Set<number>()
  /** The on-screen overlay: one stick and one fire button for the first tank. */
  private touchContainer: HTMLElement | null = null
  private stickElement: HTMLElement | null = null
  private fireButton: HTMLElement | null = null
  /** True while the on-screen controls are shown. */
  private touchRevealed = false
  private enabled = false
  private padPauseWas = false
  private pauseLatched = false
  /** Notified when the player switches between touch and keyboard. */
  private inputModeListener: ((touch: boolean) => void) | null = null

  constructor() {
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('blur', this.onBlur)
    window.addEventListener('pointerdown', this.onPointerDown)
    window.addEventListener('pointermove', this.onPointerMove)
    window.addEventListener('pointerup', this.onPointerUp)
    window.addEventListener('pointercancel', this.onPointerUp)
    window.addEventListener('contextmenu', (event) => {
      if ((event.target as Element | null)?.closest?.('.touch-controls')) {
        event.preventDefault()
      }
    })
  }

  /** Reports every switch between the on-screen controls and the keyboard. */
  setInputModeListener(listener: (touch: boolean) => void) {
    this.inputModeListener = listener
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled
    if (!enabled) {
      this.clearTransient()
      this.padPauseWas = false
      this.pauseLatched = false
    }
  }

  /** True when the player asked to pause (keyboard or gamepad Start). */
  consumePauseRequest() {
    const padPause = this.readPadPause()
    const padEdge = padPause && !this.padPauseWas
    this.padPauseWas = padPause

    const requested = this.pauseLatched || padEdge
    this.pauseLatched = false
    return requested
  }

  getInput(player: 0 | 1): PlayerInput {
    if (!this.enabled) return { direction: null, fire: false }

    const directions: Direction[] = []
    let fire = false

    for (const key of this.pressed) {
      const binding = KEY_BINDINGS[key]
      if (!binding || binding.player !== player) continue
      if (binding.action === 'fire') {
        fire = true
      } else {
        directions.push(binding.action as Direction)
      }
    }

    const gamepad = this.readGamepad(player)
    if (gamepad) {
      if (gamepad.direction) directions.push(gamepad.direction)
      fire = fire || gamepad.fire
    }

    // The on-screen controls drive the first tank only.
    if (player === 0) {
      for (const stick of this.touchSticks.values()) {
        const dx = stick.x - stick.originX
        const dy = stick.y - stick.originY
        const length = Math.hypot(dx, dy)
        if (length < TOUCH_STICK_DEADZONE) continue
        if (Math.abs(dx) > Math.abs(dy)) {
          directions.push(dx > 0 ? 'right' : 'left')
        } else {
          directions.push(dy > 0 ? 'down' : 'up')
        }
      }
      if (this.touchFire.size > 0) fire = true
    }

    return { direction: pickDirection(directions), fire }
  }

  /**
   * Creates the on-screen controls; call once the game starts.
   *
   * One stick and one fire button — a touch screen drives the first tank.
   * The overlay stays hidden until a finger touches the screen, so a device
   * that merely reports touch support does not get screen buttons.
   */
  createTouchControls() {
    this.clearTouchDom()

    // A desktop plays with the keyboard; only touch devices get the overlay.
    if (!usesTouchControls()) return

    const container = document.createElement('div')
    container.className = 'touch-controls'
    container.innerHTML = `
      <div class="touch-stick" aria-hidden="true">
        <div class="touch-stick-ring"></div>
        <div class="touch-stick-knob"></div>
      </div>
      <button
        class="touch-fire"
        type="button"
        aria-label="${t('fire')}"
      >${t('fire')}</button>
    `
    document.body.appendChild(container)
    this.touchContainer = container
    this.stickElement = container.querySelector('.touch-stick') as HTMLElement
    this.fireButton = container.querySelector('.touch-fire') as HTMLElement
    if (this.touchRevealed) $class.add(container, 'is-visible')
  }

  private revealTouchControls() {
    if (this.touchRevealed) return
    this.touchRevealed = true
    if (this.touchContainer) $class.add(this.touchContainer, 'is-visible')
    this.inputModeListener?.(true)
  }

  private hideTouchControls() {
    if (!this.touchRevealed) return
    this.touchRevealed = false
    if (this.touchContainer) $class.remove(this.touchContainer, 'is-visible')
    this.inputModeListener?.(false)
  }

  removeTouchControls() {
    this.clearTouchDom()
  }

  private clearTouchDom() {
    each(document.querySelectorAll('.touch-controls'), (element) => {
      element.remove()
    })
    this.touchContainer = null
    this.stickElement = null
    this.fireButton = null
    this.touchSticks.clear()
    this.touchFire.clear()
  }

  private clearTransient() {
    this.pressed.clear()
    this.touchSticks.clear()
    this.touchFire.clear()
    this.hideStick()
    if (this.fireButton) $class.remove(this.fireButton, 'is-active')
  }

  private onKeyDown = (event: KeyboardEvent) => {
    if (event.code === 'Escape' || event.code === 'KeyP') {
      if (!event.repeat) this.pauseLatched = true
      return
    }
    if (event.code === 'Space' || startWith(event.code, 'Arrow')) {
      event.preventDefault()
    }
    // The keyboard is in charge now, so the on-screen controls step aside.
    if (KEY_BINDINGS[event.code]) this.hideTouchControls()
    this.pressed.add(event.code)
  }

  private onKeyUp = (event: KeyboardEvent) => {
    this.pressed.delete(event.code)
  }

  private onBlur = () => {
    this.clearTransient()
    this.padPauseWas = false
    this.pauseLatched = false
  }

  private onPointerDown = (event: PointerEvent) => {
    // A mouse never wakes the on-screen controls; a finger or pen does.
    if (event.pointerType === 'mouse') return
    this.revealTouchControls()
    if (!this.enabled) return

    const target = event.target as Element | null
    const fireButton = this.fireButton
    if (fireButton && target?.closest?.('.touch-fire')) {
      this.touchFire.add(event.pointerId)
      $class.add(fireButton, 'is-active')
      tryCapturePointer(fireButton, event.pointerId)
      event.preventDefault()
      return
    }
    if (target?.closest?.('.touch-controls')) return

    // The stick owns the left half, so the right side stays free for fire.
    if (!this.stickElement || event.clientX >= window.innerWidth / 2) return
    // One stick at a time — a second finger is ignored.
    if (this.touchSticks.size > 0) return

    const next: TouchStick = {
      originX: event.clientX,
      originY: event.clientY,
      x: event.clientX,
      y: event.clientY,
    }
    this.touchSticks.set(event.pointerId, next)
    this.showStick(event.clientX, event.clientY)
    tryCapturePointer(event.target, event.pointerId)
    event.preventDefault()
  }

  private onPointerMove = (event: PointerEvent) => {
    const stick = this.touchSticks.get(event.pointerId)
    if (!stick) return
    stick.x = event.clientX
    stick.y = event.clientY
    this.updateStickKnob(stick)
  }

  private onPointerUp = (event: PointerEvent) => {
    if (this.touchSticks.delete(event.pointerId)) this.hideStick()

    if (this.touchFire.delete(event.pointerId) && this.fireButton) {
      $class.remove(this.fireButton, 'is-active')
    }
  }

  private showStick(x: number, y: number) {
    const element = this.stickElement
    if (!element) return
    element.style.left = `${x}px`
    element.style.top = `${y}px`
    $class.add(element, 'is-active')
  }

  private updateStickKnob(stick: TouchStick) {
    const knob = this.stickElement?.querySelector(
      '.touch-stick-knob',
    ) as HTMLElement | null
    if (!knob) return
    const dx = stick.x - stick.originX
    const dy = stick.y - stick.originY
    const length = Math.hypot(dx, dy)
    const scale = length > TOUCH_STICK_RADIUS ? TOUCH_STICK_RADIUS / length : 1
    knob.style.transform = `translate(${dx * scale}px, ${dy * scale}px)`
  }

  private hideStick() {
    const element = this.stickElement
    if (!element) return
    $class.remove(element, 'is-active')
    const knob = element.querySelector(
      '.touch-stick-knob',
    ) as HTMLElement | null
    if (knob) knob.style.transform = 'translate(0px, 0px)'
  }

  /** Standard mapping: button 9 is Start. */
  private readPadPause() {
    const pads = navigator.getGamepads?.()
    if (!pads) return false
    for (const pad of pads) {
      if (pad?.buttons[9]?.pressed) return true
    }
    return false
  }

  private readGamepad(player: 0 | 1) {
    const pads = navigator.getGamepads?.()
    if (!pads) return null

    for (const pad of pads) {
      if (!pad) continue
      const matches = player === 1 ? pad.index % 2 === 1 : pad.index % 2 === 0
      if (!matches) continue

      const { x, y } = readPadAxes(pad, DRIVE_GAMEPAD_DEADZONE)

      let direction: Direction | null = null
      if (x !== 0 || y !== 0) {
        direction =
          Math.abs(x) > Math.abs(y)
            ? x > 0
              ? 'right'
              : 'left'
            : y > 0
              ? 'down'
              : 'up'
      }

      const buttons = pad.buttons
      const fire = Boolean(
        buttons[0]?.pressed ||
        buttons[1]?.pressed ||
        buttons[2]?.pressed ||
        buttons[5]?.pressed ||
        buttons[7]?.pressed,
      )

      return { direction, fire }
    }

    return null
  }
}

/**
 * Picks a single direction when several are held at once: the most recently
 * read source wins. Touch sticks are read after the keyboard and the gamepad,
 * so a stick drag overrides a held key.
 */
function pickDirection(directions: Direction[]): Direction | null {
  if (directions.length === 0) return null
  return directions[directions.length - 1]
}
