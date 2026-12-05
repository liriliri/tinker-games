import * as THREE from 'three'
import { TANK_LEVELS } from './constants'
import { createTankModel, TANK_PALETTES } from './models'
import type { TankLevel } from './types'

export interface StatisticsLabels {
  stage: string
  player1: string
  player2: string
  pts: string
  total: string
}

export interface StatisticsFrame {
  stageLabel: string
  playerCount: 1 | 2
  labels: StatisticsLabels
  players: Array<{
    score: number
    /** -1 = not yet revealed. */
    counts: Record<TankLevel, number>
    points: Record<TankLevel, number>
    total: number
  }>
}

/** Type sizes for the report, in canvas pixels. */
interface BoardSizes {
  title: number
  stage: number
  label: number
  score: number
  pts: number
  count: number
  unit: number
  total: number
}

/** Where the side columns sit, and whether they fit the viewport. */
interface ColumnPlan {
  leftEdge: number
  rightEdge: number
  colGap: number
  fits: boolean
}

const CAMERA_HEIGHT = 16
const TANK_SPACING = 1.15
const TANK_SCALE = 0.85
/** World Z of the basic-tank row (+Z = screen up). */
const FIRST_TANK_Z = 1.45
const BOARD_HALF_HEIGHT = 4.4
/** World X where side columns sit (clear of the tank column). */
const TEXT_X = 2.35
/**
 * Digit budgets for the number columns. A stage has 20 tanks, so a kill count
 * and the total stay below 100 and the points below 10000 (20 x 400). Sizing
 * the columns to that budget keeps them still while the tally reveals the
 * numbers one by one.
 */
const COUNT_BASIS = '00'
const POINT_BASIS = '0000'
/** Clearance between the total caption and the middle of the board. */
const TOTAL_CAPTION_GAP = 12

/**
 * Smallest type size per role, in CSS pixels.
 *
 * The report scales with the viewport, but never below these — a phone
 * would otherwise fall back to a handful of unreadable pixels.
 */
const MIN_CSS = {
  title: 10,
  stage: 22,
  label: 10,
  score: 22,
  pts: 14,
  count: 17,
  unit: 10,
  total: 16,
} as const

/** After-action board palette — brass on charcoal, not arcade neon. */
const C = {
  ink: '#f4efe6',
  inkDim: 'rgba(244, 239, 230, 0.34)',
  brass: '#c9a06a',
  brassSoft: 'rgba(201, 160, 106, 0.88)',
  inkSoft: 'rgba(244, 239, 230, 0.72)',
  wine: '#b85a4a',
  line: 'rgba(201, 160, 106, 0.28)',
}

type PlayerLayout = {
  label: string
  labelX: number
  scoreX: number
  countX: number
  ptsX: number
  headerAlign: CanvasTextAlign
  countAlign: CanvasTextAlign
  ptsAlign: CanvasTextAlign
  /** Anchor of the TOTAL caption, on the outer edge of the board. */
  totalCaptionX: number
  totalCaptionAlign: CanvasTextAlign
  /** Room the caption may use before it reaches the middle of the board. */
  totalCaptionBudget: number
}

/**
 * Stage-clear board: still tank models in WebGL + a polished DOM canvas report.
 */
export class StatisticsView {
  private readonly scene = new THREE.Scene()
  private readonly camera: THREE.OrthographicCamera
  private readonly tankRoot = new THREE.Group()
  private readonly tankZs: number[] = []
  private readonly overlay: HTMLCanvasElement
  private readonly projectScratch = new THREE.Vector3()
  private active = false
  private frame: StatisticsFrame | null = null
  private dirty = true
  private viewWidth = 1
  private viewHeight = 1
  private pixelRatio = 1

  constructor() {
    this.scene.background = new THREE.Color(0x07080a)
    this.scene.add(this.tankRoot)

    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 80)
    this.camera.position.set(0, CAMERA_HEIGHT, 0)
    this.camera.up.set(0, 0, 1)
    this.camera.lookAt(0, 0, 0)

    this.scene.add(new THREE.AmbientLight(0x9aa8b8, 0.42))
    this.scene.add(new THREE.HemisphereLight(0xc8d6e8, 0x1c1814, 0.7))
    const key = new THREE.DirectionalLight(0xffe6c8, 1.65)
    key.position.set(4, 14, 3)
    this.scene.add(key)
    const fill = new THREE.DirectionalLight(0x7a90a8, 0.55)
    fill.position.set(-5, 8, -2)
    this.scene.add(fill)
    const rim = new THREE.DirectionalLight(0xffc8a0, 0.35)
    rim.position.set(0, 6, -8)
    this.scene.add(rim)

    this.overlay = document.createElement('canvas')
    this.overlay.className = 'stats-overlay'
    Object.assign(this.overlay.style, {
      position: 'fixed',
      left: '0',
      top: '0',
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
      zIndex: '25',
      display: 'none',
    } as CSSStyleDeclaration)
    document.body.appendChild(this.overlay)
  }

  isActive() {
    return this.active
  }

  show() {
    this.hide()
    this.active = true
    this.buildTanks()
    this.overlay.style.display = 'block'
    this.dirty = true
  }

  hide() {
    this.active = false
    this.frame = null
    this.clearTanks()
    this.overlay.style.display = 'none'
    const ctx = this.overlay.getContext('2d')
    if (ctx) ctx.clearRect(0, 0, this.overlay.width, this.overlay.height)
  }

  setFrame(frame: StatisticsFrame) {
    this.frame = frame
    this.dirty = true
  }

  setSize(
    width: number,
    height: number,
    pixelRatio: number,
    canvas?: HTMLCanvasElement,
  ) {
    this.viewWidth = Math.max(1, width)
    this.viewHeight = Math.max(1, height)
    const dpr = Math.min(Math.max(pixelRatio, 1), 2)
    this.pixelRatio = dpr
    const bw = Math.max(2, Math.round(this.viewWidth * dpr))
    const bh = Math.max(2, Math.round(this.viewHeight * dpr))
    if (this.overlay.width !== bw || this.overlay.height !== bh) {
      this.overlay.width = bw
      this.overlay.height = bh
      this.dirty = true
    }

    if (canvas) {
      const rect = canvas.getBoundingClientRect()
      this.overlay.style.left = `${rect.left}px`
      this.overlay.style.top = `${rect.top}px`
      this.overlay.style.width = `${rect.width}px`
      this.overlay.style.height = `${rect.height}px`
      this.overlay.style.right = 'auto'
      this.overlay.style.bottom = 'auto'
    }

    const aspect = this.viewWidth / this.viewHeight
    const halfHeight = BOARD_HALF_HEIGHT
    const halfWidth = halfHeight * aspect
    this.camera.left = -halfWidth
    this.camera.right = halfWidth
    this.camera.top = halfHeight
    this.camera.bottom = -halfHeight
    this.camera.updateProjectionMatrix()
    this.dirty = true
  }

  render(renderer: THREE.WebGLRenderer) {
    if (!this.active) return
    if (this.dirty) {
      this.paintHud()
      this.dirty = false
    }
    renderer.render(this.scene, this.camera)
  }

  private buildTanks() {
    this.clearTanks()
    for (let i = 0; i < TANK_LEVELS.length; i += 1) {
      const level = TANK_LEVELS[i]
      const z = FIRST_TANK_Z - i * TANK_SPACING
      this.tankZs.push(z)
      const tank = createTankModel(level, TANK_PALETTES[level])
      tank.scale.setScalar(TANK_SCALE)
      tank.position.set(0, 0, z)
      tank.rotation.y = 0
      tank.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.castShadow = false
          object.receiveShadow = false
        }
      })
      this.tankRoot.add(tank)
    }
  }

  private clearTanks() {
    while (this.tankRoot.children.length > 0) {
      this.tankRoot.remove(this.tankRoot.children[0])
    }
    this.tankZs.length = 0
  }

  private worldToCanvas(x: number, y: number, z: number) {
    this.projectScratch.set(x, y, z).project(this.camera)
    return {
      x: (this.projectScratch.x * 0.5 + 0.5) * this.overlay.width,
      y: (-this.projectScratch.y * 0.5 + 0.5) * this.overlay.height,
    }
  }

  private font(weight: number, size: number, kind: 'label' | 'num' = 'num') {
    const family =
      kind === 'label'
        ? '"Avenir Next", "Segoe UI", "Helvetica Neue", Helvetica, Arial, sans-serif'
        : '"SF Mono", Menlo, Consolas, "Courier New", monospace'
    return `${weight} ${size}px ${family}`
  }

  private applyTracking(ctx: CanvasRenderingContext2D, em: number) {
    ;(
      ctx as CanvasRenderingContext2D & { letterSpacing: string }
    ).letterSpacing = em === 0 ? '0px' : `${em}em`
  }

  /** On-screen width of the tank models, in canvas px. */
  private tankPixelSize() {
    const halfWidth = Math.max(0.001, Math.abs(this.camera.right))
    return TANK_SCALE * (this.overlay.width / (2 * halfWidth))
  }

  /**
   * Type sizes for the report.
   *
   * A portrait phone is far taller than it is wide, so sizing from the
   * height alone makes the side columns overflow sideways. The tighter
   * dimension wins, and `scale` shrinks it further when even that is not
   * enough.
   *
   * The side numbers sit next to the tank models, so they also follow the
   * model size: on a tall phone the models are big, and the width-based
   * size alone would leave the digits unreadably small.
   */
  private boardSizes(
    h: number,
    w: number,
    scale: number,
    dpr: number,
    tankPx: number,
  ): BoardSizes {
    const tight = Math.min(h, w * 1.15) * scale
    /** Smallest readable size, converted to device pixels. */
    const minPx = (css: number) => Math.round(css * dpr)
    const count = Math.max(
      minPx(MIN_CSS.count),
      Math.round(Math.max(tight * 0.036, tankPx * 0.32 * scale)),
    )
    return {
      title: Math.max(minPx(MIN_CSS.title), Math.round(tight * 0.022)),
      stage: Math.max(minPx(MIN_CSS.stage), Math.round(tight * 0.048)),
      label: Math.max(minPx(MIN_CSS.label), Math.round(tight * 0.02)),
      score: Math.max(minPx(MIN_CSS.score), Math.round(tight * 0.056)),
      pts: Math.max(
        minPx(MIN_CSS.pts),
        Math.round(Math.max(tight * 0.026, tankPx * 0.25 * scale)),
      ),
      count,
      unit: Math.max(minPx(MIN_CSS.unit), Math.round(tight * 0.015)),
      // The total caption labels the summary row, so it reads close to the
      // total number instead of shrinking to a footnote.
      total: Math.max(minPx(MIN_CSS.total), Math.round(count * 0.8)),
    }
  }

  /**
   * Places the side columns and reports whether they fit the viewport.
   *
   * The columns are anchored to a world position, which on a narrow screen
   * projects outside the canvas. The anchor is therefore clamped to what
   * the measured text actually needs, and the gap between the count and
   * points columns is widened so the digits cannot overlap.
   */
  private planColumns(
    ctx: CanvasRenderingContext2D,
    w: number,
    sizes: BoardSizes,
    frame: StatisticsFrame,
    dual: boolean,
  ): ColumnPlan {
    const cx = w * 0.5
    const margin = Math.max(10, w * 0.025)

    const measure = (
      text: string,
      size: number,
      weight: number,
      kind: 'label' | 'num',
      tracking = 0,
    ) => {
      this.applyTracking(ctx, tracking)
      ctx.font = this.font(weight, size, kind)
      const width = ctx.measureText(text).width
      this.applyTracking(ctx, 0)
      return width
    }

    // The counts, points and total are revealed one by one, so measuring the
    // live values would move the columns every time a wider number landed.
    // Measure the digit budget instead — the layout then stays put for the
    // whole animation.
    const countWidth = measure(COUNT_BASIS, sizes.count, 600, 'num')
    // The "PTS" and "TOTAL" captions share the points column.
    let ptsWidth = Math.max(
      measure(POINT_BASIS, sizes.pts, 500, 'num'),
      measure(frame.labels.pts, sizes.unit, 600, 'label', 0.22),
      measure(frame.labels.total, sizes.unit, 600, 'label', 0.2),
    )
    // Only the player labels that are actually drawn may widen the column.
    let labelWidth = measure(
      frame.labels.player1,
      sizes.label,
      600,
      'label',
      0.28,
    )
    if (dual) {
      labelWidth = Math.max(
        labelWidth,
        measure(frame.labels.player2, sizes.label, 600, 'label', 0.28),
      )
    }

    let scoreWidth = 0
    for (const player of frame.players) {
      scoreWidth = Math.max(
        scoreWidth,
        measure(String(Math.max(0, player.score)), sizes.score, 600, 'num'),
      )
    }

    // The gap has to clear the count digits, or the two columns overlap.
    const colGap = Math.max(26, w * 0.036, countWidth + 12)

    // How far the outer text reaches out from the column anchor.
    const headerReach = Math.max(scoreWidth, labelWidth)
    const reach = dual
      ? Math.max(headerReach, colGap + ptsWidth)
      : colGap - Math.max(ptsWidth, countWidth)

    // Top-down camera with up=+Z maps world +X to screen-left — flip anchors.
    const wanted = cx - this.worldToCanvas(TEXT_X, 0, this.tankZs[0]!).x
    const limit = dual ? cx - margin - reach : cx + reach - margin
    const offset = Math.max(0, Math.min(wanted, limit))

    // The columns must not crowd the tank column, nor the centred score.
    const tankHalfPx = (w / (2 * Math.abs(this.camera.right))) * 0.5
    const minOffset = dual ? tankHalfPx + 8 : colGap + scoreWidth / 2 + 4

    return {
      leftEdge: cx - offset,
      rightEdge: cx + offset,
      colGap,
      fits: offset >= minOffset,
    }
  }

  private paintHud() {
    const ctx = this.overlay.getContext('2d')
    if (!ctx || !this.frame || this.tankZs.length === 0) return

    // `lookAt` stores the orientation but leaves `matrixWorld` holding only the
    // old translation, and the renderer refreshes it *after* this paint. Without
    // this the very first report projects the columns from a stale matrix.
    this.camera.updateMatrixWorld()

    const w = this.overlay.width
    const h = this.overlay.height
    ctx.clearRect(0, 0, w, h)

    // Soft vignette — keeps the report focused without a hard panel.
    const vig = ctx.createRadialGradient(
      w * 0.5,
      h * 0.48,
      h * 0.1,
      w * 0.5,
      h * 0.5,
      h * 0.78,
    )
    vig.addColorStop(0, 'rgba(18, 16, 14, 0)')
    vig.addColorStop(0.5, 'rgba(0, 0, 0, 0.18)')
    vig.addColorStop(1, 'rgba(0, 0, 0, 0.62)')
    ctx.fillStyle = vig
    ctx.fillRect(0, 0, w, h)

    const frame = this.frame
    const dual = frame.playerCount > 1
    const cx = w * 0.5

    const rowYs = this.tankZs.map((z) => this.worldToCanvas(0, 0, z).y)
    const firstRow = rowYs[0]!
    const lastRow = rowYs[rowYs.length - 1]!
    const rowGap = rowYs.length > 1 ? Math.abs(rowYs[1]! - rowYs[0]!) : h * 0.08

    // Size the type from the tighter dimension and keep shrinking until the
    // side columns fit the viewport.
    const dpr = this.pixelRatio
    const tankPx = this.tankPixelSize()
    let sizes = this.boardSizes(h, w, 1, dpr, tankPx)
    let plan = this.planColumns(ctx, w, sizes, frame, dual)
    for (let attempt = 0; attempt < 6 && !plan.fits; attempt += 1) {
      sizes = this.boardSizes(h, w, 0.85 ** (attempt + 1), dpr, tankPx)
      plan = this.planColumns(ctx, w, sizes, frame, dual)
    }

    const {
      title: titleSize,
      stage: stageSize,
      label: labelSize,
      score: scoreSize,
      pts: ptsSize,
      count: countSize,
      unit: unitSize,
      total: totalSize,
    } = sizes
    const { colGap } = plan
    const hair = Math.max(1, h * 0.0016)
    // Keep the stage eyebrow clear of the top edge, then stack label/score under it.
    const titleY = Math.max(
      h * 0.09 + stageSize * 0.55,
      firstRow - rowGap * 3.15,
    )
    const stageNumY = titleY + stageSize * 0.55
    const labelY = Math.max(
      stageNumY + stageSize * 0.9,
      firstRow - rowGap * 1.78,
    )
    const scoreY = Math.max(labelY + scoreSize * 0.72, firstRow - rowGap * 1.08)
    const totalY = Math.min(h * 0.915, lastRow + rowGap * 1.12)
    const ruleY = lastRow + rowGap * 0.55
    const ptsCaptionY = firstRow - rowGap * 0.4

    // Top-down camera with up=+Z maps world +X to screen-left — flip anchors.
    const { leftEdge, rightEdge } = plan

    const setTracking = (em: number) => this.applyTracking(ctx, em)

    ctx.textBaseline = 'middle'
    ctx.textAlign = 'center'
    setTracking(0.35)
    ctx.fillStyle = C.inkDim
    ctx.font = this.font(600, titleSize, 'label')
    ctx.fillText(
      frame.labels.stage.toUpperCase(),
      cx,
      titleY - stageSize * 0.55,
    )
    setTracking(0.08)
    ctx.fillStyle = C.ink
    ctx.font = this.font(600, stageSize, 'num')
    ctx.fillText(frame.stageLabel, cx, stageNumY)
    setTracking(0)

    const paintPlayer = (
      player: StatisticsFrame['players'][number],
      layout: PlayerLayout,
    ) => {
      ctx.textAlign = layout.headerAlign
      setTracking(0.28)
      ctx.fillStyle = C.wine
      ctx.font = this.font(600, labelSize, 'label')
      ctx.fillText(layout.label, layout.labelX, labelY)
      setTracking(0)

      ctx.fillStyle = C.brass
      ctx.font = this.font(600, scoreSize, 'num')
      ctx.fillText(String(player.score), layout.scoreX, scoreY)

      setTracking(0.22)
      ctx.textAlign = layout.ptsAlign
      ctx.fillStyle = C.inkDim
      ctx.font = this.font(600, unitSize, 'label')
      ctx.fillText(frame.labels.pts, layout.ptsX, ptsCaptionY)
      setTracking(0)

      for (let i = 0; i < TANK_LEVELS.length; i += 1) {
        const level = TANK_LEVELS[i]
        const count = player.counts[level]
        const points = player.points[level]
        const y = rowYs[i]!
        if (count < 0) continue

        ctx.textAlign = layout.countAlign
        ctx.fillStyle = C.ink
        ctx.font = this.font(600, countSize, 'num')
        ctx.fillText(String(count), layout.countX, y)

        ctx.textAlign = layout.ptsAlign
        ctx.fillStyle = C.brassSoft
        ctx.font = this.font(500, ptsSize, 'num')
        ctx.fillText(String(points), layout.ptsX, y)
      }

      if (player.total >= 0) {
        ctx.textAlign = layout.countAlign
        ctx.fillStyle = C.brass
        ctx.font = this.font(600, countSize, 'num')
        ctx.fillText(String(player.total), layout.countX, totalY)

        // The caption sits on the outer edge of the board, in the empty band
        // below the rule, and shrinks only if the board is too narrow.
        const caption = frame.labels.total
        setTracking(0.2)
        ctx.font = this.font(600, totalSize, 'label')
        const captionWidth = ctx.measureText(caption).width
        const fit = Math.min(
          1,
          layout.totalCaptionBudget / Math.max(1, captionWidth),
        )
        ctx.textAlign = layout.totalCaptionAlign
        ctx.fillStyle = C.inkSoft
        ctx.font = this.font(600, Math.max(unitSize, totalSize * fit), 'label')
        ctx.fillText(caption, layout.totalCaptionX, totalY)
        setTracking(0)
      }
    }

    if (dual) {
      paintPlayer(frame.players[0], {
        label: frame.labels.player1,
        labelX: leftEdge,
        scoreX: leftEdge,
        countX: leftEdge,
        ptsX: leftEdge - colGap,
        headerAlign: 'right',
        countAlign: 'right',
        ptsAlign: 'right',
        totalCaptionX: leftEdge,
        totalCaptionAlign: 'left',
        totalCaptionBudget: Math.max(24, cx - TOTAL_CAPTION_GAP - leftEdge),
      })
      if (frame.players[1]) {
        paintPlayer(frame.players[1], {
          label: frame.labels.player2,
          labelX: rightEdge,
          scoreX: rightEdge,
          countX: rightEdge,
          ptsX: rightEdge + colGap,
          headerAlign: 'left',
          countAlign: 'left',
          ptsAlign: 'left',
          totalCaptionX: rightEdge,
          totalCaptionAlign: 'right',
          totalCaptionBudget: Math.max(24, rightEdge - cx - TOTAL_CAPTION_GAP),
        })
      }
    } else {
      paintPlayer(frame.players[0], {
        label: frame.labels.player1,
        labelX: cx,
        scoreX: cx,
        countX: rightEdge - colGap,
        ptsX: leftEdge + colGap,
        headerAlign: 'center',
        countAlign: 'left',
        ptsAlign: 'right',
        totalCaptionX: leftEdge,
        totalCaptionAlign: 'left',
        totalCaptionBudget: Math.max(24, cx - TOTAL_CAPTION_GAP - leftEdge),
      })
    }

    ctx.strokeStyle = C.line
    ctx.lineWidth = hair
    const ruleHalf = Math.max(40, w * 0.07)
    ctx.beginPath()
    ctx.moveTo(cx - ruleHalf, ruleY)
    ctx.lineTo(cx + ruleHalf, ruleY)
    ctx.stroke()
  }
}
