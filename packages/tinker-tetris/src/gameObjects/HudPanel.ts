import Phaser from 'phaser'
import { s } from '../lib/scale'
import { COLORS, TEXT_COLORS } from '../ui/constants'
import { drawPanel } from '../ui/createPanel'
import { addSharpText } from '../ui/sharpText'

interface HudPanelOptions {
  x: number
  y: number
  width: number
  height: number
  accent?: number
}

interface StatCell {
  label: string
  value: string
  labelText: Phaser.GameObjects.Text
  valueText: Phaser.GameObjects.Text
}

const LABEL_KEYS = ['score', 'lines', 'level'] as const

/**
 * Compact score read-out above a board: three labelled columns that update
 * in place instead of being rebuilt every frame.
 */
export class HudPanel {
  private readonly panel: Phaser.GameObjects.Graphics
  private readonly cells: StatCell[] = []

  constructor(scene: Phaser.Scene, options: HudPanelOptions) {
    this.panel = scene.add.graphics()
    drawPanel(this.panel, options.x, options.y, options.width, options.height, {
      border: options.accent ?? COLORS.panelLight,
    })

    const columnWidth = options.width / LABEL_KEYS.length
    for (let i = 0; i < LABEL_KEYS.length; i++) {
      const centerX = options.x + columnWidth * i + columnWidth / 2
      const labelText = addSharpText(
        scene,
        s(centerX),
        s(options.y + 15),
        '',
        9,
        { color: TEXT_COLORS.mutedText, fontStyle: 'bold' },
      ).setOrigin(0.5)
      const valueText = addSharpText(
        scene,
        s(centerX),
        s(options.y + 32),
        '',
        17,
        {
          color: TEXT_COLORS.text,
          fontStyle: 'bold',
          stroke: TEXT_COLORS.outline,
          strokeThickness: s(3),
        },
      ).setOrigin(0.5)
      this.cells.push({ label: '', value: '', labelText, valueText })
    }
  }

  setLabels(labels: Record<(typeof LABEL_KEYS)[number], string>): void {
    for (let i = 0; i < LABEL_KEYS.length; i++) {
      const cell = this.cells[i]
      cell.label = labels[LABEL_KEYS[i]]
      cell.labelText.setText(cell.label)
    }
  }

  setStats(score: number, lines: number, level: number): void {
    this.setValue(0, String(score))
    this.setValue(1, String(lines))
    this.setValue(2, String(level))
  }

  destroy(): void {
    this.panel.destroy()
    for (const cell of this.cells) {
      cell.labelText.destroy()
      cell.valueText.destroy()
    }
  }

  private setValue(index: number, value: string): void {
    const cell = this.cells[index]
    if (cell.value === value) return
    cell.value = value
    cell.valueText.setText(value)
  }
}
