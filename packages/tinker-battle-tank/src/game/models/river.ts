import { river } from 'tinker-share/shaders/water/river'
import * as THREE from 'three'
import { createRockMaps } from 'tinker-share/textures/terrain/rock'
import type { SurfaceMaps } from 'tinker-share/textures/share/texture'
import { createConcreteMaterial } from './concrete'

/** Channel depth below the concrete deck. */
export const RIVER_DEPTH = 0.42
/** Water Y relative to deck (below ground, above the bed). */
export const RIVER_WATER_OFFSET = -0.24
const RIVER_CURB_HEIGHT = 0.07
const RIVER_CURB_THICK = 0.06

/**
 * Unit concrete curb (length 1 along local X). Scale X to span a merged edge.
 * Centered on the perimeter line so corners butt flush without a stacked cap.
 */
export function createRiverCurbGeometry(
  length = 1,
  height = RIVER_CURB_HEIGHT,
  thick = RIVER_CURB_THICK,
): THREE.BufferGeometry {
  const curb = new THREE.BoxGeometry(length, height, thick)
  curb.translate(0, height / 2, 0)
  return curb
}

/** Lighter than the wet concrete deck so the rim reads. */
export function createRiverCurbMaterial() {
  const maps = createRockMaps(256)
  maps.map.repeat.set(2.2, 2.2)
  maps.roughnessMap.repeat.copy(maps.map.repeat)
  maps.normalMap.repeat.copy(maps.map.repeat)
  return new THREE.MeshStandardMaterial({
    color: 0xf2f4f6,
    map: maps.map,
    roughnessMap: maps.roughnessMap,
    normalMap: maps.normalMap,
    normalScale: new THREE.Vector2(0.35, 0.35),
    roughness: 0.9,
    metalness: 0.02,
  })
}

/** Darker fill so the recessed channel isn’t a void. */
export function createRiverFloorMaterial(maps: SurfaceMaps) {
  const mat = createConcreteMaterial(maps, {
    repeat: 4,
    color: 0x7e8792,
    roughness: 0.95,
    normalScale: 0.14,
    exclusive: true,
  })
  mat.emissive = new THREE.Color(0x2c3238)
  mat.emissiveIntensity = 0.28
  return mat
}

/**
 * Battlefield river water — one continuous Seascape sheet, masked to river
 * cells so adjacent tiles join with no seams.
 */
export function createRiverMaterial(
  sunDirection: THREE.Vector3,
  fieldSize: number,
) {
  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: sunDirection.clone().normalize() },
    uEye: { value: new THREE.Vector3(0, 24, 8) },
    uRiverMask: { value: null as THREE.Texture | null },
    uMaskScale: { value: 1 / fieldSize },
    uRiverCut: { value: 0 },
  }

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: river.vertexShader,
    fragmentShader: river.fragmentShader,
    fog: false,
    toneMapped: false,
  })

  return {
    material,
    uniforms,
    dispose() {
      material.dispose()
    },
  }
}
