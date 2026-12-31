import { PMREMGenerator } from 'three/webgpu'
import { createRenderer, type FormulaRenderer } from './rendering/renderer'
import * as THREE from 'three'
import random from 'licia/random'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { fullGrid, randomEntryIndex, withLivery } from './car/teams'
import { prewarmTitleTextures } from './rendering/textures/prewarmTextures'
import { Circuit } from 'tinker-share/scenes/track/circuit'

const LIGHT_PALETTES = [
  ['65 110 249', '255 72 100', '#263858'],
  ['42 222 216', '109 108 255', '#173d49'],
  ['255 171 58', '233 53 147', '#49253b'],
  ['169 113 255', '86 197 255', '#302c57'],
  ['91 225 154', '255 159 75', '#243d39'],
] as const

/** A single display car over a CSS light-trail background. */
export class TitleScene {
  readonly circuit = new Circuit()
  readonly ready: Promise<void>
  private renderer!: FormulaRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(36, 1, 0.1, 40)
  private readonly car = new THREE.Group()
  private readonly reducedMotion = matchMedia(
    '(prefers-reduced-motion: reduce)',
  )
  private frame: number | null = null
  private lastRender = 0
  private carVisible = true

  private readonly animate = (now: number) => {
    this.frame = requestAnimationFrame(this.animate)
    const dt = now - this.lastRender
    if (dt < 1000 / 30 - 1) return
    this.lastRender = now
    this.car.rotation.y += Math.min(dt / 1000, 0.1) * 0.12
    this.renderer.render(this.scene, this.camera)
  }

  private readonly resize = () => {
    const width = this.container.clientWidth || window.innerWidth
    const height = this.container.clientHeight || window.innerHeight
    this.camera.aspect = width / height
    const portrait = width / height < 1
    this.camera.position
      .set(6, 3.15, 7.4)
      .multiplyScalar(Math.max(1, 1.3 / this.camera.aspect))
    this.camera.lookAt(0, 0.32, 0)
    this.camera.setViewOffset(
      width,
      height,
      portrait ? 0 : -width * 0.22,
      portrait ? height * 0.23 : 0,
      width,
      height,
    )
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25))
    this.renderer.setSize(width, height, false)
    this.renderer.render(this.scene, this.camera)
  }

  constructor(
    private readonly container: HTMLElement,
    canvas: HTMLCanvasElement,
  ) {
    const [primary, secondary, glow] =
      LIGHT_PALETTES[random(0, LIGHT_PALETTES.length - 1)]
    container.style.setProperty('--title-light-primary', primary)
    container.style.setProperty('--title-light-secondary', secondary)
    container.style.setProperty('--title-light-glow', glow)

    const driver = randomEntryIndex()
    const livery = random(0, 2)
    const texturesReady = prewarmTitleTextures(driver, livery)

    this.circuit.prepareLayout()
    const rendererReady = createRenderer({
      canvas,
      antialias: true,
      alpha: true,
    })
    this.car.scale.setScalar(1.15)
    this.car.rotation.y = 1.15
    const key = new THREE.DirectionalLight(0xfffaf5, 3.4)
    key.position.set(4, 7, 5)
    const rim = new THREE.DirectionalLight(0xcdd7e5, 3)
    rim.position.set(-4, 2, -3)
    this.scene.add(
      this.car,
      key,
      rim,
      new THREE.HemisphereLight(0xe4e7ec, 0x35363a, 2),
    )
    this.ready = Promise.all([rendererReady, texturesReady]).then(
      ([renderer]) => {
        this.renderer = renderer
        renderer.toneMapping = THREE.ACESFilmicToneMapping
        const studio = new RoomEnvironment()
        const pmrem = new PMREMGenerator(renderer)
        try {
          this.scene.environment = pmrem.fromScene(studio, 0.04).texture
        } finally {
          pmrem.dispose()
          studio.dispose()
        }

        const entry = withLivery(fullGrid()[driver], livery)
        const display = entry.team.model.createCar(
          entry,
          'high',
          entry.seat,
          false,
          { driver: false, carbonWeave: false },
        )
        this.car.add(display.group)
      },
    )
  }

  setCarVisible(visible: boolean): void {
    if (this.carVisible === visible) return
    this.carVisible = visible
    this.car.visible = visible
    this.renderer.domElement.style.display = visible ? '' : 'none'
    if (this.container.hidden) return
    if (visible) {
      this._startLoop()
    } else {
      this._stopLoop()
    }
  }

  setVisible(visible: boolean): void {
    if (visible === !this.container.hidden) return
    this.container.hidden = !visible
    if (visible && this.carVisible) {
      this._startLoop()
    } else {
      this._stopLoop()
    }
  }

  private _startLoop(): void {
    window.addEventListener('resize', this.resize)
    this.resize()
    if (!this.reducedMotion.matches && this.frame === null) {
      this.lastRender = performance.now()
      this.frame = requestAnimationFrame(this.animate)
    }
  }

  private _stopLoop(): void {
    if (this.frame !== null) cancelAnimationFrame(this.frame)
    this.frame = null
    window.removeEventListener('resize', this.resize)
  }
}
