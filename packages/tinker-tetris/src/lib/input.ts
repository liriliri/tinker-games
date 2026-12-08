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
