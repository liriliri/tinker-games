import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { PointerLockControls } from 'three/examples/jsm/controls/PointerLockControls.js'
import { inspector } from './inspector'
import { models, type Model } from './models'
import { reefLights } from '../lib/lights'
import { library } from './library'
import './style.css'

const canvas = document.querySelector<HTMLCanvasElement>('#view')!
const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true })
const camera = new T.PerspectiveCamera(36, 1, 0.01, 500)
const controls = new OrbitControls(camera, canvas)
controls.enableDamping = true
controls.autoRotateSpeed = 1
const scene = new T.Scene()
reefLights(scene)
const stage = new T.Group()
scene.add(stage)

function makeEntry(model: Model) {
  async function create() {
    const instance = await model.create()
    instance.root.rotation.y = model.preview?.yaw ?? 0
    const bounds = new T.Box3().setFromObject(instance.root)
    return {
      ...instance,
      center: bounds.getCenter(new T.Vector3()),
      size: bounds.getSize(new T.Vector3()),
    }
  }
  let users = 0
  let loading: ReturnType<typeof create> | undefined
  const thumbnail = document.createElement('canvas')
  thumbnail.width = 100
  thumbnail.height = 72
  const button = document.createElement('button')
  button.append(thumbnail, model.name)
  return {
    ...model,
    async load() {
      users++
      try {
        const instance = await (loading ??= create())
        button.removeAttribute('title')
        return {
          ...model,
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
const entries = models.map(makeEntry)
type Entry = (typeof entries)[number]
type Loaded = NonNullable<Awaited<ReturnType<Entry['load']>>>
let selected: Loaded | undefined
let requested: Entry
let dirty = true
function invalidate() {
  dirty = true
}
const draw = inspector(scene, invalidate)
controls.addEventListener('change', invalidate)
canvas.addEventListener('webglcontextrestored', invalidate)
const flight = new PointerLockControls(camera, canvas)
const keys = new Set<string>()
const narrow = matchMedia('(max-width:720px)')
const nav = document.querySelector('nav')!
const panel = document.querySelector('aside')!
const button = (id: string) =>
  document.querySelector<HTMLButtonElement>('#' + id)!
const play = button('play'),
  rotate = button('rotate'),
  person = button('person'),
  inspect = button('inspect')
const pressed = (element: HTMLButtonElement, value: boolean) =>
  element.setAttribute('aria-pressed', String(value))
let playing = true
let span = 1
for (const icon of document.querySelectorAll('svg'))
  icon.setAttribute('viewBox', '0 0 24 24')
function layout() {
  nav.hidden = narrow.matches
  if (narrow.matches) closePanel()
}
function closePanel() {
  panel.hidden = true
  pressed(inspect, false)
}
narrow.onchange = layout
layout()
button('library').onclick = () => {
  closePanel()
  nav.hidden = !nav.hidden
}
inspect.onclick = () => {
  if (narrow.matches) nav.hidden = true
  panel.hidden = !panel.hidden
  pressed(inspect, !panel.hidden)
}

function mount(entry: Loaded) {
  stage.clear().add(entry.instance.root)
  stage.position.copy(entry.instance.center).negate()
}
function frame(entry: Loaded, camera: T.PerspectiveCamera) {
  mount(entry)
  camera.position.set(0, 0, fitDistance(entry, camera.aspect))
  if (entry.preview?.elevation)
    camera.position.applyAxisAngle(
      new T.Vector3(1, 0, 0),
      -entry.preview.elevation,
    )
  camera.lookAt(0, 0, 0)
  camera.updateProjectionMatrix()
}
function fitDistance(entry: Loaded, aspect: number) {
  const { size } = entry.instance
  const distance =
    Math.max(size.x / aspect, size.y) /
    (2 * Math.tan(T.MathUtils.degToRad(camera.fov / 2)))
  return distance * 1.35 + size.z / 2
}
function reset() {
  if (!selected) return
  invalidate()
  span = selected.instance.size.length()
  controls.reset()
  frame(selected, camera)
  controls.update()
}
async function select(item: Entry) {
  requested = item
  const entry = await item.load()
  if (!entry) return
  if (requested !== item) return entry.release()
  selected?.release()
  selected?.button.removeAttribute('aria-current')
  selected = entry
  entry.button.setAttribute('aria-current', 'true')
  play.hidden = !entry.instance.update
  document.title = entry.name + ' - Model Viewer'
  if (narrow.matches) nav.hidden = true
  reset()
}
library(nav, entries)
for (const entry of entries) entry.button.onclick = () => select(entry)
function resize() {
  invalidate()
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false)
  const aspect = canvas.clientWidth / canvas.clientHeight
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
function renderThumbnail() {
  const entry = pending.values().next().value
  if (!entry) return
  pending.delete(entry)
  observer.unobserve(entry.button)
  const { thumbnail } = entry
  const { width, height } = thumbnail
  thumbnailCamera.aspect = width / height
  frame(entry, thumbnailCamera)
  const ratio = renderer.getPixelRatio()
  renderer.setViewport(0, 0, width / ratio, height / ratio)
  renderer.render(scene, thumbnailCamera)
  thumbnail
    .getContext('2d')!
    .drawImage(
      canvas,
      0,
      canvas.height - height,
      width,
      height,
      0,
      0,
      width,
      height,
    )
  renderer.setViewport(0, 0, canvas.clientWidth, canvas.clientHeight)
  if (selected) mount(selected)
  else stage.clear()
  entry.release()
}
const byButton = new Map<Element, Entry>(
  entries.map((entry) => [entry.button, entry]),
)
const observer = new IntersectionObserver((changes) => {
  for (const change of changes) {
    if (!change.isIntersecting) continue
    observer.unobserve(change.target)
    const entry = byButton.get(change.target)!
    entry.load().then((loaded) => {
      if (loaded) pending.add(loaded)
    })
  }
})
for (const entry of entries) observer.observe(entry.button)
resize()
select(entries[0])
new ResizeObserver(resize).observe(canvas)

function setRotate(value: boolean) {
  controls.autoRotate = value
  pressed(rotate, value)
  localStorage.setItem('autoRotate', String(value))
}
setRotate(localStorage.getItem('autoRotate') !== 'false')
rotate.onclick = () => setRotate(!controls.autoRotate)
play.onclick = () => {
  playing = !playing
  play.classList.toggle('alternate', !playing)
  play.title = playing ? 'Pause animation' : 'Play animation'
  pressed(play, playing)
}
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
  canvas.classList.toggle('flight', active)
  person.classList.toggle('alternate', active)
  person.title = active
    ? 'Orbit view'
    : 'First person (click view to lock mouse)'
  localStorage.setItem('viewMode', active ? 'firstPerson' : 'orbit')
}
person.onclick = () => setFlight(controls.enabled)
setFlight(localStorage.getItem('viewMode') === 'firstPerson')
canvas.onclick = () => {
  if (narrow.matches) {
    nav.hidden = true
    closePanel()
  }
  if (!controls.enabled) flight.lock()
}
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
button('reset').onclick = reset
button('fullscreen').onclick = () =>
  document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen()
const clock = new T.Clock()
renderer.setAnimationLoop(() => {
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
  if (!dirty && !pending.size) return
  if (pending.size) renderThumbnail()
  draw(renderer, camera)
  dirty = false
})
