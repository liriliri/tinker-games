import Phaser from 'phaser'
import clamp from 'licia/clamp'
import debounce from 'licia/debounce'
import min from 'licia/min'

/**
 * The event a scene listens for when the render scale changed.
 */
export const RELAYOUT_EVENT = 'relayout'

/** How long the window has to settle before the game is laid out again. */
const RESIZE_DEBOUNCE_MS = 150

/**
 * The size of the window the game is drawn in.
 *
 * The scale manager reports zero before the first layout, so the window
 * itself stands in until then.
 */
function getParentSize(scaleManager: Phaser.Scale.ScaleManager) {
  let parentWidth = scaleManager.parentSize.width
  let parentHeight = scaleManager.parentSize.height
  if (parentWidth === 0 || parentHeight === 0) {
    parentWidth = window.innerWidth
    parentHeight = window.innerHeight
  }

  return { parentWidth, parentHeight }
}

/** How much of the window the design area can use. */
function computeFitScale(
  parentWidth: number,
  parentHeight: number,
  designWidth: number,
  designHeight: number,
  minFitScale: number,
  maxFitScale: number,
): number {
  const fitScale = min(
    parentWidth / designWidth,
    parentHeight / designHeight,
  )

  return clamp(fitScale, minFitScale, maxFitScale)
}

/**
 * Lays the game out again whenever the window changes, and tells the
 * scenes when the layout moved.
 */
function bindResize(
  game: Phaser.Game,
  apply: (game: Phaser.Game) => boolean,
): void {
  apply(game)

  const onResize = debounce(() => {
    if (!apply(game)) return

    for (const scene of game.scene.getScenes(true)) {
      scene.events.emit(RELAYOUT_EVENT)
    }
  }, RESIZE_DEBOUNCE_MS)

  game.scale.on(Phaser.Scale.Events.RESIZE, onResize)
}

/** The smallest the game is drawn, in case the window is tiny. */
const MIN_FIT_SCALE = 0.5
/** The largest the game is drawn. */
const MAX_FIT_SCALE = 3
/** The largest the render scale gets, so a huge screen stays sharp but not absurd. */
const MAX_RENDER_SCALE = 4

export interface ScaleOptions {
  /** The design width, in design pixels. */
  width: number | (() => number)
  /** The design height, in design pixels. */
  height: number | (() => number)
  /**
   * The canvas height in device pixels, for a game whose canvas is not as
   * tall as the design height.
   *
   * It is asked for once the new scale is in place, so it may scale a
   * length itself.
   */
  renderHeight?: () => number
}

export interface Scale {
  /** Scales a design length to the current render size. */
  s(value: number): number
  /** The same, without rounding to whole pixels. */
  sf(value: number): number
  /** Lays the game out again. Returns true when the layout moved. */
  apply(game: Phaser.Game): boolean
  /** Lays the game out, and again whenever the window changes. */
  bind(game: Phaser.Game): void
}

/**
 * The render scale of a game that is drawn at a fixed size and scaled to fit
 * the window.
 *
 * The game is authored against a design size in design pixels. The scale
 * grows and shrinks with the window, and every length in the game goes
 * through `s()`.
 *
 * The design size belongs to the game; the algorithm belongs here.
 */
export function createScale(options: ScaleOptions): Scale {
  let layoutScale = 1

  const read = (value: number | (() => number)): number =>
    typeof value === 'function' ? value() : value

  const s = (value: number): number => Math.round(value * layoutScale)
  const sf = (value: number): number => value * layoutScale

  function computeLayoutScale(fitScale: number): number {
    const dpr = window.devicePixelRatio || 1
    return clamp(fitScale * dpr, dpr, MAX_RENDER_SCALE)
  }

  function apply(game: Phaser.Game): boolean {
    const { parentWidth, parentHeight } = getParentSize(game.scale)
    const fitScale = computeFitScale(
      parentWidth,
      parentHeight,
      read(options.width),
      read(options.height),
      MIN_FIT_SCALE,
      MAX_FIT_SCALE,
    )
    const nextScale = computeLayoutScale(fitScale)
    const prevScale = layoutScale
    const scaleChanged = Math.abs(nextScale - prevScale) > 0.01

    layoutScale = nextScale
    const width = s(read(options.width))
    const height = options.renderHeight
      ? options.renderHeight()
      : s(read(options.height))
    if (width <= 0 || height <= 0) {
      layoutScale = prevScale
      return false
    }

    const sizeChanged =
      game.scale.width !== width || game.scale.height !== height
    if (!scaleChanged && !sizeChanged) {
      layoutScale = prevScale
      return false
    }

    if (sizeChanged) {
      game.scale.setGameSize(width, height)
    }

    return true
  }

  function bind(game: Phaser.Game): void {
    bindResize(game, apply)
  }

  return { s, sf, apply, bind }
}

/** The canvas never gets more pixels than this, so big screens stay smooth. */
const MAX_CANVAS_PIXELS = 3840 * 2160
/** The smallest the game is drawn, in case the window is tiny. */
const MIN_CANVAS_FIT_SCALE = 0.05
/** The largest the game is drawn. */
const MAX_CANVAS_FIT_SCALE = 3
/** The largest the render scale gets. */
const MAX_CANVAS_RENDER_SCALE = 8

export interface CanvasScaleOptions {
  /** The design width, in design pixels. */
  width: number
  /** The design height, in design pixels. */
  height: number
}

export interface VisibleArea {
  x: number
  y: number
  width: number
  height: number
}

export interface CanvasScale {
  /** Scales a design length to the current render size. */
  s(value: number): number
  /** The same, without rounding to whole pixels. */
  sf(value: number): number
  /** The raw render scale. Textures are painted at exactly this ratio. */
  getRenderScale(): number
  /**
   * Converts a pointer position from the canvas pixels back to the design
   * grid. The canvas is larger than the design area and the design area sits
   * centred inside it, so a raw pointer position is neither of the two.
   */
  toDesignX(gameX: number): number
  /** The visible canvas in world pixels. */
  getVisibleArea(): VisibleArea
  /** The visible canvas in design pixels, for decoration that uses s(). */
  getVisibleDesignArea(): VisibleArea
  /**
   * The canvas is larger than the design area, so the camera has to look a
   * little up and to the left for the game to sit in the middle of the
   * window.
   */
  centerDesignArea(scene: Phaser.Scene): void
  /** Lays the game out again. Returns true when the layout moved. */
  apply(game: Phaser.Game): boolean
  /** Lays the game out, and again whenever the window changes. */
  bind(game: Phaser.Game): void
}

/**
 * The render scale of a game whose canvas covers the whole window.
 *
 * The canvas is as large as the window, and the design area sits centred
 * inside it. The design size belongs to the game; the algorithm belongs here.
 */
export function createCanvasScale(options: CanvasScaleOptions): CanvasScale {
  let layoutScale = 1
  let gameWidth = options.width
  let gameHeight = options.height
  let designOffsetX = 0
  let designOffsetY = 0

  const s = (value: number): number => Math.round(value * layoutScale)
  const sf = (value: number): number => value * layoutScale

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

  function computeLayoutScale(fitScale: number, dpr: number): number {
    return clamp(
      fitScale * dpr,
      dpr * MIN_CANVAS_FIT_SCALE,
      MAX_CANVAS_RENDER_SCALE,
    )
  }

  function apply(game: Phaser.Game): boolean {
    const { parentWidth, parentHeight } = getParentSize(game.scale)
    const dpr = getEffectiveDpr(parentWidth, parentHeight)
    const fitScale = computeFitScale(
      parentWidth,
      parentHeight,
      options.width,
      options.height,
      MIN_CANVAS_FIT_SCALE,
      MAX_CANVAS_FIT_SCALE,
    )
    const nextScale = computeLayoutScale(fitScale, dpr)

    const designWidth = Math.round(options.width * nextScale)
    const designHeight = Math.round(options.height * nextScale)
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

  function bind(game: Phaser.Game): void {
    apply(game)
    applyCanvasSize(game)

    game.scale.on(Phaser.Scale.Events.RESIZE, () => applyCanvasSize(game))

    bindResize(game, apply)
  }

  return {
    s,
    sf,
    getRenderScale: () => layoutScale,
    toDesignX: (gameX: number) => (gameX - designOffsetX) / layoutScale,
    getVisibleArea: () => ({
      x: -designOffsetX,
      y: -designOffsetY,
      width: gameWidth,
      height: gameHeight,
    }),
    getVisibleDesignArea: () => ({
      x: -designOffsetX / layoutScale,
      y: -designOffsetY / layoutScale,
      width: gameWidth / layoutScale,
      height: gameHeight / layoutScale,
    }),
    centerDesignArea: (scene: Phaser.Scene) => {
      scene.cameras.main.setScroll(-designOffsetX, -designOffsetY)
    },
    apply,
    bind,
  }
}
