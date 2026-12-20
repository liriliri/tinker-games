import Component from 'licia/Component'
import { t } from 'tinker-share/lib/i18n'
import type { MazeGrid } from '../game/maze'
import { Minimap } from './Minimap'
import { TouchStick } from './TouchStick'

export class GameUI extends Component {
  readonly touchStick: TouchStick
  private readonly minimap: Minimap

  constructor(container: HTMLElement) {
    super(container)
    this.setHtml(`
      <div id="level" class="hud-panel">
        <span class="level-label"></span>
        <span id="level-number">1</span>
      </div>
      <div id="minimap" class="hud-panel"></div>
      <div id="victory-flash" aria-hidden="true"></div>
      <div class="touch-stick" aria-hidden="true"></div>
    `)
    this.find('.level-label').text(t('level'))
    const level = this.find('#level-number').get(0) as HTMLElement
    const flash = this.find('#victory-flash').get(0) as HTMLElement
    this.minimap = new Minimap(this.find('#minimap').get(0) as HTMLElement)
    this.touchStick = new TouchStick(
      this.find('.touch-stick').get(0) as HTMLElement,
    )

    this.setup({
      defaults: { level: 1, flashOpacity: 1 },
      option: {
        level: (value: number) => {
          level.textContent = String(value)
        },
        flashOpacity: (value: number) => {
          flash.style.opacity = String(value)
        },
      },
    })
  }

  setLevel(level: number) {
    this.setOption('level', level)
  }

  setFlashOpacity(opacity: number) {
    this.setOption('flashOpacity', opacity)
  }

  updateMinimap(maze: MazeGrid, ballX: number, ballY: number) {
    this.minimap.draw(maze, ballX, ballY)
  }

  destroy() {
    this.minimap.destroy()
    this.touchStick.destroy()
    super.destroy()
  }
}
