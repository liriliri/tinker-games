import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { mapsToMaterial } from '../../../lib/textures/surface'

import models from './models'
import { createInstance, defineModel } from '../../defineModel'
import { assets } from '../../../lib/models/assets'
import { railMaps } from '../../../lib/models/surfaces'

const trussY = 9.8
const railOffset = 0.55
const railSize = 0.2
const legH = trussY - railOffset - railSize / 2

export const gantryFooting = { width: 2, depth: 1.7 }

export function gantryFootingX(span: number, side: number): number {
  return side * (span / 2 - 0.6 - 1.15 / 2)
}

function startGantryGeometry(
  span: number,
  footingY?: GantryOptions['footingY'],
): THREE.BufferGeometry {
  const k = new Kit(0.35)
  for (const dy of [-railOffset, railOffset]) {
    for (const dz of [-0.5, 0.5])
      k.box(span, railSize, railSize, { y: trussY + dy, z: dz })
  }
  // Keep both ends of each diagonal within the horizontal rails.
  const bays = 22
  for (let i = 0; i <= bays; i++) {
    const x = (i / bays - 0.5) * (span - 0.84)
    const angle = i % 2 ? 0.55 : -0.55
    for (const side of [-1, 1])
      k.box(0.13, 1.35, 0.13, {
        x,
        y: trussY,
        z: side * 0.5,
        rz: -side * angle,
      })
    if (i % 2 === 0) k.box(0.13, 0.13, 1.2, { x, y: trussY + railOffset })
  }
  for (const side of [-1, 1]) {
    const x = gantryFootingX(span, side)
    const lx = x + (side * 1.15) / 2
    const bottom = footingY?.(x) ?? 0
    const height = legH - bottom
    for (const z of [-0.55, 0.55])
      for (const post of [lx, lx - side * 1.15])
        k.box(0.26, height, 0.26, { x: post, y: bottom + height / 2, z })
    const sections = 7
    const step = (height - 0.9) / sections
    const angle = Math.atan2(1.15, step)
    const brace = Math.hypot(1.15, step) - 0.12 * Math.tan(angle)
    for (let i = 0; i < sections; i++) {
      const y = bottom + 0.9 + i * step
      for (const z of [-0.55, 0.55]) k.box(1.15, 0.12, 0.12, { x, y, z })
      k.box(0.12, brace, 0.12, {
        x,
        y: y + step / 2,
        z: -0.55,
        rz: angle * (i % 2 ? 1 : -1),
      })
    }
    k.box(gantryFooting.width, 0.4, gantryFooting.depth, {
      x,
      y: bottom + 0.2,
      colour: 0xd0d4d8,
    })
    // Top cap and aviation obstruction beacon matching f1-rain-race.
    k.box(0.55, 0.42, 1.35, { x, y: trussY + railOffset + 0.31, colour: 0xd6d9dc })
    k.cyl(0.08, 0.2, 8, { x, y: trussY + railOffset + 0.62, colour: 0xd92c24 })
  }
  return k.build()
}

function startGantryMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    ...mapsToMaterial(railMaps()),
    vertexColors: true,
    color: 0xd2d6da,
    roughness: 0.8,
    metalness: 0.85,
    envMapIntensity: 1.2,
  })
}

function startLightBarGeometry(): THREE.BufferGeometry {
  const k = new Kit(0.5)
    .box(9.6, 1.8, 0.36, { colour: 0x0a0b0d })
    .box(10.0, 0.16, 0.54, { y: 0.98, colour: 0x2a2d31 })
    .box(10.0, 0.16, 0.54, { y: -0.98, colour: 0x2a2d31 })
  // Individual column dividers and top sun visors for stronger daylight contrast.
  for (let i = 0; i <= columns; i++) {
    k.box(0.09, 1.8, 0.46, {
      x: (i - columns / 2) * 1.8,
      z: 0.05,
      colour: 0x1b1e22,
    })
  }
  for (let i = 0; i < columns; i++) {
    const cx = (i - (columns - 1) / 2) * 1.8
    for (const y of [0.8, -0.06]) {
      k.box(1.12, 0.07, 0.34, { x: cx, y, z: 0.22, colour: 0x1f2328 })
    }
  }
  return k.build()
}

function startLightBarMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.4,
    metalness: 0.2,
    envMapIntensity: 0.8,
  })
}

function startLightGeometry(): THREE.BufferGeometry {
  return new THREE.SphereGeometry(0.26, 12, 8)
}

function startLightMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.25,
    metalness: 0.1,
    emissive: new THREE.Color(0xff1a06),
    emissiveIntensity: 3.6,
  })
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n\t#ifdef USE_COLOR\n\ttotalEmissiveRadiance *= vColor.rgb;\n\t#endif',
    )
  }
  m.customProgramCacheKey = () => 'apex-startlight-emissive'
  return m
}

const DEFAULT_GANTRY_SPAN = 37.2
const columns = 5
const defaultLit = 2

interface GantryOptions {
  span?: number
  /** Omit the light assembly for DRS zones. */
  frameOnly?: boolean
  /** Bottom of each footing in gantry-local metres. */
  footingY?: (x: number) => number
  /** Number of illuminated columns, starting from the left. */
  lit?: number
}

export const startGantry = defineModel({
  ...models.startGantry,
  parameters: {
    span: {
      label: 'Span (m)',
      initial: DEFAULT_GANTRY_SPAN,
      min: 5,
      max: 60,
      step: 0.1,
    },
    lit: {
      label: 'Lit columns',
      initial: defaultLit,
      min: 0,
      max: columns,
      step: 1,
    },
  },
  create({
    span = DEFAULT_GANTRY_SPAN,
    lit = defaultLit,
    frameOnly = false,
    footingY,
  }: GantryOptions = {}) {
    const group = new THREE.Group()
    const shared = !footingY && span === DEFAULT_GANTRY_SPAN
    const geometry = shared
      ? assets.geometry(`env/gantry-${span}`, () => startGantryGeometry(span))
      : startGantryGeometry(span, footingY)
    const frame = new THREE.Mesh(
      geometry,
      assets.material('env/gantryMat', startGantryMaterial),
    )
    frame.castShadow = frame.receiveShadow = true
    group.add(frame)
    const setLights = frameOnly ? undefined : addStartLights(group, span, lit)
    return {
      ...createInstance(group, {
        origin: 'native',
        owned: (mesh) => (mesh === frame && !shared ? [geometry] : []),
      }),
      setLights,
    }
  },
})

function addStartLights(group: THREE.Group, span: number, lit: number) {
  const bar = new THREE.Mesh(
    assets.geometry('env/lightbar', startLightBarGeometry),
    assets.material('env/lightbarMat', startLightBarMaterial),
  )
  bar.name = 'StartLightBar'
  // On narrow spans, fit the complete light assembly between the uprights.
  const scale = THREE.MathUtils.clamp((span - 4) / 10, 0.1, 1)
  bar.scale.setScalar(scale)
  bar.position.y = legH - 0.95 * scale
  const lights = new THREE.InstancedMesh(
    assets.geometry('env/startlight', startLightGeometry),
    assets.material('env/startlight', startLightMaterial),
    columns * 2,
  )
  lights.name = 'StartLights'
  const transform = new THREE.Matrix4()
  for (let i = 0; i < lights.count; i++) {
    lights.setMatrixAt(
      i,
      transform.makeTranslation(
        ((i % columns) - (columns - 1) / 2) * 1.8,
        i < columns ? 0.44 : -0.44,
        0.18,
      ),
    )
  }
  bar.add(lights)
  group.add(bar)
  const on = new THREE.Color(1, 0.09, 0.05)
  const off = new THREE.Color(0.055, 0.014, 0.014)
  function setLights(count: number) {
    for (let i = 0; i < lights.count; i++)
      lights.setColorAt(i, i % columns < count ? on : off)
    lights.instanceColor!.needsUpdate = true
  }
  setLights(lit)
  return setLights
}
