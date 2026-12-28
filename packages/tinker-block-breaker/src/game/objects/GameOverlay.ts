import Phaser from 'phaser'
import { DESIGN_HEIGHT, DESIGN_WIDTH } from '../../lib/layout'
import { getVisibleArea, s } from '../../lib/scale'
import { COLORS, TEXT_COLORS } from '../../ui/constants'
import { createButton, type Button } from '../../ui/createButton'
import { createPanel } from '../../ui/createPanel'
import { addSharpText } from '../../ui/sharpText'

interface OverlayButton {
  label: string
  color: number
  onClick: () => void
}

export interface OverlayState {
  title: string
  titleColor?: string
  subtitle?: string
  /** One line per figure, with the value in its own column. */
  rows?: { label: string; value: string; color?: string }[]
  /** A block of help text. */
  text?: string
  buttons: OverlayButton[]
  /** Lays the buttons out side by side instead of in a column. */
  inline?: boolean
}

const PANEL_WIDTH = 404
const PANEL_PADDING = 26
const TITLE_HEIGHT = 44
const SUBTITLE_HEIGHT = 24
const ROW_HEIGHT = 26
const BUTTON_HEIGHT = 52
const BUTTON_GAP = 14
const INLINE_GAP = 10

/**
 * The glass dialog that covers the field when the run ends, the game is
 * paused or the player asks for help. It is sized to its content, so it
 * fits a short or a tall list.
 */
export class GameOverlay {
  private readonly objects: Phaser.GameObjects.GameObject[] = []
  private buttons: Button[] = []
  private state: OverlayState | null = null

  constructor(private readonly scene: Phaser.Scene) {}

  get visible(): boolean {
    return this.state !== null
  }

  show(state: OverlayState): void {
    this.clear()
    this.state = state

    const rows = state.rows ?? []
    const buttonRows = state.inline ? 1 : state.buttons.length
    const buttonsHeight =
      buttonRows * BUTTON_HEIGHT + (buttonRows - 1) * BUTTON_GAP
    const centerX = DESIGN_WIDTH / 2

    // The body is measured before the panel can be sized, so it is built
    // first. It sits above everything else because it is older than the
    // panel in the display list.
    const bodyText = state.text
      ? addSharpText(this.scene, 0, 0, state.text, 12, {
          color: TEXT_COLORS.text,
          lineSpacing: s(6),
          wordWrap: { width: s(PANEL_WIDTH - PANEL_PADDING * 2) },
        })
          .setOrigin(0, 0)
          .setVisible(false)
          .setDepth(1)
      : null

    // The shade covers the whole window, not only the design area.
    const area = getVisibleArea()
    const dim = this.scene.add.graphics()
    dim.fillStyle(COLORS.shadow, 0.74)
    dim.fillRect(area.x, area.y, area.width, area.height)
    dim.setInteractive()
    this.objects.push(dim)

    const subtitleHeight = state.subtitle ? SUBTITLE_HEIGHT : 0
    const rowsHeight = rows.length * ROW_HEIGHT
    const bodyHeight = bodyText ? bodyText.height + 8 : 0
    const contentHeight =
      TITLE_HEIGHT +
      subtitleHeight +
      (rowsHeight ? rowsHeight + 10 : 0) +
      bodyHeight +
      buttonsHeight
    const panelHeight = contentHeight + PANEL_PADDING * 2
    const panelTop = DESIGN_HEIGHT / 2 - panelHeight / 2

    this.objects.push(
      createPanel(
        this.scene,
        centerX - PANEL_WIDTH / 2,
        panelTop,
        PANEL_WIDTH,
        panelHeight,
        { border: COLORS.panelLight },
      ),
    )

    let cursor = panelTop + PANEL_PADDING
    this.objects.push(
      addSharpText(
        this.scene,
        s(centerX),
        s(cursor + TITLE_HEIGHT / 2),
        state.title,
        30,
        {
          color: state.titleColor ?? TEXT_COLORS.highlight,
          fontStyle: 'bold',
          align: 'center',
          stroke: TEXT_COLORS.outline,
          strokeThickness: s(5),
        },
      ).setOrigin(0.5),
    )
    cursor += TITLE_HEIGHT

    if (state.subtitle) {
      this.objects.push(
        addSharpText(
          this.scene,
          s(centerX),
          s(cursor + SUBTITLE_HEIGHT / 2),
          state.subtitle,
          13,
          { color: TEXT_COLORS.mutedText, fontStyle: 'bold' },
        ).setOrigin(0.5),
      )
      cursor += SUBTITLE_HEIGHT
    }

    if (rows.length) {
      cursor += 4
      rows.forEach((row, index) => {
        const y = cursor + index * ROW_HEIGHT + ROW_HEIGHT / 2
        this.objects.push(
          addSharpText(
            this.scene,
            s(centerX - PANEL_WIDTH / 2 + PANEL_PADDING),
            s(y),
            row.label,
            13,
            { color: TEXT_COLORS.mutedText, fontStyle: 'bold' },
          ).setOrigin(0, 0.5),
        )
        this.objects.push(
          addSharpText(
            this.scene,
            s(centerX + PANEL_WIDTH / 2 - PANEL_PADDING),
            s(y),
            row.value,
            16,
            { color: row.color ?? TEXT_COLORS.text, fontStyle: 'bold' },
          ).setOrigin(1, 0.5),
        )
      })
      cursor += rowsHeight + 6
    }

    if (bodyText) {
      bodyText
        .setPosition(s(centerX - PANEL_WIDTH / 2 + PANEL_PADDING), s(cursor))
        .setVisible(true)
      this.objects.push(bodyText)
      cursor += bodyHeight
    }

    state.buttons.forEach((button, index) => {
      const inlineWidth =
        (PANEL_WIDTH -
          PANEL_PADDING * 2 -
          INLINE_GAP * (state.buttons.length - 1)) /
        state.buttons.length
      const x = state.inline
        ? centerX -
          PANEL_WIDTH / 2 +
          PANEL_PADDING +
          inlineWidth / 2 +
          index * (inlineWidth + INLINE_GAP)
        : centerX
      const y = state.inline
        ? cursor + BUTTON_HEIGHT / 2
        : cursor + BUTTON_HEIGHT / 2 + index * (BUTTON_HEIGHT + BUTTON_GAP)

      const created = createButton(this.scene, {
        label: button.label,
        x,
        y,
        minWidth: state.inline ? inlineWidth : 220,
        height: BUTTON_HEIGHT,
        fontSize: state.inline ? 14 : 17,
        color: button.color,
        onClick: button.onClick,
      })
      this.objects.push(created.container)
      this.buttons.push(created)
    })
  }

  clear(): void {
    for (const object of this.objects) object.destroy()
    this.objects.length = 0
    this.buttons = []
    this.state = null
  }

  destroy(): void {
    this.clear()
  }
}
