import Phaser from 'phaser'
import { play } from '../game/sfx'
import { px, view } from '../lib/scale'
import { makeText } from './text'

export interface MenuItem {
  text: () => string
  /** Shown above rows that are adjusted with left/right. */
  caption?: () => string
  ok?: () => void
  left?: () => void
  right?: () => void
}

export interface MenuOptions {
  /** Design-space y of the first row. */
  y: number
  title?: () => string
  body?: () => string
  /** Opacity of the black backdrop; omit to leave the scene visible. */
  dim?: number
}

const ROW_FONT_SIZE = 28
const ROW_SPACING = 60
const TITLE_FONT_SIZE = 36
const CAPTION_FONT_SIZE = 14
const BODY_FONT_SIZE = 16
const TITLE_OFFSET = 110
const BODY_OFFSET = 50
const CAPTION_OFFSET = 22

/** Keyboard- and mouse-driven menu; rebuilt in place when the view resizes. */
export class Menu extends Phaser.GameObjects.Container {
  current = 0
  private readonly items: MenuItem[]
  private readonly options: MenuOptions
  private rows: Phaser.GameObjects.Text[] = []

  constructor(scene: Phaser.Scene, items: MenuItem[], options: MenuOptions) {
    super(scene, 0, 0)
    this.items = items
    this.options = options
    this.layout()
  }

  layout(): void {
    this.removeAll(true)
    this.rows = []
    const { width, height } = view
    const center = width / 2
    const top = px(this.options.y)

    if (this.options.dim) {
      const dim = this.scene.add.rectangle(
        0,
        0,
        width,
        height,
        0x000000,
        this.options.dim,
      )
      dim.setOrigin(0, 0)
      this.add(dim)
    }
    if (this.options.title) {
      const title = makeText(
        this.scene,
        TITLE_FONT_SIZE,
        this.options.title().toUpperCase(),
      )
      title
        .setOrigin(0.5, 0)
        .setAlpha(0.6)
        .setPosition(center, top - px(TITLE_OFFSET))
      this.add(title)
    }
    if (this.options.body) {
      const body = makeText(this.scene, BODY_FONT_SIZE, this.options.body())
      body
        .setOrigin(0.5, 0)
        .setAlign('center')
        .setAlpha(0.7)
        .setPosition(center, top - px(BODY_OFFSET))
      this.add(body)
    }

    this.items.forEach((item, index) => {
      const y = top + px(index * ROW_SPACING)
      if (item.caption) {
        const caption = makeText(
          this.scene,
          CAPTION_FONT_SIZE,
          item.caption().toUpperCase(),
        )
        caption
          .setOrigin(0.5, 0)
          .setAlpha(0.5)
          .setPosition(center, y - px(CAPTION_OFFSET))
        this.add(caption)
      }
      const row = makeText(this.scene, ROW_FONT_SIZE, this.rowText(index))
      row.setOrigin(0.5, 0).setPosition(center, y)
      row.setInteractive({ useHandCursor: true })
      row.on('pointerover', () => this.select(index))
      row.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
        if (!this.isAdjustable(index)) {
          if (item.ok) {
            play('menuOk')
            item.ok()
          }
          return
        }
        play('menuMove')
        if (pointer.x < center) item.left?.()
        else item.right?.()
        this.refresh()
      })
      this.add(row)
      this.rows.push(row)
    })
    this.refresh()
  }

  /** Handles a key press; returns true when the menu consumed it. */
  handleKey(event: KeyboardEvent): boolean {
    switch (event.key) {
      case 'ArrowUp':
        this.select(this.current - 1)
        return true
      case 'ArrowDown':
        this.select(this.current + 1)
        return true
      case 'ArrowLeft':
        this.adjust(-1)
        return true
      case 'ArrowRight':
        this.adjust(1)
        return true
      case 'Enter':
      case ' ': {
        const item = this.items[this.current]
        if (!item.ok) return true
        play('menuOk')
        item.ok()
        return true
      }
      default:
        return false
    }
  }

  private isAdjustable(index: number): boolean {
    const item = this.items[index]
    return Boolean(item.left && item.right)
  }

  private rowText(index: number): string {
    const text = this.items[index].text()
    return this.isAdjustable(index) ? `-   ${text}   +` : text
  }

  private select(index: number): void {
    const next = (index + this.items.length) % this.items.length
    if (next === this.current) return
    this.current = next
    play('menuMove')
    this.refresh()
  }

  private adjust(direction: number): void {
    const item = this.items[this.current]
    const handler = direction < 0 ? item.left : item.right
    if (!handler) return
    handler()
    play('menuMove')
    this.refresh()
  }

  private refresh(): void {
    this.rows.forEach((row, index) => {
      row.setText(this.rowText(index))
      row.setColor(index === this.current ? '#ff9a3c' : '#ffffff')
    })
  }
}

/** Swaps the current menu for a new one built from the given items. */
export function replaceMenu(
  scene: Phaser.Scene,
  current: Menu | null,
  items: MenuItem[],
  options: MenuOptions,
): Menu {
  current?.destroy()
  return scene.add.existing(new Menu(scene, items, options))
}
