import {
  createRenderer,
  type FormulaRenderer,
} from '../game/rendering/renderer'
import * as THREE from 'three'
import { materialClearcoatRoughness, materialRoughness, max } from 'three/tsl'
import {
  MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial,
  PMREMGenerator,
  RectAreaLightNode,
  type Node,
} from 'three/webgpu'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { RectAreaLightTexturesLib } from 'three/addons/lights/RectAreaLightTexturesLib.js'
import {
  assets,
  buildLiveryTexture,
  liveryTextureKey,
  rearWingTexture,
  type Team,
  type CarModel,
} from 'tinker-share/models/vehicles/formula1'
import { t } from 'tinker-share/lib/i18n'
import {
  fullGrid,
  modelEntries,
  withLivery,
  type GridEntry,
  type ModelEntry,
} from '../game/car/teams'
import {
  CAR_PALETTE_LABELS,
  CAR_PALETTES,
  carPaintId,
  LIVERY_LABELS,
} from '../game/rules'
import { prewarmPlayerLivery } from '../game/rendering/textures/prewarmTextures'
import type { FrontEndConfig } from '../game/types'
import {
  MenuPanel,
  renderCounter,
  renderDots,
  renderNavButton,
  renderOption,
  renderScreenHead,
  type MenuActions,
} from './menuPanel'

export class CarSelect extends MenuPanel {
  private renderer?: FormulaRenderer
  private studioReflection?: THREE.RenderTarget
  private destroyed = false
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(35, 1, 0.1, 40)
  private readonly canvas: HTMLCanvasElement
  private readonly observer: ResizeObserver
  private readonly reducedMotion = matchMedia(
    '(prefers-reduced-motion: reduce)',
  )
  private readonly grid: GridEntry[]
  private readonly modelEntries: ModelEntry[]
  private readonly carCache = new Map<number, CarModel>()
  private car?: CarModel
  private frame = 0
  private rotFrame = 0
  private lastRender = 0
  private lastW = 0
  private lastH = 0
  private yaw = 1.15

  constructor(
    container: HTMLElement,
    private readonly config: FrontEndConfig,
    actions: MenuActions,
  ) {
    const grid = fullGrid()
    const entries = modelEntries(grid)
    const startIdx = Math.max(
      0,
      entries.findIndex(
        ({ model }) => model === grid[config.driver].team.model,
      ),
    )
    const dots = renderDots(
      entries.map(({ model, driver }) => ({
        value: driver,
        label: model.name,
      })),
      startIdx,
    )
    super(
      container,
      `
      <div class="fs-screen fs-car">
        ${renderScreenHead(t('selectCar'), t(config.sessionType === 'race' ? 'quickRace' : 'timeTrial'))}
        <div class="fs-stage track-carousel">
          ${renderNavButton('prevCar', t('prevCar'), 'prev')}
          <div class="track-stage car-preview">
            <canvas></canvas>
            <div class="track-overlay">
              <div class="track-counter num">${renderCounter(startIdx, entries.length)}</div>
              <div class="track-title">${entries[startIdx].model.name}</div>
            </div>
          </div>
          ${renderNavButton('nextCar', t('nextCar'), 'next')}
        </div>
        <div class="track-dots" data-group="driver">${dots}</div>
        <section class="fs-controls">
          <div class="fs-control-grid">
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
                    (colors
                      ? `<span class="sw" style="background:${colors[0]}"></span>`
                      : '') + t(CAR_PALETTE_LABELS[i]),
                    i === config.palette,
                  ),
                ).join('')}
              </div>
            </div>
          </div>
        </section>
        <footer class="fs-foot">
          <div class="btn" data-act="title">${t('back')}</div>
          <div class="spacer"></div>
          <div class="btn go" data-act="tracks">${t('next')}</div>
        </footer>
      </div>`,
      actions,
    )
    this.grid = grid
    this.modelEntries = entries
    this.canvas = container.querySelector('canvas')!
    const rendererReady = createRenderer({
      canvas: this.canvas,
      alpha: true,
      antialias: true,
    })
    this.camera.position.set(3.9, 2.1, -5.0)
    this.camera.lookAt(0, 0.12, 0)
    RectAreaLightNode.setLTC(RectAreaLightTexturesLib.init())
    const key = new THREE.RectAreaLight(0xfff3e4, 5, 6, 4)
    key.position.set(2, 4, -3)
    key.lookAt(0, 0, 0)
    const fill = new THREE.RectAreaLight(0xd9e5ff, 2, 5, 3)
    fill.position.set(-3, 2.5, 3)
    fill.lookAt(0, 0, 0)
    this.scene.add(
      key,
      fill,
      new THREE.HemisphereLight(0xe5ecff, 0x333842, 1.4),
    )
    this.update()
    this.observer = new ResizeObserver(this.draw)
    this.observer.observe(this.canvas)
    void rendererReady
      .then((renderer) => {
        if (this.destroyed) {
          renderer.dispose()
          return
        }
        this.renderer = renderer
        renderer.toneMapping = THREE.ACESFilmicToneMapping
        const studio = new RoomEnvironment()
        const pmrem = new PMREMGenerator(renderer)
        try {
          this.studioReflection = pmrem.fromScene(studio, 0.08, 0.1, 100, {
            size: 64,
          })
          this.scene.environment = this.studioReflection.texture
          this.scene.environmentIntensity = 0.3
        } catch (error) {
          console.warn('[formula] car preview studio reflections failed', error)
        } finally {
          pmrem.dispose()
          studio.dispose()
        }
        this.update()
        if (!this.reducedMotion.matches) {
          this.lastRender = performance.now()
          this.rotFrame = requestAnimationFrame(this.animate)
        }
      })
      .catch((error) => {
        if (this.destroyed) return
        this.canvas.hidden = true
        console.warn('[formula] car preview renderer failed', error)
      })
  }

  private readonly animate = (now: number) => {
    this.rotFrame = requestAnimationFrame(this.animate)
    const dt = now - this.lastRender
    if (dt < 1000 / 30 - 1) return
    this.lastRender = now
    this.yaw += Math.min(dt / 1000, 0.1) * 0.18
    if (this.car) this.car.group.rotation.y = this.yaw
    this.draw()
  }

  private readonly draw = () => {
    if (!this.renderer) return
    const { clientWidth: width, clientHeight: height } = this.canvas
    if (!width || !height) return
    if (width !== this.lastW || height !== this.lastH) {
      this.lastW = width
      this.lastH = height
      this.camera.aspect = width / height
      this.camera.fov = this.camera.aspect < 1.6 ? 42 : 35
      this.camera.updateProjectionMatrix()
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
      this.renderer.setSize(width, height, false)
    }
    this.renderer.render(this.scene, this.camera)
  }

  update(): void {
    const { driver, livery, palette } = this.config
    const paintId = carPaintId(livery, palette)
    const entry = withLivery(this.grid[driver], paintId)
    const idx = Math.max(
      0,
      this.modelEntries.findIndex(
        ({ model }) => model === this.grid[driver].team.model,
      ),
    )
    const counter = this.container.querySelector('.track-counter')
    if (counter) {
      counter.textContent = renderCounter(idx, this.modelEntries.length)
    }
    const title = this.container.querySelector('.track-title')
    if (title) title.textContent = this.modelEntries[idx].model.name
    this.container.querySelectorAll('.track-dot').forEach((el, i) => {
      el.classList.toggle('on', i === idx)
    })
    if (!this.renderer) return
    cancelAnimationFrame(this.frame)
    this.frame = requestAnimationFrame(() => {
      const key = liveryTextureKey(entry.team, entry.driver)
      const getLivery = () =>
        buildLiveryTexture(entry.team, entry.driver, entry.seat)
      const texture = assets.has(key) ? getLivery() : null

      let car = this.carCache.get(driver)
      if (!car) {
        car = entry.team.model.createCar(entry, 'high', entry.seat, false, {
          liveryTexture: texture,
        })
        this.softenHighlights(car)
        this.carCache.set(driver, car)
        this.scene.add(car.group)
      }

      if (this.car && this.car !== car) {
        this.car.group.visible = false
      }
      this.car = car
      car.group.visible = true
      car.group.rotation.y = this.yaw
      this.applyPaint(car, entry.team, texture)
      this.draw()

      if (!texture) {
        void prewarmPlayerLivery(driver, paintId).then(() => {
          if (
            this.car !== car ||
            carPaintId(this.config.livery, this.config.palette) !== paintId ||
            this.config.driver !== driver
          ) {
            return
          }
          this.applyPaint(car, entry.team, getLivery())
          this.draw()
        })
      }
    })
  }

  private softenHighlights(car: CarModel): void {
    const { carbon, carbonMatte } = car.materials
    // Keep the floor's woven texture visible under the studio softboxes.
    carbonMatte.metalness = 0.25
    carbonMatte.clearcoat = 0.15
    carbonMatte.specularIntensity = 0.55
    carbonMatte.anisotropy = 0.15
    carbon.metalness = 0.35
    carbon.clearcoat = 0.28
    carbon.specularIntensity = 0.65
    carbon.anisotropy = 0.3

    const materials = new Set<THREE.Material>()
    car.group.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return
      const meshMaterials = Array.isArray(object.material)
        ? object.material
        : [object.material]
      for (const material of meshMaterials) materials.add(material)
    })

    for (const material of materials) {
      if (!(material instanceof MeshStandardNodeMaterial)) continue
      // The race probe overrides the scene environment on car materials.
      if (this.studioReflection) material.envNode = null
      const roughnessFloor =
        material === carbonMatte ? 0.68 : material === carbon ? 0.5 : 0.32
      // Three types these scalar material slots as generic nodes.
      const roughness = material.roughnessNode as Node<'float'> | null
      material.roughnessNode = max(
        roughness ?? materialRoughness,
        roughnessFloor,
      )
      if (
        material instanceof MeshPhysicalNodeMaterial &&
        material.useClearcoat
      ) {
        const clearcoatRoughness =
          material.clearcoatRoughnessNode as Node<'float'> | null
        material.clearcoatRoughnessNode = max(
          clearcoatRoughness ?? materialClearcoatRoughness,
          0.3,
        )
      }
    }
  }

  private applyPaint(
    car: CarModel,
    team: Team,
    texture: THREE.Texture | null,
  ): void {
    const { paint, paintSecondary, rearWingPaint, accent } = car.materials
    rearWingPaint.map = rearWingTexture(team)
    if (paint.map !== texture) {
      paint.map = texture
      paint.needsUpdate = true
    }
    if (texture) paint.color.setHex(0xffffff)
    else paint.color.set(team.primary)
    paintSecondary.color.set(team.secondary)
    accent.color.set(team.accent)
  }

  destroy(): void {
    this.destroyed = true
    cancelAnimationFrame(this.frame)
    cancelAnimationFrame(this.rotFrame)
    this.observer.disconnect()
    for (const car of this.carCache.values()) {
      this.scene.remove(car.group)
      car.dispose()
    }
    this.carCache.clear()
    this.car = undefined
    this.scene.environment = null
    this.studioReflection?.dispose()
    this.studioReflection = undefined
    this.renderer?.dispose()
    this.renderer = undefined
    super.destroy()
  }
}
