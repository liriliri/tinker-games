import * as THREE from 'three'
import {
  float,
  materialAO,
  materialEmissive,
  normalWorld,
  positionWorld,
  texture,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { MeshStandardNodeMaterial, type Node } from 'three/webgpu'

const SURFACES = new Set(['TrackSurface', 'PitSurface', 'RunOff', 'Verge'])

// High-quality 32-direction azimuthal horizon march matching spa's L0 + L1
// directional skylight + safe sunlit-wall RGB bounce map (`core/baked.wgsl`).
const DIRECTIONS = 32
const STEP_DISTANCES = [1.2, 2.5, 4.5, 7.5, 11.5, 17, 24, 32, 42, 54, 68, 84] as const
const DIR_X = Array.from({ length: DIRECTIONS }, (_, i) =>
  Math.cos((i * Math.PI * 2) / DIRECTIONS),
)
const DIR_Z = Array.from({ length: DIRECTIONS }, (_, i) =>
  Math.sin((i * Math.PI * 2) / DIRECTIONS),
)

// Subtle indirect wall bounce scale (applied only in occluded areas, never on road asphalt).
const BOUNCE_SCALE = 0.14

function materialAlbedo(object: THREE.Mesh, out: THREE.Color): void {
  const mat = Array.isArray(object.material)
    ? object.material[0]
    : object.material
  if (
    mat instanceof THREE.MeshStandardMaterial ||
    mat instanceof THREE.MeshLambertMaterial
  ) {
    out.copy(mat.color)
  } else {
    out.setRGB(0.45, 0.45, 0.45)
  }
  // Keep bounce albedo softly bounded so white walls don't over-blow adjacent shade.
  const l = out.r * 0.2126 + out.g * 0.7152 + out.b * 0.0722
  out.setRGB(
    Math.min(0.82, out.r * 0.8 + l * 0.2),
    Math.min(0.82, out.g * 0.8 + l * 0.2),
    Math.min(0.82, out.b * 0.8 + l * 0.2),
  )
}

/**
 * Bake a 24-direction horizon-based skylight occlusion map + RGB indirect
 * bounce map at load time (zero per-frame GPU cost, WebGPU & WebGL2 safe):
 *   map (RGBA):
 *     R = L0 cosine-weighted sky visibility (0..1)
 *     G,B = L1 bent-sky horizontal direction (vx, vz) encoded in [0, 1]
 *     A = scalar near-wall bounce proxy (0..1)
 *   bounceMap (RGBA):
 *     RGB = sun-weighted indirect color-bleed bounce from nearby walls & canopies
 */
export class TrackSkyOcclusion {
  private readonly map: THREE.DataTexture
  private readonly bounceMap: THREE.DataTexture
  private readonly visibility: Node<'float'>
  private readonly bounce: Node<'vec3'>
  private readonly applied = new WeakSet<MeshStandardNodeMaterial>()

  constructor(
    track: THREE.Group,
    scenery: THREE.Group,
    strength: number,
    sunDirection?: THREE.Vector3,
  ) {
    const t0 = performance.now()
    track.updateWorldMatrix(true, true)
    scenery.updateWorldMatrix(true, true)
    const bounds = new THREE.Box3().setFromObject(track).expandByScalar(64)
    const span = bounds.getSize(new THREE.Vector3())
    const cell = Math.max(0.55, span.x / 2048, span.z / 2048)
    const width = Math.ceil(span.x / cell)
    const height = Math.ceil(span.z / cell)
    const total = width * height

    // Normalize horizontal sun direction for sun-facing wall bounce weighting.
    const sunLen = sunDirection
      ? Math.hypot(sunDirection.x, sunDirection.z)
      : 0
    const sunDirX = sunLen > 1e-4 ? sunDirection!.x / sunLen : 0.6
    const sunDirZ = sunLen > 1e-4 ? sunDirection!.z / sunLen : 0.8

    // Per-cell effective occluder height above local ground + dominant albedo RGB.
    const solidTop = new Float32Array(total).fill(-Infinity)
    const solidR = new Uint8Array(total)
    const solidG = new Uint8Array(total)
    const solidB = new Uint8Array(total)
    const canopyTop = new Float32Array(total).fill(-Infinity)
    const canopyOpacity = new Float32Array(total)
    const groundRef = new Float32Array(total).fill(Infinity)
    const active = new Uint8Array(total)

    const matrix = new THREE.Matrix4()
    const box = new THREE.Box3()
    const size = new THREE.Vector3()
    const center = new THREE.Vector3()
    const albedo = new THREE.Color()

    // 1. Mark cells near drivable/trackside surfaces and record base road elevation.
    const markSurface = (b: THREE.Box3, pad: number) => {
      const left = Math.max(0, Math.floor((b.min.x - pad - bounds.min.x) / cell))
      const right = Math.min(width - 1, Math.floor((b.max.x + pad - bounds.min.x) / cell))
      const top = Math.max(0, Math.floor((b.min.z - pad - bounds.min.z) / cell))
      const bottom = Math.min(height - 1, Math.floor((b.max.z + pad - bounds.min.z) / cell))
      const baseY = b.min.y
      for (let row = top; row <= bottom; row++) {
        const ro = row * width
        for (let col = left; col <= right; col++) {
          active[ro + col] = 1
          if (baseY < groundRef[ro + col]) groundRef[ro + col] = baseY
        }
      }
    }
    const baseElevation = bounds.min.y
    track.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || !SURFACES.has(object.name)) return
      if (!object.geometry.boundingBox) object.geometry.computeBoundingBox()
      box.copy(object.geometry.boundingBox!).applyMatrix4(object.matrixWorld)
      markSurface(box, 14)
    })

    // 2. Rasterize solid architecture heightfield (+ albedo RGB) and porous canopy heightfield.
    const stampSolidBox = (
      b: THREE.Box3,
      r8: number,
      g8: number,
      b8: number,
    ): boolean => {
      b.getSize(size)
      // Skip flat ground/terrain meshes and tiny props that don't block the sky hemisphere.
      if (size.y < 1.0 || size.x > 220 || size.z > 220) return false
      const left = Math.max(0, Math.floor((b.min.x - bounds.min.x) / cell))
      const right = Math.min(width - 1, Math.floor((b.max.x - bounds.min.x) / cell))
      const top = Math.max(0, Math.floor((b.min.z - bounds.min.z) / cell))
      const bottom = Math.min(height - 1, Math.floor((b.max.z - bounds.min.z) / cell))
      for (let row = top; row <= bottom; row++) {
        const ro = row * width
        for (let col = left; col <= right; col++) {
          const idx = ro + col
          if (b.max.y > solidTop[idx]) {
            solidTop[idx] = b.max.y
            solidR[idx] = r8
            solidG[idx] = g8
            solidB[idx] = b8
          }
          if (b.min.y < groundRef[idx]) groundRef[idx] = b.min.y
        }
      }
      return true
    }

    const stampCanopy = (b: THREE.Box3) => {
      b.getCenter(center)
      b.getSize(size)
      if (size.y < 1.5) return
      const rx = Math.max(cell, size.x * 0.55)
      const rz = Math.max(cell, size.z * 0.55)
      const gx = (center.x - bounds.min.x) / cell
      const gz = (center.z - bounds.min.z) / cell
      const left = Math.max(0, Math.floor(gx - rx / cell))
      const right = Math.min(width - 1, Math.floor(gx + rx / cell))
      const top = Math.max(0, Math.floor(gz - rz / cell))
      const bottom = Math.min(height - 1, Math.floor(gz + rz / cell))
      const dens = Math.min(0.7, 0.26 + size.y * 0.026)
      for (let row = top; row <= bottom; row++) {
        const dz = ((row + 0.5 - gz) * cell) / rz
        const dz2 = dz * dz
        if (dz2 >= 1) continue
        const ro = row * width
        for (let col = left; col <= right; col++) {
          const dx = ((col + 0.5 - gx) * cell) / rx
          const w = 1 - dx * dx - dz2
          if (w <= 0) continue
          const idx = ro + col
          const crownH = b.min.y + size.y * (0.45 + 0.55 * Math.sqrt(w))
          if (crownH > canopyTop[idx]) canopyTop[idx] = crownH
          const op = dens * Math.sqrt(w)
          if (op > canopyOpacity[idx]) canopyOpacity[idx] = op
        }
      }
    }

    let solidCount = 0
    let canopyCount = 0
    scenery.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return
      if (SURFACES.has(object.name) || object.name.startsWith('People-')) return
      if (!object.geometry.boundingBox) object.geometry.computeBoundingBox()
      const localBox = object.geometry.boundingBox!

      if (object instanceof THREE.InstancedMesh) {
        if (object.name.startsWith('Canopy-')) {
          for (let i = 0; i < object.count; i++) {
            object.getMatrixAt(i, matrix)
            matrix.premultiply(object.matrixWorld)
            box.copy(localBox).applyMatrix4(matrix)
            stampCanopy(box)
            canopyCount++
          }
        } else if (object.castShadow) {
          materialAlbedo(object, albedo)
          const r8 = Math.round(albedo.r * 255)
          const g8 = Math.round(albedo.g * 255)
          const b8 = Math.round(albedo.b * 255)
          for (let i = 0; i < object.count; i++) {
            object.getMatrixAt(i, matrix)
            matrix.premultiply(object.matrixWorld)
            box.copy(localBox).applyMatrix4(matrix)
            if (stampSolidBox(box, r8, g8, b8)) solidCount++
          }
        }
      } else if (object.castShadow) {
        materialAlbedo(object, albedo)
        box.copy(localBox).applyMatrix4(object.matrixWorld)
        if (
          stampSolidBox(
            box,
            Math.round(albedo.r * 255),
            Math.round(albedo.g * 255),
            Math.round(albedo.b * 255),
          )
        )
          solidCount++
      }
    })

    // 3. 24-direction horizon march -> L0 + L1 bent-sky + RGB sun-weighted bounce.
    const l0Arr = new Float32Array(total).fill(1)
    const vxArr = new Float32Array(total)
    const vzArr = new Float32Array(total)
    const bnArr = new Float32Array(total)
    const brArr = new Float32Array(total)
    const bgArr = new Float32Array(total)
    const bbArr = new Float32Array(total)
    let activeCells = 0

    const invDirs = 1 / DIRECTIONS
    const inv255 = 1 / 255
    for (let row = 0; row < height; row++) {
      const ro = row * width
      for (let col = 0; col < width; col++) {
        const idx = ro + col
        if (!active[idx]) continue
        activeCells++
        const y0 = Number.isFinite(groundRef[idx]) ? groundRef[idx] : baseElevation
        let visSum = 0
        let bx = 0
        let bz = 0
        let bounceSum = 0
        let br = 0
        let bg = 0
        let bb = 0

        for (let d = 0; d < DIRECTIONS; d++) {
          const dx = DIR_X[d]
          const dz = DIR_Z[d]
          // Wall facing toward the sun (ray pointing away from sun hits sunlit face).
          const sunFace = Math.max(0.25, 0.5 - 0.5 * (dx * sunDirX + dz * sunDirZ))
          let maxBlock = 0
          let nearWall = 0
          let hitR = 0
          let hitG = 0
          let hitB = 0

          for (let s = 0; s < STEP_DISTANCES.length; s++) {
            const dist = STEP_DISTANCES[s]
            const sc = Math.round(col + (dx * dist) / cell)
            const sr = Math.round(row + (dz * dist) / cell)
            if (sc < 0 || sc >= width || sr < 0 || sr >= height) break
            const sIdx = sr * width + sc

            const sH = solidTop[sIdx] - y0
            if (sH > 0) {
              const s2 = (sH * sH) / (dist * dist + sH * sH)
              if (s2 > maxBlock) maxBlock = s2
              if (s <= 5 && s2 > nearWall) {
                nearWall = s2
                hitR = solidR[sIdx] * inv255
                hitG = solidG[sIdx] * inv255
                hitB = solidB[sIdx] * inv255
              }
            }
            const cH = canopyTop[sIdx] - y0
            if (cH > 0 && canopyOpacity[sIdx] > 0) {
              const c2 =
                ((cH * cH) / (dist * dist + cH * cH)) * canopyOpacity[sIdx]
              if (c2 > maxBlock) maxBlock = c2
            }
          }

          const dirVis = Math.max(0.08, 1 - maxBlock)
          visSum += dirVis
          bx += dx * dirVis
          bz += dz * dirVis
          // Only sunlit solid walls contribute bounce (no green canopy tinting).
          const wBounce = nearWall * sunFace
          bounceSum += wBounce
          const hitLuma = hitR * 0.2126 + hitG * 0.7152 + hitB * 0.0722
          br += (hitR * 0.55 + hitLuma * 0.45) * wBounce
          bg += (hitG * 0.55 + hitLuma * 0.45) * wBounce
          bb += (hitB * 0.55 + hitLuma * 0.45) * wBounce
        }

        l0Arr[idx] = visSum * invDirs
        vxArr[idx] = THREE.MathUtils.clamp(bx * invDirs * 2.2, -1, 1)
        vzArr[idx] = THREE.MathUtils.clamp(bz * invDirs * 2.2, -1, 1)
        bnArr[idx] = THREE.MathUtils.clamp(bounceSum * invDirs * 2.4, 0, 1)
        brArr[idx] = THREE.MathUtils.clamp(br * invDirs * 2.2, 0, 1)
        bgArr[idx] = THREE.MathUtils.clamp(bg * invDirs * 2.2, 0, 1)
        bbArr[idx] = THREE.MathUtils.clamp(bb * invDirs * 2.2, 0, 1)
      }
    }

    // 4. Gentle 3x3 box blur into both packed RGBA textures.
    const data = new Uint8Array(total * 4)
    const bData = new Uint8Array(total * 4)
    for (let row = 0; row < height; row++) {
      const r0 = Math.max(0, row - 1)
      const r1 = Math.min(height - 1, row + 1)
      for (let col = 0; col < width; col++) {
        const c0 = Math.max(0, col - 1)
        const c1 = Math.min(width - 1, col + 1)
        let sL0 = 0
        let sVx = 0
        let sVz = 0
        let sBn = 0
        let sBr = 0
        let sBg = 0
        let sBb = 0
        let n = 0
        for (let r = r0; r <= r1; r++) {
          const ro = r * width
          for (let c = c0; c <= c1; c++) {
            const k = ro + c
            sL0 += l0Arr[k]
            sVx += vxArr[k]
            sVz += vzArr[k]
            sBn += bnArr[k]
            sBr += brArr[k]
            sBg += bgArr[k]
            sBb += bbArr[k]
            n++
          }
        }
        const o = (row * width + col) * 4
        data[o] = Math.round(255 * (sL0 / n))
        data[o + 1] = Math.round(127.5 + 127.5 * (sVx / n))
        data[o + 2] = Math.round(127.5 + 127.5 * (sVz / n))
        data[o + 3] = Math.round(255 * (sBn / n))
        bData[o] = Math.round(255 * (sBr / n))
        bData[o + 1] = Math.round(255 * (sBg / n))
        bData[o + 2] = Math.round(255 * (sBb / n))
        bData[o + 3] = 255
      }
    }

    this.map = new THREE.DataTexture(data, width, height, THREE.RGBAFormat)
    this.map.minFilter = this.map.magFilter = THREE.LinearFilter
    this.map.needsUpdate = true

    this.bounceMap = new THREE.DataTexture(bData, width, height, THREE.RGBAFormat)
    this.bounceMap.minFilter = this.bounceMap.magFilter = THREE.LinearFilter
    this.bounceMap.needsUpdate = true

    const coords = positionWorld.xz
      .sub(vec2(bounds.min.x, bounds.min.z))
      .div(vec2(width * cell, height * cell))
    const inside = coords.x
      .greaterThanEqual(0)
      .and(coords.x.lessThanEqual(1))
      .and(coords.y.greaterThanEqual(0))
      .and(coords.y.lessThanEqual(1))
    const baked = inside.select(texture(this.map, coords), vec4(1, 0.5, 0.5, 0))
    const bounceRaw = inside.select(texture(this.bounceMap, coords).rgb, vec3(0))

    // Exact spa core/baked.wgsl Geomerics nonlinear L1 sky reconstruction.
    const l0 = baked.r
    const v = vec3(
      baked.g.mul(2).sub(1),
      float(0.5),
      baked.b.mul(2).sub(1),
    )
    const vLen = v.length().max(1e-4)
    const r = vLen.min(0.99)
    const q = float(0.5).add(v.div(vLen).dot(normalWorld.normalize()).mul(0.5))
    const p = float(1).add(r.mul(2))
    const a = float(1).sub(r).div(float(1).add(r))
    const l1 = a.add(
      float(1)
        .sub(a)
        .mul(p.add(1))
        .mul(q.max(1e-5).pow(p)),
    )
    const dirFactor = r.lessThan(1e-3).select(float(1), l1).clamp(0.6, 1.18)
    const sky = l0.mul(dirFactor).add(baked.a.mul(0.06)).clamp(0, 1)
    this.visibility = sky.oneMinus().mul(-strength).add(1)
    // Shade-only indirect bounce so sunlit surfaces never wash out.
    this.bounce = bounceRaw.mul(l0.oneMinus()).mul(BOUNCE_SCALE)

    applyGroundOcclusion([track, scenery], this.visibility)
    // Apply baked L0/L1 skylight occlusion to trackside buildings, grandstands,
    // garages, and barriers. Apply safe sunlit-wall bounce ONLY to non-road
    // architecture (never touching asphalt `rainUniforms` or ground surfaces).
    scenery.traverse((object) => {
      if (
        !(object instanceof THREE.Mesh) ||
        SURFACES.has(object.name) ||
        object.name.startsWith('Canopy-') ||
        object.name.startsWith('People-')
      )
        return
      for (const material of [object.material].flat()) {
        if (
          !(material instanceof MeshStandardNodeMaterial) ||
          this.applied.has(material) ||
          material.userData.matteFoliage ||
          material.userData.woodlandBillboard ||
          material.userData.rainUniforms
        )
          continue
        this.applied.add(material)
        applyOcclusion(material, this.visibility)
        applyBounce(material, this.bounce)
      }
    })
    console.info(
      `[bake] TrackSkyOcclusion ${width}x${height} (${cell.toFixed(2)}m/cell), 32dirx12steps, ${activeCells} active cells, ${solidCount} solids, ${canopyCount} canopies + wall bounceMap in ${(performance.now() - t0).toFixed(1)}ms`,
    )
  }

  apply(material: MeshStandardNodeMaterial): void {
    if (this.applied.has(material)) return
    this.applied.add(material)
    applyOcclusion(material, this.visibility)
  }

  dispose(): void {
    this.map.dispose()
    this.bounceMap.dispose()
  }
}

export function applyGroundOcclusion(
  roots: readonly THREE.Object3D[],
  visibility: Node<'float'>,
): void {
  const applied = new Set<MeshStandardNodeMaterial>()
  for (const root of roots) {
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || !SURFACES.has(object.name)) return
      for (const material of [object.material].flat()) {
        if (
          !(material instanceof MeshStandardNodeMaterial) ||
          applied.has(material)
        )
          continue
        applied.add(material)
        applyOcclusion(material, visibility)
      }
    })
  }
}

function applyOcclusion(
  material: MeshStandardNodeMaterial,
  visibility: Node<'float'>,
) {
  const base = material.aoNode ?? (material.aoMap ? materialAO : null)
  material.aoNode = base ? visibility.mul(base as Node<'float'>) : visibility
  material.needsUpdate = true
}

function applyBounce(
  material: MeshStandardNodeMaterial,
  bounce: Node<'vec3'>,
) {
  const base = material.emissiveNode ?? materialEmissive
  material.emissiveNode = (base as Node<'vec3'>).add(bounce)
  material.needsUpdate = true
}
