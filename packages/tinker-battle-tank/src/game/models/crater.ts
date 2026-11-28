import * as THREE from 'three'
import clamp from 'licia/clamp'
import { fbm, smoothstep } from '../../lib/noise'
import { dataToTexture, heightToNormalData } from '../../lib/texture'

export interface CraterMaps {
  map: THREE.DataTexture
  roughnessMap: THREE.DataTexture
  normalMap: THREE.DataTexture
}

/**
 * Procedural blast scar: soft-edged soot, ash rim, recessed bowl normals.
 * Alpha lives in the albedo so the decal blends into the concrete deck.
 */
export function createCraterMaps(size = 256): CraterMaps {
  const albedo = new Uint8Array(size * size * 4)
  const rough = new Uint8Array(size * size * 4)
  const height = new Float32Array(size * size)

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = x / (size - 1)
      const v = y / (size - 1)
      const dx = u - 0.5
      const dy = v - 0.5
      const angle = Math.atan2(dy, dx)

      // Irregular blast edge — noise warps the radius so it isn't a cookie stamp.
      const edgeWarp =
        (fbm(Math.cos(angle) * 0.6 + 1.2, Math.sin(angle) * 0.6 + 1.2, 41, 4) -
          0.5) *
          0.14 +
        (fbm(u * 9, v * 9, 42, 3) - 0.5) * 0.05
      const r = Math.hypot(dx, dy) * 2 + edgeWarp

      const fine = fbm(u * 28, v * 28, 43, 4)
      const mid = fbm(u * 11, v * 11, 44, 3)
      const soot = fbm(u * 48, v * 48, 45, 2)

      // Bowl: deep centre, raised ejecta lip, then soft falloff.
      const bowl = smoothstep(0.78, 0.12, r)
      const lip =
        smoothstep(0.28, 0.48, r) *
        smoothstep(0.82, 0.55, r) *
        (0.75 + mid * 0.4)
      const outerAsh = smoothstep(0.45, 0.7, r) * smoothstep(0.98, 0.72, r)

      let h =
        0.55 -
        bowl * 0.42 +
        lip * 0.22 +
        (fine - 0.5) * 0.04 * bowl -
        (soot - 0.5) * 0.02
      height[y * size + x] = clamp(h, 0, 1)

      // Soft alpha so the scar feathers into the slab.
      const mask = smoothstep(1.02, 0.52, r) * (0.85 + mid * 0.2)
      const alpha = clamp(mask * (0.55 + bowl * 0.45 + lip * 0.2), 0, 1)

      // Charcoal pit → brown ash lip → faint outer scorch.
      let cr = 0.42 + mid * 0.04
      let cg = 0.38 + mid * 0.03
      let cb = 0.34 + mid * 0.02
      cr = cr * (1 - bowl) + (0.1 + fine * 0.04) * bowl
      cg = cg * (1 - bowl) + (0.08 + fine * 0.03) * bowl
      cb = cb * (1 - bowl) + (0.07 + fine * 0.02) * bowl
      cr = cr * (1 - lip * 0.55) + (0.32 + mid * 0.06) * lip * 0.55
      cg = cg * (1 - lip * 0.55) + (0.26 + mid * 0.05) * lip * 0.55
      cb = cb * (1 - lip * 0.55) + (0.2 + mid * 0.04) * lip * 0.55
      cr *= 1 - outerAsh * 0.22
      cg *= 1 - outerAsh * 0.2
      cb *= 1 - outerAsh * 0.18

      // Radial hairline cracks from the blast centre.
      const spoke = Math.abs(Math.sin(angle * 3.5 + mid * 4))
      const crack =
        smoothstep(0.08, 0.02, Math.abs(spoke - 0.55) + (fine - 0.5) * 0.04) *
        smoothstep(0.75, 0.2, r) *
        0.55
      cr *= 1 - crack
      cg *= 1 - crack
      cb *= 1 - crack

      // Speckle soot in the bowl.
      const fleck = smoothstep(0.72, 0.92, soot) * bowl
      cr *= 1 - fleck * 0.35
      cg *= 1 - fleck * 0.35
      cb *= 1 - fleck * 0.35

      const pixel = (y * size + x) * 4
      albedo[pixel] = Math.round(clamp(cr, 0, 1) * 255)
      albedo[pixel + 1] = Math.round(clamp(cg, 0, 1) * 255)
      albedo[pixel + 2] = Math.round(clamp(cb, 0, 1) * 255)
      albedo[pixel + 3] = Math.round(alpha * 255)

      const roughness =
        0.88 + (fine - 0.5) * 0.06 - bowl * 0.08 + lip * 0.05 - fleck * 0.04
      const roughByte = Math.round(clamp(roughness, 0, 1) * 255)
      rough[pixel] = roughByte
      rough[pixel + 1] = roughByte
      rough[pixel + 2] = roughByte
      rough[pixel + 3] = 255
    }
  }

  const map = dataToTexture(albedo, size, true)
  const roughnessMap = dataToTexture(rough, size, false)
  const normalMap = dataToTexture(
    heightToNormalData(height, size, 3.2, false),
    size,
    false,
  )
  // Decal — clamp so soft edges don't wrap soot around the plane.
  for (const tex of [map, roughnessMap, normalMap]) {
    tex.wrapS = THREE.ClampToEdgeWrapping
    tex.wrapT = THREE.ClampToEdgeWrapping
  }

  return { map, roughnessMap, normalMap }
}

/** One transparent decal plane; maps are shared across crater instances. */
export function createCraterMaterial(maps: CraterMaps) {
  return new THREE.MeshStandardMaterial({
    map: maps.map,
    roughnessMap: maps.roughnessMap,
    normalMap: maps.normalMap,
    normalScale: new THREE.Vector2(1.35, 1.35),
    color: 0xffffff,
    roughness: 1,
    metalness: 0.02,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  })
}
