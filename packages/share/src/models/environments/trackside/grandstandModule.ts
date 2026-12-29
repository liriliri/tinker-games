import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { assets } from '../../../lib/models/assets'
import { drawCanvasTexture } from '../../../lib/textures/canvas'
import { makeRng } from '../../../lib/textures/noise'
import models from './models'
import { createInstance, defineModel } from '../../defineModel'

export const GRANDSTAND_WIDTH = 30
export const STAND_ROWS = 20
export const STAND_TREAD = 0.92
const rise = 0.48
const split = 10
const steel = 0x465565
const trim = 0xcbd4db
const roofY = 18
export const STAND_BANNER_Y = roofY + 0.95
const aisles = [-7.5, 7.5]

export function standRowY(row: number) {
  return 2.2 + row * rise + (row >= split ? 3 : 0)
}

// The bottom strip stays white for vertex-coloured steel and concrete.
const atlasRows = STAND_ROWS + 1
function seatTexture() {
  return drawCanvasTexture(
    'env/standSeats',
    1536,
    atlasRows * 32,
    (ctx, w, h) => {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, w, h)
      const random = makeRng(746)
      const colours = [
        '#f7fafb',
        '#e6eaef',
        '#fcf8e8',
        '#eff4fc',
        '#426bb0',
        '#224984',
        '#008b84',
        '#e04a39',
        '#ffb630',
      ]
      for (let row = 0; row < STAND_ROWS; row++) {
        const y = row * 32
        ctx.fillStyle = '#384454'
        ctx.fillRect(0, y, w, 32)
        for (let seat = 0; seat < 48; seat++) {
          const x = seat * 32
          const shade = ctx.createLinearGradient(0, y, 0, y + 32)
          const colour = colours[Math.floor(random() * colours.length)]
          shade.addColorStop(0, '#ffffff')
          shade.addColorStop(0.13, colour)
          shade.addColorStop(0.8, colour)
          shade.addColorStop(1, '#273447')
          ctx.fillStyle = shade
          ctx.beginPath()
          ctx.roundRect(x + 1, y + 1, 30, 30, 6)
          ctx.fill()
          ctx.fillStyle = 'rgba(0,0,0,.24)'
          ctx.fillRect(x + 4, y + 22, 24, 2)
        }
      }
    },
    { wrapT: THREE.ClampToEdgeWrapping },
  )
}

function addTier(k: Kit, first: number, compact: boolean) {
  const rows = STAND_ROWS / 2
  const depth = rows * STAND_TREAD
  const height = rows * rise
  const front = -0.65 - first * STAND_TREAD + STAND_TREAD / 2
  const y = standRowY(first)
  const angle = Math.atan2(height, depth)
  const length = Math.hypot(height, depth)
  const centreZ = front - depth / 2
  const centreY = y + height / 2
  // A continuous sloping slab carries the steps and closes the underside.
  k.box(29.96, 0.55, length, {
    y: centreY - 0.49,
    z: centreZ,
    rx: angle,
    colour: 0x82909d,
  })
  const bands = compact ? 1 : rows
  for (let i = 0; i < bands; i++) {
    const row = first + i
    const z = -0.65 - row * STAND_TREAD
    const base = standRowY(row)
    if (!compact) {
      k.box(29.94, 0.55, STAND_TREAD, { y: base - 0.035, z, colour: 0xa8b1ba })
      for (const x of aisles) {
        k.box(2.04, 0.24, 0.46, {
          x,
          y: base + 0.36,
          z: z - 0.23,
          colour: trim,
        })
      }
    }
    for (const [x, width, seats] of [
      [-11.65, 6.16, 12],
      [0, 12.8, 24],
      [11.65, 6.16, 12],
    ]) {
      const start = x < 0 ? 0 : x === 0 ? 12 : 36
      const plane = new THREE.PlaneGeometry(width, compact ? length : 0.61)
      k.add(plane, {
        x,
        y: compact ? centreY + 0.42 : base + 0.53,
        z: compact ? centreZ : z - 0.32,
        rx: compact ? angle - Math.PI / 2 : -0.18,
        uv: [seats / 48, (compact ? rows : 1) / atlasRows],
        uvo: [
          start / 48,
          (STAND_ROWS - row - (compact ? rows : 1) + 1) / atlasRows,
        ],
        colour: first === 0 ? 0xedeff4 : 0xb1bdcb,
        dispose: true,
      })
      if (!compact)
        k.box(width, 0.105, 0.46, {
          x,
          y: base + 0.31,
          z: z - 0.1,
          colour: 0x344c68,
        })
    }
  }
  for (const x of aisles) {
    k.box(0.065, 0.07, length, {
      x,
      y: centreY + 1.04,
      z: centreZ,
      rx: angle,
      colour: trim,
    })
    for (let i = 0; i <= rows; i += compact ? 10 : 2) {
      k.box(0.06, 1, 0.06, {
        x,
        y: y + i * rise + 0.55,
        z: front - i * STAND_TREAD,
        colour: steel,
      })
    }
  }
}

function addCanopy(k: Kit, compact: boolean) {
  const back = -21.9
  const front = 1.1
  const depth = front - back
  const z = (front + back) / 2
  k.box(30, 0.32, depth, { y: roofY, z, colour: 0x9eaab5 })
  k.box(29.98, 1.6, 0.48, { y: STAND_BANNER_Y, z: front, colour: 0xbec9d0 })
  k.box(29.96, 0.16, 0.58, { y: 18.08, z: front, colour: steel })
  k.box(29.98, 0.09, 0.55, { y: 19.78, z: front, colour: trim })
  for (const x of [-14.5, -5, 5, 14.5]) {
    k.box(0.44, 17.5, 0.48, { x, y: 8.75, z: -20.2, colour: steel })
    k.box(0.32, 0.55, depth, { x, y: 17.56, z, colour: steel })
    if (compact) continue
    k.box(0.46, 0.08, depth, { x, y: 17.27, z, colour: 0x83919e })
    k.box(0.23, 0.25, Math.hypot(4, 1.72), {
      x,
      y: 16.43,
      z: -18.2,
      rx: -Math.atan2(1.72, 4),
      colour: steel,
    })
    for (const lightZ of [-1, -8, -15]) {
      k.box(1.28, 0.16, 0.5, { x, y: 17.16, z: lightZ, colour: steel })
      for (const offset of [-0.34, 0.34])
        k.box(0.54, 0.07, 0.42, {
          x: x + offset,
          y: 17.06,
          z: lightZ,
          colour: 0xfff2cd,
        })
    }
  }
  if (!compact)
    for (let i = 0; i < 12; i++)
      k.box(29.96, 0.15, 0.14, {
        y: 17.77,
        z: front - 0.6 - i * 1.95,
        colour: 0x687685,
      })
}

export function grandstandModuleGeometry(
  detail: 'high' | 'low' = 'high',
): THREE.BufferGeometry {
  const compact = detail === 'low'
  const k = new Kit(0)
  addTier(k, 0, compact)
  addTier(k, split, compact)
  addCanopy(k, compact)
  // Trackside boards attach to the front parapet and canopy fascia.
  k.box(30, 2.2, 0.7, { y: 1.1, colour: 0x8694a1 })
  k.box(30, 1.05, 0.26, { y: 2.72, z: 0.28, colour: trim })
  k.box(30, 0.09, 0.35, { y: 3.28, z: 0.28, colour: steel })
  for (const x of [-10, 0, 10]) {
    k.box(4.8, 2.08, 0.14, { x, y: 1.04, z: 0.4, colour: 0x192938 })
    for (const side of [-1, 1]) {
      k.box(0.38, 2.18, 0.35, {
        x: x + side * 2.47,
        y: 1.09,
        z: 0.47,
        colour: trim,
      })
      if (!compact) {
        k.box(1.98, 1.37, 0.08, {
          x: x + side * 1.11,
          y: 1.15,
          z: 0.49,
          colour: 0x344e61,
        })
        k.box(1.8, 0.05, 0.12, {
          x: x + side * 1.11,
          y: 1.97,
          z: 0.54,
          colour: 0xffedce,
        })
      }
    }
  }
  k.box(29.96, 0.13, 0.44, { y: 2.13, z: 0.44, colour: steel })
  if (!compact) {
    k.box(29.98, 0.055, 0.06, { y: 3.65, z: 0.24, colour: steel })
    for (let i = -9; i <= 9; i++)
      k.box(0.055, 0.36, 0.055, {
        x: i * 1.64,
        y: 3.47,
        z: 0.24,
        colour: steel,
      })
  }
  // Hospitality gallery between the tiers.
  // Terminate the gallery and its trim inside the rear wall.
  const wallZ = -18.92
  const galleryBack = wallZ + 0.1
  for (const [width, height, y, front, colour] of [
    [29.96, 2.88, 8.22, -9.6, 0x223746],
    [29.98, 0.55, 9.54, -9, trim],
    [29.98, 0.26, 6.94, -9.1, steel],
  ]) {
    k.box(width, height, front - galleryBack, {
      y,
      z: (front + galleryBack) / 2,
      colour,
    })
  }
  for (let i = 0; i < 6; i++) {
    const x = (i - 2.5) * 5
    k.box(4.76, 2.12, 0.12, { x, y: 8.16, z: -9.55, colour: 0x305c71 })
    if (!compact) {
      k.box(4.74, 0.44, 0.05, { x, y: 8.91, z: -9.47, colour: 0x598096 })
      k.box(0.1, 2.16, 0.18, { x, y: 8.16, z: -9.42, colour: steel })
      k.box(1.82, 0.055, 0.14, { x, y: 9.21, z: -9.26, colour: 0xffefcd })
    }
  }
  for (let i = 0; i <= 6; i++)
    k.box(0.31, 9.26, 0.55, {
      x: (i - 3) * 4.94,
      y: 4.63,
      z: -9.5,
      colour: 0x8996a1,
    })
  k.box(30, 0.46, 3.15, { y: 14.33, z: -20.14, colour: trim })
  k.box(30, 14.1, 0.48, { y: 7.05, z: wallZ, colour: 0x627382 })
  for (const x of [-12, -6, 0, 6, 12]) {
    k.box(0.48, 14.12, 0.62, { x, y: 7.06, z: -18.97, colour: steel })
    k.box(0.42, 6.34, 0.44, { x, y: 3.17, z: -8.9, colour: steel })
  }
  for (const [y, z] of [
    [10.67, -9.07],
    [15.56, -21.58],
  ]) {
    k.box(29.98, 0.075, 0.08, { y, z, colour: steel })
    for (let i = 0; i <= 12; i++)
      k.box(0.065, 1, 0.065, {
        x: (i - 6) * 2.48,
        y: y - 0.5,
        z,
        colour: steel,
      })
  }
  return k.build()
}

export function grandstandMaterial() {
  const material = new THREE.MeshStandardMaterial({
    map: assets.texture('env/standSeats', seatTexture),
    vertexColors: true,
    roughness: 0.74,
    metalness: 0.08,
  })
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      'totalEmissiveRadiance = diffuseColor.rgb * vec3(0.38, 0.384, 0.401) + vec3(0.012);',
    )
  }
  material.customProgramCacheKey = () => 'apex-stand-bounce'
  return material
}

export const grandstandModule = defineModel({
  ...models.grandstandModule,
  parameters: {
    detail: {
      label: 'Detail',
      initial: 'High',
      choices: { High: 'high', Low: 'low' },
    },
    modules: { label: 'Modules', initial: 3, min: 1, max: 10, step: 1 },
  },
  create({
    detail = 'high',
    modules = 3,
  }: { detail?: 'high' | 'low'; modules?: number } = {}) {
    const count = Number.isFinite(modules)
      ? THREE.MathUtils.clamp(Math.round(modules), 1, 10)
      : 3
    const mesh = new THREE.InstancedMesh(
      assets.geometry(detail === 'low' ? 'env/standModuleLow' : 'env/standModule', () =>
        grandstandModuleGeometry(detail),
      ),
      assets.material('env/stand', grandstandMaterial),
      count,
    )
    for (let i = 0; i < count; i++)
      mesh.setMatrixAt(
        i,
        new THREE.Matrix4().makeTranslation(
          (i - (count - 1) / 2) * GRANDSTAND_WIDTH,
          0,
          0,
        ),
      )
    mesh.castShadow = mesh.receiveShadow = true
    return createInstance(mesh, { origin: 'ground', owned: () => [] })
  },
})
