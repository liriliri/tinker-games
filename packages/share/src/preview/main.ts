import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { PointerLockControls } from 'three/examples/jsm/controls/PointerLockControls.js'
import { Inspector } from './inspector'
import { modelParameterPanel } from './modelParameters'
import { models, type ModelOptions } from './models'
import { reefLights } from '../models/environments/reef/lights'
import { shaderPreviews, type PreviewModel } from './shaders'
import type { ShaderPreviewRenderer } from '../shaders/types'
import type { SurfaceKind } from './surfaces'
import { materials, studioEnvironment } from './materials'
import { createThumbnail, Library, type Catalog } from './library'
import { pressed, PreviewUI } from './previewUI'
import { classifyMaterials, isNodeRenderer, supportsWebGPU } from './renderer'
import { createSurfaces } from './surfaces'
import { trackScenes } from './scenes'
import './style.css'

const params = new URLSearchParams(location.search)
function flag(key: string) {
  const value = params.get(key)
  if (value === 'true' || value === '1') return true
  if (value === 'false' || value === '0') return false
}
function numeric(key: string) {
  const value = params.get(key)?.trim()
  if (value && Number.isFinite(Number(value))) return Number(value)
}
const clean = flag('clean') ?? false
let rotateOverride = flag('rotate')
const yaw = numeric('yaw')
const elevation = numeric('elevation')
const zoom = numeric('zoom') ?? 1
const time = numeric('time')
const ui = new PreviewUI(document.getElementById('preview')!, clean)
let dirty = true
function invalidate() {
  dirty = true
}
// Two renderers share the viewer: WebGLRenderer draws everything that is not
// TSL, and WebGPURenderer draws the TSL previews on the backend they pick.
const gpu = await supportsWebGPU()
const surfaces = createSurfaces(ui.views, invalidate)
const webglSurface = await surfaces.get('webgl')
if (isNodeRenderer(webglSurface.renderer))
  throw new Error('Expected WebGLRenderer')
const environment = studioEnvironment(webglSurface.renderer)

type Choice = { catalog: Catalog; id: string }
function choiceKey(item: Choice) {
  return `renderer:${item.catalog}:${item.id}`
}
const rendererLabels = {
  webgpu: 'TSL · WebGPU',
  webgl: 'TSL · WebGL 2',
  glsl: 'GLSL · WebGL 2',
}
function availableRenderers(renderers: readonly ShaderPreviewRenderer[]) {
  return renderers.filter((renderer) => renderer !== 'webgpu' || gpu)
}

function choiceFor(item: Choice, renderers: ShaderPreviewRenderer[]) {
  const stored = localStorage.getItem(choiceKey(item))
  const renderer = renderers.find((mode) => mode === stored) ?? renderers[0]
  if (!renderer) throw new Error(`No supported preview renderer for ${item.id}`)
  return renderer
}

const rendererSurfaces: Record<ShaderPreviewRenderer, SurfaceKind> = {
  glsl: 'webgl',
  webgl: 'webgl2',
  webgpu: 'webgpu',
}

const camera = new T.PerspectiveCamera(36, 1, 0.01, 500)
const controls = new OrbitControls(camera, ui.views)
controls.enableDamping = true
controls.autoRotateSpeed = 1
const scene = new T.Scene()
const modelLights = new T.Group()
reefLights(modelLights)
scene.add(modelLights)
const softbox = new T.DirectionalLight(0xffffff, 1.65)
softbox.position.set(-4, 5, 3)
scene.add(softbox)
const stage = new T.Group()
scene.add(stage)

function makeEntry(model: PreviewModel, catalog: Catalog) {
  async function create(options?: ModelOptions) {
    const declared = await model.loadRenderers?.()
    const item = { catalog, id: model.id }
    const requested = declared
      ? choiceFor(item, availableRenderers(declared))
      : undefined
    const instance = await model.create(options, requested)
    const { root } = instance
    let surface
    let renderers
    let renderer
    try {
      const needs = instance.needs ?? classifyMaterials(root)
      renderers = availableRenderers(
        declared ?? (needs === 'webgl' ? ['glsl'] : ['webgpu', 'webgl']),
      )
      renderer = choiceFor(item, renderers)
      surface = await surfaces.get(rendererSurfaces[renderer])
    } catch (error) {
      instance.dispose()
      throw error
    }
    // Morph bounds include the full tail bend. Measure the initial pose once
    // in model space so neither swimming nor preview yaw shifts the pivot.
    const fish = model.group === 'Fish'
    const bounds = new T.Box3()
    if (fish) bounds.setFromObject(root, true)
    root.rotation.y = model.preview?.yaw ?? 0
    if (fish)
      bounds.applyMatrix4(new T.Matrix4().makeRotationY(root.rotation.y))
    else if (instance.bounds) bounds.copy(instance.bounds)
    else bounds.setFromObject(root)
    return {
      ...instance,
      surface,
      renderers,
      renderer,
      center: bounds.getCenter(new T.Vector3()),
      size: bounds.getSize(new T.Vector3()),
    }
  }
  let users = 0
  let loading: ReturnType<typeof create> | undefined
  const { button, thumbnail } = createThumbnail(model.name)
  return {
    ...model,
    catalog,
    create,
    async load() {
      users++
      try {
        const instance = await (loading ??= create())
        button.removeAttribute('title')
        return {
          ...model,
          catalog,
          thumbnail,
          button,
          instance,
          release() {
            if (--users === 0) {
              instance.dispose()
              loading = undefined
            }
          },
        }
      } catch (error) {
        users--
        loading = undefined
        button.title = 'Failed to load. Click to retry.'
        console.error(error)
      }
    },
    thumbnail,
    button,
  }
}
const entries = [
  ...models.map((m) => makeEntry(m, 'Models')),
  ...materials(environment).map((m) => makeEntry(m, 'Materials')),
  ...trackScenes.map((m) => makeEntry(m, 'Scenes')),
  ...shaderPreviews(environment).map((m) => makeEntry(m, 'Shaders')),
]
type Entry = (typeof entries)[number]
type Loaded = NonNullable<Awaited<ReturnType<Entry['load']>>>
function selectionHash(item: Entry) {
  return `#${item.catalog.toLowerCase()}/${encodeURIComponent(item.id)}`
}
let selected: Loaded | undefined
let requested: Entry
const inspector = new Inspector(ui.inspector, scene, invalidate)
let parameterPanel: ReturnType<typeof modelParameterPanel>
let parameterRevision = 0
let lastOptions: ModelOptions | undefined
controls.addEventListener('change', invalidate)
const flight = new PointerLockControls(camera, ui.views)
const keys = new Set<string>()
const play = ui.button('play')
const rotate = ui.button('rotate')
const person = ui.button('person')
const original = ui.button('original')
ui.listen('click', '#original', () => {
  pressed(original, original.getAttribute('aria-pressed') !== 'true')
  invalidate()
})
let playing = flag('play') ?? (time === undefined || time < 0)
let span = 1

function mount(entry: Loaded) {
  const world = entry.catalog === 'Scenes'
  const sample = !world && entry.catalog !== 'Models' && !entry.instance.render
  modelLights.visible = !sample && !world
  softbox.visible = sample
  stage.clear().add(entry.instance.root)
  stage.position.copy(entry.instance.center).negate()
}
function frame(entry: Loaded, camera: T.PerspectiveCamera) {
  mount(entry)
  // URL overrides apply only to the main camera, never the library thumbnails.
  const main = camera !== thumbnailCamera
  const angle =
    main && yaw !== undefined
      ? (entry.preview?.yaw ?? 0) - T.MathUtils.degToRad(yaw)
      : 0
  const tilt =
    main && elevation !== undefined
      ? T.MathUtils.degToRad(T.MathUtils.clamp(elevation, -90, 90))
      : (entry.preview?.elevation ?? 0)
  const distance = fitDistance(entry, camera.aspect)
  camera.position.setFromSphericalCoords(
    main && zoom > 0 ? distance / zoom : distance,
    Math.PI / 2 - tilt,
    angle,
  )
  camera.lookAt(0, 0, 0)
  camera.updateProjectionMatrix()
}
function fitDistance(entry: Loaded, aspect: number) {
  const { size } = entry.instance
  const distance =
    Math.max(size.x / aspect, size.y) /
    (2 * Math.tan(T.MathUtils.degToRad(camera.fov / 2)))
  if (entry.catalog === 'Shaders' && !entry.instance.render) {
    // Horizontal tiles need room for the nearest corner as the camera orbits.
    if (size.y < size.z * 0.1) return Math.max(size.x / aspect, size.z) * 2.48
    return distance * 1.43
  }
  if (entry.catalog === 'Scenes') {
    const halfFov = T.MathUtils.degToRad(camera.fov / 2)
    const horizontal = Math.atan(Math.tan(halfFov) * aspect)
    return size.length() / (2 * Math.sin(Math.min(halfFov, horizontal)))
  }
  if (entry.catalog === 'Materials') return distance * 1.43
  return distance * 1.35 + size.z / 2
}
function reset() {
  if (!selected) return
  invalidate()
  span = selected.instance.size.length()
  controls.reset()
  const world = selected.catalog === 'Scenes'
  controls.minDistance = world ? 2 : 0
  controls.maxDistance = world ? span * 8 : Infinity
  frame(selected, camera)
  controls.update()
}
const countFormat = new Intl.NumberFormat()
function updateModelStats(entry: Loaded) {
  ui.modelStats.hidden =
    clean || (entry.catalog !== 'Models' && entry.catalog !== 'Scenes')
  if (ui.modelStats.hidden) return

  let vertices = 0
  let triangles = 0
  entry.instance.root.traverseVisible((node) => {
    if (!(node instanceof T.Mesh)) return
    const { geometry } = node
    const positions = geometry.getAttribute('position')
    if (!positions) return
    const copies = node instanceof T.InstancedMesh ? node.count : 1
    vertices += positions.count * copies
    const elementCount = geometry.index?.count ?? positions.count
    const { start, count } = geometry.drawRange
    triangles +=
      Math.floor(Math.max(0, Math.min(count, elementCount - start)) / 3) *
      copies
  })
  ui.modelStats.value = `${countFormat.format(triangles)} triangles · ${countFormat.format(vertices)} vertices`
}

/** TSL previews get a renderer picker; everything else stays on WebGL. */
function buildPanel(item: Entry, entry: Loaded) {
  parameterPanel?.destroy()
  const { renderers, renderer } = entry.instance
  const pick = renderers.length > 1
  parameterPanel =
    !clean && (entry.instance.parameters || pick)
      ? modelParameterPanel(
          ui.parameterHost,
          entry.instance.parameters,
          (options) => {
            lastOptions = options
            if (!entry.instance.applyParameters) {
              void recreate(item, options)
              return
            }
            entry.instance.applyParameters(options)
            updateModelStats(entry)
            invalidate()
          },
          entry.catalog === 'Shaders'
            ? 'Shader parameters'
            : 'Model parameters',
          pick
            ? {
                value: rendererLabels[renderer],
                options: renderers.map((mode) => rendererLabels[mode]),
                apply: (value) => {
                  const choice = renderers.find(
                    (mode) => rendererLabels[mode] === value,
                  )
                  if (!choice) return
                  localStorage.setItem(choiceKey(item), choice)
                  void recreate(item, lastOptions)
                },
              }
            : undefined,
          lastOptions,
        )
      : undefined
  ui.parameterHost.hidden = !parameterPanel
}

/** Rebuild the selected preview, for a parameter set or another renderer. */
async function recreate(item: Entry, options?: ModelOptions) {
  const previous = selected
  if (!previous || requested !== item || previous.button !== item.button) return
  const revision = ++parameterRevision
  try {
    const instance = await item.create(options)
    if (
      revision !== parameterRevision ||
      selected !== previous ||
      requested !== item
    ) {
      instance.dispose()
      return
    }
    if (options) instance.applyParameters?.(options)
    const animation = Object.values(previous.instance.animations)[0]
    if (animation) instance.update?.(animation.time)
    selected = { ...previous, instance, release: () => instance.dispose() }
    span = instance.size.length()
    surfaces.show(instance.surface)
    mount(selected)
    updateModelStats(selected)
    previous.release()
    buildPanel(item, selected)
    invalidate()
  } catch (error) {
    console.error('Failed to rebuild the preview', error)
  }
}

let sceneLoad: ReturnType<Entry['load']> | undefined
let selectionRevision = 0

async function select(item: Entry) {
  if (selected?.button === item.button && requested === item) return
  const revision = ++selectionRevision
  requested = item
  const world = item.catalog === 'Scenes'
  if (world) ui.sceneStatus.textContent = `Loading ${item.name}…`
  ui.sceneStatus.hidden = !world
  if (world && sceneLoad) await sceneLoad
  if (revision !== selectionRevision) return
  if (world && selected?.catalog === 'Scenes') {
    flight.unlock()
    stage.clear()
    selected.release()
    selected.button.removeAttribute('aria-current')
    selected = undefined
    invalidate()
  }
  const pendingLoad = item.load()
  if (world) sceneLoad = pendingLoad
  const entry = await pendingLoad
  if (sceneLoad === pendingLoad) sceneLoad = undefined
  if (revision !== selectionRevision) return entry?.release()
  if (world) {
    ui.sceneStatus.hidden = !!entry
    if (!entry)
      ui.sceneStatus.textContent = `Could not load ${item.name}. Select it to retry.`
  }
  if (!entry) return
  selected?.release()
  selected?.button.removeAttribute('aria-current')
  selected = entry
  lastOptions = undefined
  parameterRevision++
  surfaces.show(entry.instance.surface)
  buildPanel(item, entry)
  updateModelStats(entry)
  // Keep atlases, decals and masks facing forward by default.
  const flat =
    entry.instance.size.z === 0 &&
    (entry.catalog === 'Materials' ||
      entry.id === 'volumetric-clouds' ||
      entry.id === 'mountain-ring')
  if (world) setFlight(false)
  setRotate(
    controls.enabled &&
      (rotateOverride ??
        (!world && !flat && localStorage.getItem('autoRotate') !== 'false')),
  )
  if (
    time !== undefined &&
    time > 0 &&
    Object.values(entry.instance.animations).every((state) => state.time === 0)
  )
    entry.instance.update?.(time)
  entry.button.setAttribute('aria-current', 'true')
  play.hidden = !entry.instance.update
  original.hidden = !entry.instance.render
  pressed(original, false)
  document.title = entry.name + ' - ' + entry.catalog.slice(0, -1) + ' Viewer'
  ui.hideLibraryOnNarrowScreen()
  reset()
}

function resize() {
  invalidate()
  const surface = surfaces.current
  if (!surface) return
  surfaces.resize(surface)
  const aspect = surface.canvas.clientWidth / surface.canvas.clientHeight
  if (selected && controls.enabled) {
    const scale =
      fitDistance(selected, aspect) / fitDistance(selected, camera.aspect)
    camera.position
      .sub(controls.target)
      .multiplyScalar(scale)
      .add(controls.target)
  }
  camera.aspect = aspect
  camera.updateProjectionMatrix()
}
// Draw one visible thumbnail per frame without resizing the viewer or moving its camera.
const thumbnailCamera = camera.clone()
const pending = new Set<Loaded>()
function render(entry: Loaded, view: T.PerspectiveCamera) {
  const { surface } = entry.instance
  // Preserve depth precision on distant models without clipping close inspections.
  const clearance = view.position.length() - entry.instance.size.length() / 2
  const near =
    entry.catalog === 'Scenes'
      ? T.MathUtils.clamp(
          view.position.distanceTo(controls.target) * 0.001,
          0.1,
          10,
        )
      : entry.catalog === 'Models'
        ? T.MathUtils.clamp(clearance * 0.01, 0.01, 1)
        : 0.01
  const far = entry.catalog === 'Scenes' ? Math.max(20000, span * 10) : 500
  if (view.near !== near || view.far !== far) {
    view.near = near
    view.far = far
    view.updateProjectionMatrix()
  }
  entry.instance.prepare?.(surface.renderer)
  const paint = () =>
    view === thumbnailCamera
      ? surface.renderer.render(scene, view)
      : inspector.draw(surface.renderer, view)
  const bypass =
    view !== thumbnailCamera && original.getAttribute('aria-pressed') === 'true'
  if (entry.instance.render && !bypass)
    entry.instance.render(surface.renderer, paint)
  else paint()
}
function renderThumbnail() {
  const entry = pending.values().next().value
  if (!entry) return
  pending.delete(entry)
  observer.unobserve(entry.button)
  const { thumbnail } = entry
  const { width, height } = thumbnail
  const { surface } = entry.instance
  // A thumbnail draws on the canvas of its own renderer, then the viewer goes back.
  surfaces.show(surface)
  thumbnailCamera.aspect = width / height
  frame(entry, thumbnailCamera)
  const ratio = surface.renderer.getPixelRatio()
  surface.renderer.setViewport(0, 0, width / ratio, height / ratio)
  render(entry, thumbnailCamera)
  // WebGL viewports start at the bottom left, WebGPURenderer's at the top.
  const sourceY = isNodeRenderer(surface.renderer)
    ? 0
    : surface.canvas.height - height
  thumbnail
    .getContext('2d')!
    .drawImage(surface.canvas, 0, sourceY, width, height, 0, 0, width, height)
  surface.renderer.setViewport(
    0,
    0,
    surface.canvas.clientWidth,
    surface.canvas.clientHeight,
  )
  if (selected) {
    surfaces.show(selected.instance.surface)
    mount(selected)
  } else stage.clear()
  entry.release()
}
const byButton = new Map<Element, Entry>(
  entries.map((entry) => [entry.button, entry]),
)
// Leave room in the worker queue for an asset the user selects.
const queued = new Set<Entry>()
let bakingThumbnail = false
async function loadThumbnail(item: Entry) {
  const loaded = await item.load()
  if (!loaded) return
  if (item.button.getClientRects().length) pending.add(loaded)
  else {
    loaded.release()
    observer.observe(item.button)
  }
}
function bakeNext() {
  const item = queued.values().next().value
  if (!item) return
  queued.delete(item)
  if (!item.button.getClientRects().length) {
    observer.observe(item.button)
    return
  }
  bakingThumbnail = true
  void loadThumbnail(item).finally(() => {
    bakingThumbnail = false
  })
}
const observer = new IntersectionObserver((changes) => {
  for (const change of changes) {
    if (!change.isIntersecting) continue
    observer.unobserve(change.target)
    const entry = byButton.get(change.target)!
    if (entry.catalog !== 'Models') {
      queued.add(entry)
      continue
    }
    void loadThumbnail(entry)
  }
})
for (const entry of entries) {
  const track =
    entry.catalog === 'Scenes' && trackScenes.find(({ id }) => id === entry.id)
  if (track) track.drawThumbnail(entry.thumbnail)
  else observer.observe(entry.button)
}
resize()
const catalog: Catalog = params.has('shader')
  ? 'Shaders'
  : params.has('material')
    ? 'Materials'
    : params.has('scene')
      ? 'Scenes'
      : 'Models'
const query = params
  .get(catalog.slice(0, -1).toLowerCase())
  ?.trim()
  .toLowerCase()
const candidates = entries.filter((item) => item.catalog === catalog)
const restored = entries.find((item) => selectionHash(item) === location.hash)
const first =
  restored ??
  candidates.find(
    (item) => item.id === query || item.name.toLowerCase() === query,
  ) ??
  candidates[0]
new Library(ui.library, entries, first, (item) => {
  const hash = selectionHash(item)
  if (location.hash !== hash) history.replaceState(history.state, '', hash)
  void select(item)
})
select(first)
new ResizeObserver(resize).observe(ui.views)

function setRotate(value: boolean) {
  controls.autoRotate = value
  pressed(rotate, value)
}
ui.listen('click', '#rotate', () => {
  rotateOverride = !controls.autoRotate
  setRotate(rotateOverride)
  localStorage.setItem('autoRotate', String(controls.autoRotate))
})
function setPlaying(value: boolean) {
  playing = value
  play.classList.toggle('alternate', !playing)
  play.title = playing ? 'Pause animation' : 'Play animation'
  pressed(play, playing)
}
setPlaying(playing)
ui.listen('click', '#play', () => setPlaying(!playing))
function setFlight(active: boolean) {
  if (active) setRotate(false)
  else if (!controls.enabled) {
    flight.unlock()
    camera
      .getWorldDirection(controls.target)
      .multiplyScalar(camera.position.length() || span)
      .add(camera.position)
  }
  controls.enabled = !active
  rotate.disabled = active
  ui.views.classList.toggle('flight', active)
  person.classList.toggle('alternate', active)
  person.title = active
    ? 'Orbit view'
    : 'First person (click view to lock mouse)'
}
ui.listen('click', '#person', () => {
  const active = controls.enabled
  setFlight(active)
  localStorage.setItem('viewMode', active ? 'firstPerson' : 'orbit')
  if (active) {
    rotateOverride = false
    localStorage.setItem('autoRotate', 'false')
  }
})
const useOrbit =
  clean ||
  rotateOverride !== undefined ||
  yaw !== undefined ||
  elevation !== undefined ||
  zoom !== 1
setFlight(!useOrbit && localStorage.getItem('viewMode') === 'firstPerson')
ui.listen('click', '#views', () => {
  if (!controls.enabled) flight.lock()
})
window.onkeydown = (e) => {
  if (!(e.target instanceof HTMLInputElement)) keys.add(e.code)
}
window.onkeyup = (e) => keys.delete(e.code)
window.onblur = () => keys.clear()
flight.addEventListener('unlock', () => keys.clear())
function move(dt: number) {
  const held = (a: string, b: string) => Number(keys.has(a) || keys.has(b))
  const distance = span * dt * 0.14
  flight.moveRight(
    (held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft')) * distance,
  )
  camera.translateZ(
    (held('KeyS', 'ArrowDown') - held('KeyW', 'ArrowUp')) * distance,
  )
}
ui.listen('click', '#reset', reset)
ui.listen('click', '#fullscreen', () =>
  document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen(),
)
const clock = new T.Clock()
function tick() {
  requestAnimationFrame(tick)
  const dt = Math.min(clock.getDelta(), 0.05)
  if (playing && selected?.instance.update) {
    selected.instance.update(dt)
    invalidate()
  }
  if (controls.enabled) controls.update(dt)
  else if (flight.isLocked) {
    move(dt)
    invalidate()
  }
  if (queued.size && !pending.size && !bakingThumbnail) bakeNext()
  if (!dirty && !pending.size) return
  if (pending.size) renderThumbnail()
  if (selected) render(selected, camera)
  dirty = false
}
requestAnimationFrame(tick)
