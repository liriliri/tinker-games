import $class from 'licia/$class'
import each from 'licia/each'
import startWith from 'licia/startWith'
import { usesTouchControls } from 'tinker-share/lib/device'
import { gamepads, type GamepadState } from 'tinker-share/lib/gamepad'
import type { Direction } from '../game/types'
import { t } from 'tinker-share/lib/i18n'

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

/** Dead zone while driving — tight, so stick drift cannot creep the tank. */
export const DRIVE_GAMEPAD_DEADZONE = 0.28

/** Dead zone while navigating menus — looser, the stick acts as a cursor. */
export const MENU_GAMEPAD_DEADZONE = 0.45

/**
 * Reads a pad's left stick plus d-pad into a normalised axis pair.
 * The d-pad wins over the stick, matching console layout conventions.
 */
export function readPadAxes(pad: GamepadState, deadzone: number) {
  let x = pad.leftStick.x
  let y = pad.leftStick.y
  if (Math.abs(x) < deadzone) x = 0
  if (Math.abs(y) < deadzone) y = 0
  if (pad.left) x = -1
  if (pad.right) x = 1
  if (pad.up) y = -1
  if (pad.down) y = 1
  return { x, y }
}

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
  /** True while the on-screen controls are the active input. */
  private touchMode = false
  private enabled = false
  private padPauseWas = false
  private pauseLatched = false
  /** True while at least one gamepad is connected. */
  private padConnected = false
  /** True while a gamepad reports button or stick activity. */
  private padActive = false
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

  /**
   * Polls the pads and hands the controls over when one is used.
   *
   * A gamepad replaces the on-screen buttons just like the keyboard does:
   * as soon as a pad is plugged in or moved, the overlay steps aside and
   * the HUD swaps its control hint. Touching the screen takes them back.
   */
  pollInputMode() {
    const pads = gamepads.getAll()
    let connected = false
    let active = false
    for (const pad of pads) {
      connected = true
      for (const button of pad.buttons) {
        if (button.pressed) {
          active = true
          break
        }
      }
      const { x, y } = readPadAxes(pad, DRIVE_GAMEPAD_DEADZONE)
      if (x !== 0 || y !== 0) active = true
    }

    // Only the edges hand over, so a connected but idle pad does not keep
    // stealing the overlay from a player who went back to touch.
    const connectedEdge = connected && !this.padConnected
    const activeEdge = active && !this.padActive
    this.padConnected = connected
    this.padActive = active
    if (connectedEdge || activeEdge) this.hideTouchControls()
  }

  /**
   * Switches the active input and tells the HUD about it, so the on-screen
   * buttons and the key hints never claim to be in charge at once.
   */
  private setTouchMode(active: boolean) {
    if (this.touchMode === active) return
    this.touchMode = active
    this.inputModeListener?.(active)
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
    // On a touch device the on-screen controls lead until a key or a pad
    // takes over.
    this.setTouchMode(true)
  }

  private revealTouchControls() {
    if (this.touchRevealed) return
    this.touchRevealed = true
    if (this.touchContainer) $class.add(this.touchContainer, 'is-visible')
    this.setTouchMode(true)
  }

  private hideTouchControls() {
    this.touchRevealed = false
    if (this.touchContainer) $class.remove(this.touchContainer, 'is-visible')
    // The stick is positioned on its own, so it has to step aside as well.
    this.hideStick()
    if (this.fireButton) $class.remove(this.fireButton, 'is-active')
    this.setTouchMode(false)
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
    this.setTouchMode(false)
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
    for (const pad of gamepads.getAll()) {
      if (pad.start) return true
    }
    return false
  }

  private readGamepad(player: 0 | 1) {
    for (const pad of gamepads.getAll()) {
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
