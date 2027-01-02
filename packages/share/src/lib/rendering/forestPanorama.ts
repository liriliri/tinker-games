import { panoramaGradients } from '../../shaders/environment/panorama/gradients.tsl'
import * as THREE from 'three'
import { NodeMaterial } from 'three/webgpu'
import {
  atan,
  cameraPosition,
  mix,
  output,
  positionWorld,
  vec2,
  sin,
  cos,
  texture,
  uniform,
  vec4,
} from 'three/tsl'
import { hashSeed, makeRng } from '../textures/noise'
import { forestPanorama } from '../../shaders/environment/forestPanorama.tsl'
import type { Bounds2D } from '../../scenes/track/world/environment/common'

interface ForestOptions {
  trees: 'pine' | 'broadleaf' | 'none'
  vegetationDensity: number
  season?: 'autumn'
}
const width = 4096
const height = 128
const tau = 2 * Math.PI
const span = (height * tau) / width
const top = 0.09

// Bake in azimuth order. All terrain frequencies are integer harmonics,
// and crowns crossing zero are painted on both sides before mip generation.
function createForestMap() {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const map = new THREE.CanvasTexture(canvas)
  map.wrapS = THREE.RepeatWrapping
  map.colorSpace = THREE.SRGBColorSpace
  return map
}

export function bakeForest(
  site: ForestOptions,
  seed: string,
  map = createForestMap(),
) {
  const ctx = map.image.getContext('2d')!
  ctx.clearRect(0, 0, width, height)
  ctx.globalCompositeOperation = 'source-over'
  const random = makeRng(hashSeed(seed))
  const pine = site.trees === 'pine'
  const autumn = !pine && site.season === 'autumn'
  const phase = random() * tau
  for (let row = 0; row < 6; row++) {
    const shift = random() * tau
    for (let i = 0; i < 1100; i++) {
      const x = ((i + random()) * width) / 1100
      const t = (x * tau) / width
      const hill =
        10 * Math.sin(t * 5 + phase) +
        5 * Math.sin(t * 13 + phase) +
        4 * Math.cos(t * 31 + shift) +
        3 * Math.sin(t * 9 + shift)
      const y = 47 + row * 4 + hill + (1 - site.vegetationDensity) * 35
      const h = (8 + row * 1.6) * (0.65 + random() * 0.85)
      const w = h * (pine ? 0.32 : 0.52)
      const light = 1.13 - row * 0.11 + random() * 0.32
      const haze = (5 - row) * 4
      ctx.fillStyle = `rgb(${(autumn ? 101 : 46) * light + haze},${(autumn ? 72 : 68) * light + haze},${(autumn ? 37 : 54) * light + haze * 1.2})`
      const draw = (cx: number) => {
        ctx.beginPath()
        if (pine) {
          ctx.moveTo(cx, y - h)
          for (const side of [1, -1]) {
            for (let k = 1; k <= 6; k++) {
              const j = side === 1 ? k : 7 - k
              const r = (side * w * j) / 6
              const base = y - h + (h * j) / 6
              ctx.lineTo(cx + r * (side === 1 ? 1 : 0.48), base)
              ctx.lineTo(cx + r * (side === 1 ? 0.48 : 1), base)
            }
          }
        } else {
          ctx.ellipse(cx, y - h / 2, w, h / 2, 0, 0, tau)
        }
        ctx.fill()
        ctx.fillRect(cx - w * 0.72, y - h * 0.22, w * 1.44, height)
      }
      draw(x)
      if (x < w) draw(x + width)
      if (x > width - w) draw(x - width)
    }
  }
  // Match the hazy distant turf without fading through to the sky below
  // the mountain panorama. Preserve the antialiased canopy coverage.
  const mist = ctx.createLinearGradient(0, 24, 0, 78)
  mist.addColorStop(0, 'rgba(96,118,110,0.12)')
  mist.addColorStop(0.45, 'rgba(112,132,120,0.35)')
  mist.addColorStop(0.8, 'rgba(139,156,145,0.87)')
  mist.addColorStop(1, 'rgb(145,160,150)')
  ctx.globalCompositeOperation = 'source-atop'
  ctx.fillStyle = mist
  ctx.fillRect(0, 0, width, height)
  map.needsUpdate = true
  return map
}

export class ForestPanorama {
  readonly mesh: THREE.Mesh<THREE.CylinderGeometry, NodeMaterial>
  private readonly map: THREE.CanvasTexture
  private terrainMaterial?: NodeMaterial
  readonly skylineMargin = 150
  readonly brightness = uniform(1)
  constructor(site: ForestOptions, seed: string) {
    this.map = bakeForest(site, seed)
    // Split UVs at the cylinder seam keep derivatives local on both sides.
    const geo = new THREE.CylinderGeometry(1, 1, span, 128, 1, true)
    geo.translate(0, top - span / 2, 0)
    const mat = forestPanorama.createMaterial(this.map, this.brightness)
    this.mesh = new THREE.Mesh(geo, mat)
    this.mesh.name = 'ForestPanorama'
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 1002
    this.mesh.userData.excludeFromGBuffer = true
  }

  // Continue the exact sky lookup down the outer slope. Blend after fog
  // so the crest and the backdrop agree even under heavy aerial haze.
  blendTerrain(mesh: THREE.Mesh, bounds: Bounds2D) {
    if (!(mesh.material instanceof NodeMaterial)) return
    const material = mesh.material.clone()
    this.terrainMaterial = material
    mesh.material = material
    const ray = positionWorld.sub(cameraPosition)
    const u = atan(ray.x, ray.z).div(tau)
    const v = ray.y.div(ray.xz.length().max(0.01)).sub(top).div(span).add(1)
    // Match the cylinder's mip filtering across the atan discontinuity.
    const uv = vec2(u, v).toVar()
    const forest = texture(this.map, uv).grad(...panoramaGradients(uv))
    const world = positionWorld.xz
    const outside = world
      .sub(vec2(bounds.maxX, bounds.maxZ))
      .max(vec2(bounds.minX, bounds.minZ).sub(world))
      .max(0)
    const irregular = sin(world.x.mul(0.047).add(world.y.mul(0.026)))
      .mul(37)
      .add(cos(world.y.mul(0.079).sub(world.x.mul(0.035))).mul(18))
    const coverage = outside
      .length()
      .add(irregular)
      .smoothstep(this.skylineMargin + 55, 425)
    material.outputNode = vec4(
      mix(output.rgb, forest.rgb.mul(this.brightness), coverage.mul(forest.a)),
      output.a,
    )
  }

  dispose() {
    this.terrainMaterial?.dispose()
    this.map.dispose()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
