import $class from 'licia/$class'
import each from 'licia/each'
import startWith from 'licia/startWith'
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

/** True on devices with a touch screen. */
function isTouchDevice() {
  return (
    typeof window !== 'undefined' &&
    ('ontouchstart' in window ||
      (navigator.maxTouchPoints ?? 0) > 0 ||
      window.matchMedia('(pointer: coarse)').matches)
  )
}

function tryCapturePointer(target: EventTarget | null, pointerId: number) {
  try {
    ;(target as Element | null)?.setPointerCapture?.(pointerId)
  } catch {
    // Capture can fail on some targets; window listeners still work.
  }
}

interface TouchStick {
  pointerId: number
  player: 0 | 1
  originX: number
  originY: number
  x: number
  y: number
}

export class GameInput {
  private readonly pressed = new Set<string>()
  private readonly touchSticks = new Map<number, TouchStick>()
  /** pointerId → player index for the on-screen fire button. */
  private readonly touchFire = new Map<number, 0 | 1>()
  private readonly stickElements: HTMLElement[] = []
  private readonly fireButtons: HTMLElement[] = []
  private enabled = false
  private padPauseWas = false
  private pauseLatched = false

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

    for (const stick of this.touchSticks.values()) {
      if (stick.player !== player) continue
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

    for (const owner of this.touchFire.values()) {
      if (owner === player) {
        fire = true
        break
      }
    }

    return { direction: pickDirection(directions), fire }
  }

  /** Creates the on-screen controls; call once the game starts. */
  createTouchControls(playerCount: number) {
    this.clearTouchDom()

    // Only offer on-screen controls on devices that actually have a touch
    // screen, so the desktop layout stays clean.
    if (!isTouchDevice()) return

    document.body.classList.toggle('is-two-player', playerCount > 1)

    for (let player = 0; player < playerCount; player += 1) {
      const container = document.createElement('div')
      container.className = `touch-controls touch-controls--p${player + 1}`
      container.innerHTML = `
        <div class="touch-stick" aria-hidden="true">
          <div class="touch-stick-ring"></div>
          <div class="touch-stick-knob"></div>
        </div>
        <button
          class="touch-fire"
          type="button"
          data-player="${player}"
          aria-label="${t('fire')}"
        >${t('fire')}</button>
      `
      document.body.appendChild(container)
      this.stickElements[player] = container.querySelector(
        '.touch-stick',
      ) as HTMLElement
      this.fireButtons[player] = container.querySelector(
        '.touch-fire',
      ) as HTMLElement
    }
  }

  removeTouchControls() {
    this.clearTouchDom()
  }

  private clearTouchDom() {
    each(document.querySelectorAll('.touch-controls'), (element) => {
      element.remove()
    })
    this.stickElements.length = 0
    this.fireButtons.length = 0
    this.touchSticks.clear()
    this.touchFire.clear()
    document.body.classList.remove('is-two-player')
  }

  private clearTransient() {
    this.pressed.clear()
    this.touchSticks.clear()
    this.touchFire.clear()
    this.hideSticks()
    this.clearFireButtons()
  }

  private onKeyDown = (event: KeyboardEvent) => {
    if (event.code === 'Escape' || event.code === 'KeyP') {
      if (!event.repeat) this.pauseLatched = true
      return
    }
    if (event.code === 'Space' || startWith(event.code, 'Arrow')) {
      event.preventDefault()
    }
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
    if (!this.enabled) return
    if (event.pointerType === 'mouse') return

    const target = event.target as Element | null
    const fireButton = target?.closest?.('.touch-fire') as HTMLElement | null
    if (fireButton) {
      const player = (Number(fireButton.dataset.player) === 1 ? 1 : 0) as 0 | 1
      this.touchFire.set(event.pointerId, player)
      $class.add(fireButton, 'is-active')
      tryCapturePointer(fireButton, event.pointerId)
      event.preventDefault()
      return
    }
    if (target?.closest?.('.touch-controls')) return

    const player = this.resolveStickPlayer(event.clientX)
    if (player === null) return

    // One stick per player — a second finger on the same side is ignored.
    for (const stick of this.touchSticks.values()) {
      if (stick.player === player) return
    }

    const next: TouchStick = {
      pointerId: event.pointerId,
      player,
      originX: event.clientX,
      originY: event.clientY,
      x: event.clientX,
      y: event.clientY,
    }
    this.touchSticks.set(event.pointerId, next)
    this.showStick(player, event.clientX, event.clientY)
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
    const stick = this.touchSticks.get(event.pointerId)
    if (stick) {
      this.touchSticks.delete(event.pointerId)
      this.hideStick(stick.player)
    }

    const firePlayer = this.touchFire.get(event.pointerId)
    if (firePlayer !== undefined) {
      this.touchFire.delete(event.pointerId)
      const button = this.fireButtons[firePlayer]
      if (button) $class.remove(button, 'is-active')
    }
  }

  /**
   * 1P: stick on the left half so the right side stays free for fire.
   * 2P: left half → P1, right half → P2.
   */
  private resolveStickPlayer(clientX: number): 0 | 1 | null {
    const count = this.stickElements.length
    if (count === 0) return null
    const left = clientX < window.innerWidth / 2
    if (count === 1) return left ? 0 : null
    return left ? 0 : 1
  }

  private showStick(player: 0 | 1, x: number, y: number) {
    const element = this.stickElements[player]
    if (!element) return
    element.style.left = `${x}px`
    element.style.top = `${y}px`
    $class.add(element, 'is-active')
  }

  private updateStickKnob(stick: TouchStick) {
    const element = this.stickElements[stick.player]
    if (!element) return
    const knob = element.querySelector('.touch-stick-knob') as HTMLElement
    const dx = stick.x - stick.originX
    const dy = stick.y - stick.originY
    const length = Math.hypot(dx, dy)
    const scale = length > TOUCH_STICK_RADIUS ? TOUCH_STICK_RADIUS / length : 1
    knob.style.transform = `translate(${dx * scale}px, ${dy * scale}px)`
  }

  private hideStick(player: 0 | 1) {
    const element = this.stickElements[player]
    if (!element) return
    $class.remove(element, 'is-active')
    const knob = element.querySelector(
      '.touch-stick-knob',
    ) as HTMLElement | null
    if (knob) knob.style.transform = 'translate(0px, 0px)'
  }

  private hideSticks() {
    each(this.stickElements, (_element, index) => {
      this.hideStick(index as 0 | 1)
    })
  }

  private clearFireButtons() {
    each(this.fireButtons, (button) => {
      $class.remove(button, 'is-active')
    })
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
