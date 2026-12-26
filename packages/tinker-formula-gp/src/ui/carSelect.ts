import * as THREE from 'three'
import {
  assets,
  buildLiveryTexture,
  createCarModel,
  liveryTextureKey,
  type CarModel,
} from 'tinker-share/models/vehicles/formula1'
import { t } from 'tinker-share/lib/i18n'
import { fullGrid, withLivery } from '../game/car/teams'
import { CAR_PALETTES, carPaintId, LIVERY_LABELS } from '../game/rules'
import { prewarmPlayerLivery } from '../game/rendering/textures/prewarmTextures'
import type { FrontEndConfig } from '../game/types'
import { MenuPanel, renderOption, type MenuActions } from './menuPanel'

export class CarSelect extends MenuPanel {
  private readonly renderer?: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(35, 1, 0.1, 40)
  private readonly canvas: HTMLCanvasElement
  private car?: CarModel
  private frame = 0

  constructor(
    container: HTMLElement,
    private readonly config: FrontEndConfig,
    actions: MenuActions,
  ) {
    const grid = fullGrid()
    const models = [...new Set(grid.map(({ team }) => team.model))]
    super(
      container,
      `
      <div class="panel sheet track-sheet car-sheet">
        <div class="rule"></div>
        <div class="head"><h2>${t('selectCar')}</h2>
          <div class="sub">${t(config.sessionType === 'race' ? 'quickRace' : 'timeTrial')}</div>
        </div>
        <div class="body">
          <div class="car-preview"><canvas></canvas><div class="car-preview-name"></div></div>
          <div class="row"><div class="lab">${t('driverAndCar')}</div>
            <div class="opts" data-group="driver">
              ${models
                .map((model) =>
                  renderOption(
                    grid.findIndex(({ team }) => team.model === model),
                    model.name,
                    grid[config.driver].team.model === model,
                  ),
                )
                .join('')}
            </div>
          </div>
          <div class="row"><div class="lab">${t('livery')}</div>
            <div class="opts" data-group="livery">
              ${LIVERY_LABELS.map((label, i) => renderOption(i, t(label), i === config.livery)).join('')}
            </div>
          </div>
          <div class="row"><div class="lab">${t('carPalette')}</div>
            <div class="opts" data-group="palette">
              ${CAR_PALETTES.map((colors, i) =>
                renderOption(
                  i,
                  (colors ?? [])
                    .map(
                      (color) =>
                        `<span class="sw" style="background:${color}"></span>`,
                    )
                    .join('') +
                    t(
                      [
                        'paletteOriginal',
                        'paletteRed',
                        'paletteBlue',
                        'paletteGreen',
                      ][i],
                    ),
                  i === config.palette,
                ),
              ).join('')}
            </div>
          </div>
        </div>
        <div class="foot">
          <div class="btn" data-act="title">${t('back')}</div>
          <div class="spacer"></div>
          <div class="lab start-hint">${t('enterToNext')}</div>
          <div class="btn go" data-act="tracks">${t('next')}</div>
        </div>
      </div>`,
      actions,
    )
    this.canvas = container.querySelector('canvas')!
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        alpha: true,
        antialias: true,
      })
    } catch {
      this.canvas.hidden = true
    }
    this.camera.position.set(5.8, 3.5, -7.8)
    this.camera.lookAt(0, 0.3, 0)
    const key = new THREE.DirectionalLight(0xfff3e4, 3)
    key.position.set(4, 7, -5)
    const rim = new THREE.DirectionalLight(0xaec8ff, 2)
    rim.position.set(-4, 3, 5)
    this.scene.add(key, rim, new THREE.HemisphereLight(0xe5ecff, 0x333842, 2))
    this.update()
    window.addEventListener('resize', this.draw)
  }

  private readonly draw = () => {
    if (!this.renderer) return
    const { clientWidth: width, clientHeight: height } = this.canvas
    if (!width || !height) return
    this.camera.aspect = width / height
    this.camera.fov = this.camera.aspect < 1.6 ? 42 : 35
    this.camera.updateProjectionMatrix()
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
    this.renderer.setSize(width, height, false)
    this.renderer.render(this.scene, this.camera)
  }

  update(): void {
    const { driver, livery, palette } = this.config
    const paintId = carPaintId(livery, palette)
    const entry = withLivery(fullGrid()[driver], paintId)
    this.container.querySelector('.car-preview-name')!.textContent =
      entry.team.model.name
    if (!this.renderer) return
    cancelAnimationFrame(this.frame)
    this.frame = requestAnimationFrame(() => {
      const key = liveryTextureKey(entry.team, entry.driver)
      const getLivery = () => buildLiveryTexture(entry.team, entry.driver, entry.seat)
      const texture = assets.has(key) ? getLivery() : null
      const car = createCarModel(entry, {
        chassis: entry.team.model.kit,
        detail: 'low',
        liveryTexture: texture,
      })
      this.removeCar()
      this.car = car
      this.scene.add(car.group)
      this.draw()

      if (!texture) {
        void prewarmPlayerLivery(driver, paintId).then(() => {
          if (this.car !== car || carPaintId(this.config.livery, this.config.palette) !== paintId ||
              this.config.driver !== driver) return
          const paint = car.materials.paint
          paint.map = getLivery()
          paint.color.setHex(0xffffff)
          paint.needsUpdate = true
          this.draw()
        })
      }
    })
  }

  private removeCar(): void {
    if (!this.car) return
    this.scene.remove(this.car.group)
    this.car.dispose()
    this.car = undefined
  }

  destroy(): void {
    cancelAnimationFrame(this.frame)
    window.removeEventListener('resize', this.draw)
    this.removeCar()
    this.renderer?.dispose()
    super.destroy()
  }
}
