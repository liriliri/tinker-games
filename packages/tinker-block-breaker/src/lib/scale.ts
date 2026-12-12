import Phaser from 'phaser'
import clamp from 'licia/clamp'
import debounce from 'licia/debounce'
import min from 'licia/min'
import { DESIGN_HEIGHT, DESIGN_WIDTH } from './layout'

/** The canvas never gets more pixels than this, so big screens stay smooth. */
const MAX_CANVAS_PIXELS = 3840 * 2160
/** The smallest the game is drawn, in case the window is tiny. */
const MIN_FIT_SCALE = 0.05
const MAX_FIT_SCALE = 3
const MAX_RENDER_SCALE = 8
const RESIZE_DEBOUNCE_MS = 150

export const RELAYOUT_EVENT = 'relayout'

let layoutScale = 1
let gameWidth = DESIGN_WIDTH
let gameHeight = DESIGN_HEIGHT
let designOffsetX = 0
let designOffsetY = 0

/**
 * The raw render scale. Textures are painted at exactly this ratio, where
 * s() would round a single pixel to the nearest whole number.
 */
export function getRenderScale(): number {
  return layoutScale
}

/** Scales a design-pixel value to the current render size. */
export function s(value: number) {
  return Math.round(value * layoutScale)
}

/**
 * Converts a pointer position from the canvas pixels back to the design
 * grid. The canvas is larger than the design area and the design area sits
 * centred inside it, so a raw pointer position is neither of the two.
 */
export function toDesignX(gameX: number): number {
  return (gameX - designOffsetX) / layoutScale
}

/** The visible canvas in world pixels. */
export function getVisibleArea() {
  return {
    x: -designOffsetX,
    y: -designOffsetY,
    width: gameWidth,
    height: gameHeight,
  }
}

/** The visible canvas in design pixels, for decoration that uses s(). */
export function getVisibleDesignArea() {
  return {
    x: -designOffsetX / layoutScale,
    y: -designOffsetY / layoutScale,
    width: gameWidth / layoutScale,
    height: gameHeight / layoutScale,
  }
}

/**
 * The canvas is larger than the design area, so the camera has to look a
 * little up and to the left for the game to sit in the middle of the window.
 */
export function centerDesignArea(scene: Phaser.Scene): void {
  scene.cameras.main.setScroll(-designOffsetX, -designOffsetY)
}

function getParentSize(scale: Phaser.Scale.ScaleManager) {
  let parentWidth = scale.parentSize.width
  let parentHeight = scale.parentSize.height
  if (parentWidth === 0 || parentHeight === 0) {
    parentWidth = window.innerWidth
    parentHeight = window.innerHeight
  }

  return { parentWidth, parentHeight }
}

/**
 * The device pixel ratio the canvas may use. A very large window would ask
 * for a buffer of far more pixels than any screen needs, so the ratio is
 * pulled back until the buffer stays inside the pixel budget.
 */
function getEffectiveDpr(parentWidth: number, parentHeight: number): number {
  const dpr = window.devicePixelRatio || 1
  const pixels = parentWidth * parentHeight * dpr * dpr
  if (pixels <= MAX_CANVAS_PIXELS) return dpr

  return dpr * Math.sqrt(MAX_CANVAS_PIXELS / pixels)
}

/** How much of the window the design area can use. */
function getFitScale(parentWidth: number, parentHeight: number): number {
  const fitScale = min(parentWidth / DESIGN_WIDTH, parentHeight / DESIGN_HEIGHT)

  return clamp(fitScale, MIN_FIT_SCALE, MAX_FIT_SCALE)
}

function computeLayoutScale(fitScale: number, dpr: number) {
  return clamp(fitScale * dpr, dpr * MIN_FIT_SCALE, MAX_RENDER_SCALE)
}

/**
 * The canvas grows to the size of the window so the backdrop reaches every
 * edge, and the design area stays centred inside it.
 */
function applyRenderScale(game: Phaser.Game): boolean {
  const { parentWidth, parentHeight } = getParentSize(game.scale)
  const dpr = getEffectiveDpr(parentWidth, parentHeight)
  const fitScale = getFitScale(parentWidth, parentHeight)
  const nextScale = computeLayoutScale(fitScale, dpr)

  const designWidth = Math.round(DESIGN_WIDTH * nextScale)
  const designHeight = Math.round(DESIGN_HEIGHT * nextScale)
  const nextWidth = Math.max(designWidth, Math.ceil(parentWidth * dpr))
  const nextHeight = Math.max(designHeight, Math.ceil(parentHeight * dpr))
  const nextOffsetX = Math.round((nextWidth - designWidth) / 2)
  const nextOffsetY = Math.round((nextHeight - designHeight) / 2)

  const changed =
    Math.abs(nextScale - layoutScale) > 0.01 ||
    nextWidth !== gameWidth ||
    nextHeight !== gameHeight ||
    nextOffsetX !== designOffsetX ||
    nextOffsetY !== designOffsetY

  if (!changed) {
    return false
  }

  layoutScale = nextScale
  gameWidth = nextWidth
  gameHeight = nextHeight
  designOffsetX = nextOffsetX
  designOffsetY = nextOffsetY

  if (game.scale.width !== nextWidth || game.scale.height !== nextHeight) {
    game.scale.setGameSize(nextWidth, nextHeight)
  }

  return true
}

/**
 * The canvas is stretched over the whole window, so no strip of the sky is
 * left bare at the edge of the screen. The margins are cleared as well,
 * because the canvas needs no centring once it covers the window.
 */
function applyCanvasSize(game: Phaser.Game): void {
  const canvas = game.canvas
  if (!canvas) return

  const { parentWidth, parentHeight } = getParentSize(game.scale)
  canvas.style.width = parentWidth + 'px'
  canvas.style.height = parentHeight + 'px'
  canvas.style.marginLeft = '0px'
  canvas.style.marginTop = '0px'
}

export function bindRenderScale(game: Phaser.Game) {
  applyRenderScale(game)
  applyCanvasSize(game)

  game.scale.on(Phaser.Scale.Events.RESIZE, () => applyCanvasSize(game))

  const onResize = debounce(() => {
    if (!applyRenderScale(game)) return

    for (const scene of game.scene.getScenes(true)) {
      scene.events.emit(RELAYOUT_EVENT)
    }
  }, RESIZE_DEBOUNCE_MS)

  game.scale.on(Phaser.Scale.Events.RESIZE, onResize)
}
