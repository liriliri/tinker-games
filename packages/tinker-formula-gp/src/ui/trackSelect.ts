import {
  createRenderer,
  type FormulaRenderer,
} from '../game/rendering/renderer'
import { DIFFICULTIES, RACE_LAPS, STARTING_GRID_OPTIONS } from '../game/rules'
import * as THREE from 'three'
import { t } from 'tinker-share/lib/i18n'
import type { PreparedCircuitLayout } from 'tinker-share/scenes/track/circuitLayout'
import { prepareTrack } from '../game/prepareTrack'
import { TRACKS } from 'tinker-share/scenes/track'
import { WEATHER_LIST } from '../game/rendering/weather'
import type { FrontEndConfig } from '../game/types'
import { boundsOfXZ } from 'tinker-share/lib/bounds'
import {
  MenuPanel,
  renderCounter,
  renderDots,
  renderNavButton,
  renderOption,
  renderScreenHead,
  type MenuActions,
} from './menuPanel'

/** Length, corner count and DRS zones, as the overlay prints them. */
function trackStats(circuit: PreparedCircuitLayout): string {
  return `${(circuit.length / 1000).toFixed(3)} KM · ${circuit.corners.length} ${t('corners')} · ${circuit.drsZones.length} DRS`
}

function buildTrack3D(circuit: PreparedCircuitLayout): THREE.Group {
  const group = new THREE.Group()
  const samples = circuit.samples
  const n = samples.length
  // Decimate slightly so the preview stays super lightweight
  const step = Math.max(1, Math.floor(n / 360))
  const indices: number[] = []
  for (let i = 0; i < n; i += step) indices.push(i)
  const count = indices.length

  // Compute horizontal bounds to normalize the model to ~6 units wide
  const decimated = indices.map((idx) => samples[idx])
  const { minX, maxX, minZ, maxZ } = boundsOfXZ(
    decimated,
    (sample) => sample.position,
  )
  let minY = Infinity
  let maxY = -Infinity
  for (const sample of decimated) {
    if (sample.position.y < minY) minY = sample.position.y
    if (sample.position.y > maxY) maxY = sample.position.y
  }
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  const cz = (minZ + maxZ) / 2
  const span = Math.max(1, maxX - minX, maxZ - minZ)
  const scale = 6.2 / span
  // Slight vertical exaggeration so elevation changes read nicely in miniature
  const yScale = scale * 2.6
  const ribbonHalfW = Math.max(
    0.11,
    Math.min(0.22, circuit.halfWidth * scale * 2.4),
  )
  // Pronounced vertical side wall height for strong 3D depth at eye-level angle
  const wallH = 0.24
  const floorY = (minY - cy) * yScale - wallH - 0.14

  const topPos: number[] = []
  const topIdx: number[] = []
  const edgePos: number[] = []
  const edgeIdx: number[] = []

  const points = decimated.map((s) => ({
    px: (s.position.x - cx) * scale,
    py: (s.position.y - cy) * yScale,
    pz: (s.position.z - cz) * scale,
    rx: s.right.x * ribbonHalfW,
    rz: s.right.z * ribbonHalfW,
  }))

  for (let i = 0; i < count; i++) {
    const { px, py, pz, rx, rz } = points[i]

    topPos.push(px - rx, py, pz - rz, px + rx, py, pz + rz)
    // Deep vertical skirt walls extending down to the base plane
    edgePos.push(
      px - rx,
      py,
      pz - rz,
      px - rx,
      floorY,
      pz - rz,
      px + rx,
      py,
      pz + rz,
      px + rx,
      floorY,
      pz + rz,
    )

    const a = i * 2
    const b = ((i + 1) % count) * 2
    topIdx.push(a, a + 1, b, a + 1, b + 1, b)

    const ea = i * 4
    const eb = ((i + 1) % count) * 4
    edgeIdx.push(
      ea,
      eb,
      ea + 1,
      eb,
      eb + 1,
      ea + 1,
      ea + 2,
      ea + 3,
      eb + 2,
      eb + 2,
      ea + 3,
      eb + 3,
    )
  }

  // Soft dark-slate asphalt ribbon with subtle metallic sheen
  const topGeo = new THREE.BufferGeometry()
  topGeo.setAttribute('position', new THREE.Float32BufferAttribute(topPos, 3))
  topGeo.setIndex(topIdx)
  topGeo.computeVertexNormals()
  const topMat = new THREE.MeshStandardMaterial({
    color: 0x2a3140,
    roughness: 0.45,
    metalness: 0.35,
    emissive: 0x0b1018,
    emissiveIntensity: 0.4,
    side: THREE.DoubleSide,
  })
  group.add(new THREE.Mesh(topGeo, topMat))

  // Vertical side facade wall with subtle translucent slate finish
  const edgeGeo = new THREE.BufferGeometry()
  edgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(edgePos, 3))
  edgeGeo.setIndex(edgeIdx)
  edgeGeo.computeVertexNormals()
  const edgeMat = new THREE.MeshStandardMaterial({
    color: 0x3b4a62,
    roughness: 0.55,
    metalness: 0.3,
    transparent: true,
    opacity: 0.62,
    side: THREE.DoubleSide,
  })
  group.add(new THREE.Mesh(edgeGeo, edgeMat))

  // Crisp left/right white edge traces
  const leftPts: THREE.Vector3[] = []
  const rightPts: THREE.Vector3[] = []
  const linePts: THREE.Vector3[] = []
  for (let i = 0; i < count; i++) {
    const { px, py, pz, rx, rz } = points[i]
    const y = py + 0.012
    leftPts.push(new THREE.Vector3(px - rx, y, pz - rz))
    rightPts.push(new THREE.Vector3(px + rx, y, pz + rz))
    linePts.push(new THREE.Vector3(px, y + 0.006, pz))
  }
  // Close the polylines explicitly because WebGPU has no line-loop topology.
  leftPts.push(leftPts[0])
  rightPts.push(rightPts[0])
  linePts.push(linePts[0])
  const edgeLineMat = new THREE.LineBasicMaterial({
    color: 0xdce6f5,
    transparent: true,
    opacity: 0.85,
  })
  group.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(leftPts),
      edgeLineMat,
    ),
  )
  group.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(rightPts),
      edgeLineMat,
    ),
  )

  // Glowing racing centreline
  const lineGeo = new THREE.BufferGeometry().setFromPoints(linePts)
  const lineMat = new THREE.LineBasicMaterial({
    color: 0xff414d,
    transparent: true,
    opacity: 0.9,
  })
  group.add(new THREE.Line(lineGeo, lineMat))

  // Minimalist start / finish gantry marker
  const s0 = samples[0]
  const sx = (s0.position.x - cx) * scale
  const sy = (s0.position.y - cy) * yScale
  const sz = (s0.position.z - cz) * scale
  const gantry = new THREE.Group()
  gantry.position.set(sx, sy, sz)
  gantry.rotation.y = Math.atan2(s0.tangent.x, s0.tangent.z)

  const barGeo = new THREE.BoxGeometry(ribbonHalfW * 2.4, 0.032, 0.055)
  const barMat = new THREE.MeshStandardMaterial({
    color: 0xff414d,
    emissive: 0xff414d,
    emissiveIntensity: 1.1,
    roughness: 0.25,
  })
  const bar = new THREE.Mesh(barGeo, barMat)
  bar.position.y = 0.22
  gantry.add(bar)

  const postGeo = new THREE.BoxGeometry(0.028, 0.24, 0.028)
  const postMat = new THREE.MeshStandardMaterial({
    color: 0xe8eef6,
    roughness: 0.35,
    metalness: 0.5,
  })
  const postL = new THREE.Mesh(postGeo, postMat)
  postL.position.set(-ribbonHalfW * 1.15, 0.11, 0)
  const postR = new THREE.Mesh(postGeo, postMat)
  postR.position.set(ribbonHalfW * 1.15, 0.11, 0)
  gantry.add(postL, postR)
  group.add(gantry)

  return group
}

function disposeGroup(group: THREE.Group): void {
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
      obj.geometry.dispose()
      const mat = obj.material
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose())
      else mat.dispose()
    }
  })
}

export class TrackSelect extends MenuPanel {
  private readonly canvas: HTMLCanvasElement
  private renderer?: FormulaRenderer
  private destroyed = false
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 40)
  private readonly pivot = new THREE.Group()
  private currentMesh: THREE.Group | null = null
  private frame: number | null = null
  private lastTime = 0
  private readonly reducedMotion = matchMedia(
    '(prefers-reduced-motion: reduce)',
  )
  private currentIndex = 0
  private layoutRequest = 0
  private readonly onResize = () => this.resize()

  constructor(
    container: HTMLElement,
    config: FrontEndConfig,
    actions: MenuActions,
  ) {
    const startIdx = Math.max(
      0,
      TRACKS.findIndex((tr) => tr.id === config.trackId),
    )
    const tr = TRACKS[startIdx]
    const dots = renderDots(
      TRACKS.map((item) => ({ value: item.id, label: t(item.nameKey) })),
      startIdx,
    )

    super(
      container,
      `
      <div class="fs-screen fs-track">
        ${renderScreenHead(t('selectTrack'), t(config.sessionType === 'race' ? 'quickRace' : 'timeTrial'))}
        <div class="fs-stage track-carousel">
          ${renderNavButton('prevTrack', t('prevTrack'), 'prev')}
          <div class="track-stage">
            <div class="track-canvas-wrap">
              <canvas class="track-3d-canvas"></canvas>
            </div>
            <div class="track-overlay">
              <div class="track-counter num">${renderCounter(startIdx, TRACKS.length)}</div>
              <div class="track-title">${t(tr.nameKey)}</div>
              <div class="track-stats">${t('loadingTrackLayout')}</div>
            </div>
          </div>
          ${renderNavButton('nextTrack', t('nextTrack'), 'next')}
        </div>
        <div class="track-dots" data-group="trackId">${dots}</div>
        <section class="fs-controls">
          <div class="fs-control-grid">
            <div class="row"><div class="lab">${t('weather')}</div>
              <div class="opts" data-group="weather">
                ${WEATHER_LIST.map((w) => renderOption(w.id, t(w.labelKey), w.id === config.weather)).join('')}
              </div>
            </div>
            ${
              config.sessionType === 'race'
                ? `<div class="row"><div class="lab">${t('difficulty')}</div>
              <div class="opts" data-group="difficulty">
                ${Object.entries(DIFFICULTIES)
                  .map(([k, d]) =>
                    renderOption(k, t(d.labelKey), k === config.difficulty),
                  )
                  .join('')}
              </div></div>

            <div class="row"><div class="lab">${t('raceDistance')}</div>
              <div class="opts" data-group="laps">
                ${RACE_LAPS.map((n) => renderOption(n, `${n} ${t('laps')}`, n === config.laps)).join('')}
              </div></div>

            <div class="row"><div class="lab">${t('startingGrid')}</div>
              <div class="opts" data-group="gridSlot">
                ${STARTING_GRID_OPTIONS.map(([v, l]) =>
                  renderOption(v, t(l), v === config.gridSlot),
                ).join('')}
              </div></div>`
                : ''
            }
          </div>
        </section>
        <footer class="fs-foot">
          <div class="btn" data-act="cars">${t('back')}</div>
          <div class="spacer"></div>
          <div class="btn go" data-act="start">${t('enterSession')}</div>
        </footer>
      </div>`,
      actions,
    )

    this.currentIndex = startIdx
    this.canvas = this.container.querySelector('.track-3d-canvas')!
    const rendererReady = createRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
    })
    this.camera.position.set(0, 2.35, 8.8)
    this.camera.lookAt(0, -0.35, 0)

    const key = new THREE.DirectionalLight(0xffffff, 2.1)
    key.position.set(4, 8, 5)
    const rim = new THREE.DirectionalLight(0x88b4ff, 0.9)
    rim.position.set(-5, 3, -6)
    const hemi = new THREE.HemisphereLight(0xcfe0ff, 0x161c28, 1.1)
    this.scene.add(this.pivot, key, rim, hemi)

    this.showTrack(startIdx)
    window.addEventListener('resize', this.onResize)
    void rendererReady
      .then((renderer) => {
        if (this.destroyed) {
          renderer.dispose()
          return
        }
        this.renderer = renderer
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
        this.resize()
        this.lastTime = performance.now()
        this.frame = requestAnimationFrame(this.animate)
      })
      .catch((error) => {
        if (!this.destroyed)
          console.warn('[formula] track preview renderer failed', error)
      })
  }

  private readonly animate = (now: number) => {
    this.frame = requestAnimationFrame(this.animate)
    const dt = Math.min((now - this.lastTime) / 1000, 0.1)
    this.lastTime = now
    if (!this.reducedMotion.matches) {
      this.pivot.rotation.y += dt * 0.28
    }
    this.renderer?.render(this.scene, this.camera)
  }

  private resize(): void {
    const w = this.canvas.clientWidth || 640
    const h = this.canvas.clientHeight || 340
    this.camera.aspect = w / h
    const dist = Math.max(1, 1.45 / Math.max(0.75, this.camera.aspect))
    this.camera.position.set(0, 2.35 * dist, 8.8 * dist)
    this.camera.lookAt(0, -0.35, 0)
    this.camera.updateProjectionMatrix()
    this.renderer?.setSize(w, h, false)
    this.renderer?.render(this.scene, this.camera)
  }

  showTrack(index: number): void {
    const n = TRACKS.length
    this.currentIndex = ((index % n) + n) % n
    const tr = TRACKS[this.currentIndex]
    const request = ++this.layoutRequest

    if (this.currentMesh) {
      this.pivot.remove(this.currentMesh)
      disposeGroup(this.currentMesh)
      this.currentMesh = null
    }
    const counter = this.container.querySelector('.track-counter')
    if (counter) {
      counter.textContent = renderCounter(this.currentIndex, n)
    }
    const title = this.container.querySelector('.track-title')
    if (title) title.textContent = t(tr.nameKey)
    const stats = this.container.querySelector('.track-stats')
    if (stats) stats.textContent = t('loadingTrackLayout')
    this.container.querySelectorAll('.track-dot').forEach((el, i) => {
      el.classList.toggle('on', i === this.currentIndex)
    })
    this.renderer?.render(this.scene, this.camera)
    void prepareTrack(tr)
      .then(({ layout }) => {
        if (this.destroyed || request !== this.layoutRequest) return
        this.currentMesh = buildTrack3D(layout)
        this.pivot.add(this.currentMesh)
        this.pivot.rotation.y = 0.35
        if (stats) stats.textContent = trackStats(layout)
        this.renderer?.render(this.scene, this.camera)
      })
      .catch((error) => {
        if (this.destroyed || request !== this.layoutRequest) return
        if (stats) stats.textContent = t('trackPreviewUnavailable')
        console.warn('[formula] track preview layout failed', error)
      })
  }

  get trackIndex(): number {
    return this.currentIndex
  }

  destroy(): void {
    this.destroyed = true
    if (this.frame !== null) cancelAnimationFrame(this.frame)
    this.frame = null
    window.removeEventListener('resize', this.onResize)
    if (this.currentMesh) {
      this.pivot.remove(this.currentMesh)
      disposeGroup(this.currentMesh)
      this.currentMesh = null
    }
    this.renderer?.dispose()
    this.renderer = undefined
    super.destroy()
  }
}
