import { sea } from 'tinker-share/shaders/water/sea'
import * as THREE from 'three'
import { createSeaFloats } from './floats'
import { createBeachRocks } from './rocks'

/**
 * Harbour sea around the sand island. Water shading follows
 * `references/sea-water-effect-three-js-main` (TDM Seascape / sea_octave),
 * adapted to a displaced mesh that respects the beach shore line.
 */

const SAND_GRAIN_DENSITY = 0.09
/** Finer than sand — snow.jpg reads chunky at sand scale. */
const SNOW_GRAIN_DENSITY = 0.22
const SURFACE_SEGMENTS = 512
const SAND_SEGMENTS = 64

/** Plateau height of the sand island the arena sits on. */
export const ISLAND_TOP_Y = 0.42
/**
 * How far above the sand plateau the concrete deck / steel / tanks sit.
 * Keeps dune noise from poking through the wet slab.
 */
export const DECK_CLEARANCE = 0.62
/** Seabed depth under open water. */
const SEABED_Y = -0.45
/** Mean water height (between island top and seabed). */
const WATER_Y = 0.0
/** How far the beach slopes out past the steel quay. */
const BEACH_WIDTH = 5.4
/** Corner fillet on the sand island — keeps a clear quad with soft arcs. */
const ISLAND_CORNER_R = 2.35

export interface SeaSystem {
  mesh: THREE.Object3D
  /** World Y of the island plateau (arena / steel sit here). */
  islandTopY: number
  /** Swap outer beach + shoal to snow when the arena has snow tiles. */
  setSnowBeach: (enabled: boolean) => void
  update: (camera: THREE.Camera) => void
  dispose: () => void
}

/** Shoreline wobble — keeps the quad, breaks the perfect outline. */
function edgeWarp(x: number, z: number): number {
  return (
    Math.sin(x * 0.62 + z * 0.41) * 0.38 +
    Math.sin(x * 1.28 - z * 0.92) * 0.24 +
    Math.sin(x * 2.15 + z * 1.65) * 0.14 +
    Math.sin(x * 3.4 - z * 2.8) * 0.08
  )
}

/**
 * Distance whose iso-contours are axis-aligned squares with circular fillets,
 * then lightly warped so the beach edge reads irregular.
 */
function islandDist(x: number, z: number, quayHalf: number): number {
  const ax = Math.abs(x)
  const az = Math.abs(z)
  const r = Math.min(ISLAND_CORNER_R, quayHalf * 0.45)
  const inner = quayHalf - r
  let d: number
  if (ax > inner && az > inner) {
    d = inner + Math.hypot(ax - inner, az - inner)
  } else {
    d = Math.max(ax, az)
  }
  return d - edgeWarp(x, z)
}

/** Smooth beach falloff from the quay into the seabed. */
function islandHeight(x: number, z: number, quayHalf: number): number {
  const d = islandDist(x, z, quayHalf)
  const n =
    Math.sin(x * 0.55 + z * 0.31) * 0.016 +
    Math.sin(x * 1.1 - z * 0.85) * 0.01 +
    Math.sin(x * 2.3 + z * 1.6) * 0.006
  if (d <= quayHalf) return ISLAND_TOP_Y + n * 0.01
  if (d >= quayHalf + BEACH_WIDTH) return SEABED_Y
  const t = (d - quayHalf) / BEACH_WIDTH
  // Smootherstep — longer ease through the waterline, less of a cliff.
  const s = t * t * t * (t * (t * 6 - 15) + 10)
  return THREE.MathUtils.lerp(ISLAND_TOP_Y, SEABED_Y, s) + n * (1 - s) * 0.28
}

/** Chebyshev distance where the beach crosses the waterline. */
function shoreDistance(quayHalf: number): number {
  let lo = quayHalf
  let hi = quayHalf + BEACH_WIDTH
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2
    const h = islandHeight(mid, 0, quayHalf)
    if (h > WATER_Y) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

export function createSea(options: {
  size: number
  quayHalf: number
  sunDirection: THREE.Vector3
}): SeaSystem {
  const { size, quayHalf, sunDirection } = options
  const shore = shoreDistance(quayHalf)

  const group = new THREE.Group()
  group.name = 'sea'

  // ---- Sand island ---------------------------------------------------
  const sandLoader = new THREE.TextureLoader()
  const sandMap = sandLoader.load('images/sand.jpg')
  sandMap.colorSpace = THREE.SRGBColorSpace
  sandMap.wrapS = sandMap.wrapT = THREE.RepeatWrapping
  sandMap.anisotropy = 4
  sandMap.repeat.set(size * SAND_GRAIN_DENSITY, size * SAND_GRAIN_DENSITY)

  const sandNormal = sandLoader.load('images/sand_normal.jpg')
  sandNormal.wrapS = sandNormal.wrapT = THREE.RepeatWrapping
  sandNormal.anisotropy = 4
  sandNormal.repeat.copy(sandMap.repeat)

  const sandMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: sandMap,
    normalMap: sandNormal,
    normalScale: new THREE.Vector2(0.22, 0.22),
    roughness: 0.96,
    metalness: 0,
    fog: false,
    vertexColors: true,
    // Soft fill — beach stays warm; underwater verts are darkened below.
    emissive: new THREE.Color(0x2e2418),
    emissiveIntensity: 0.12,
  })

  const sandGeometry = new THREE.PlaneGeometry(
    size,
    size,
    SAND_SEGMENTS,
    SAND_SEGMENTS,
  )
  sandGeometry.rotateX(-Math.PI / 2)
  const shoreHeights = new Float32Array(sandGeometry.attributes.position.count)
  {
    const pos = sandGeometry.attributes.position
    const colors = new Float32Array(pos.count * 3)
    const dry = new THREE.Color(0xe8d4a8)
    const wet = new THREE.Color(0xd4bc8e)
    const tmp = new THREE.Color()
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const z = pos.getZ(i)
      const y = islandHeight(x, z, quayHalf)
      pos.setY(i, y)
      shoreHeights[i] = y
      // Height wetness only — keep underwater sand warm so the shoal reads.
      const above = THREE.MathUtils.smoothstep(y, WATER_Y - 0.2, WATER_Y + 0.1)
      tmp.copy(wet).lerp(dry, above)
      tmp.toArray(colors, i * 3)
    }
    pos.needsUpdate = true
    sandGeometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    sandGeometry.computeVertexNormals()
  }
  const sand = new THREE.Mesh(sandGeometry, sandMaterial)
  sand.name = 'sand'
  sand.receiveShadow = true
  sand.castShadow = false
  sand.frustumCulled = false
  sand.renderOrder = 0
  group.add(sand)

  // ---- Seascape water mesh -------------------------------------------
  const uniforms = {
    uTime: { value: 0 },
    uShore: { value: shore },
    uQuayHalf: { value: quayHalf },
    uCornerR: { value: ISLAND_CORNER_R },
    uSunDir: { value: sunDirection.clone().normalize() },
    uEye: { value: new THREE.Vector3(0, 24, 8) },
    uSandMap: { value: sandMap },
    uSandRepeat: { value: sandMap.repeat.clone() },
    uSeaSize: { value: size },
    // How many octaves of the wave field are evaluated per vertex.
    // Four is the original detail level; three is the default because the
    // finest octave costs a measurable share of the frame on high-resolution
    // displays while adding little that reads at play distance.
    uOctaves: { value: 3 },
    uBeachSnow: { value: 0 },
  }

  let snowBeach = false
  let snowMap: THREE.Texture<HTMLImageElement> | undefined
  let snowNormal: THREE.Texture<HTMLImageElement> | undefined

  const ensureSnowMaps = () => {
    if (snowMap && snowNormal) return
    const loader = new THREE.TextureLoader()
    const snowRepeat = new THREE.Vector2(
      size * SNOW_GRAIN_DENSITY,
      size * SNOW_GRAIN_DENSITY,
    )
    snowMap = loader.load('images/snow.jpg')
    snowMap.colorSpace = THREE.SRGBColorSpace
    snowMap.wrapS = snowMap.wrapT = THREE.RepeatWrapping
    snowMap.anisotropy = 4
    snowMap.repeat.copy(snowRepeat)
    snowNormal = loader.load('images/snow_normal.jpg')
    snowNormal.wrapS = snowNormal.wrapT = THREE.RepeatWrapping
    snowNormal.anisotropy = 4
    snowNormal.repeat.copy(snowRepeat)
  }

  const paintShoreColors = (asSnow: boolean) => {
    const colors = sandGeometry.attributes.color as THREE.BufferAttribute
    const dry = new THREE.Color(asSnow ? 0xf0f4fa : 0xe8d4a8)
    const wet = new THREE.Color(asSnow ? 0xc5d0de : 0xd4bc8e)
    const tmp = new THREE.Color()
    for (let i = 0; i < shoreHeights.length; i++) {
      const above = THREE.MathUtils.smoothstep(
        shoreHeights[i],
        WATER_Y - 0.2,
        WATER_Y + 0.1,
      )
      tmp.copy(wet).lerp(dry, above)
      colors.setXYZ(i, tmp.r, tmp.g, tmp.b)
    }
    colors.needsUpdate = true
  }

  const waterMaterial = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: sea.vertexShader,
    fragmentShader: sea.fragmentShader,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  })

  const waterGeometry = new THREE.PlaneGeometry(
    size,
    size,
    SURFACE_SEGMENTS,
    SURFACE_SEGMENTS,
  )
  waterGeometry.rotateX(-Math.PI / 2)
  const water = new THREE.Mesh(waterGeometry, waterMaterial)
  water.name = 'sea-surface'
  water.position.y = WATER_Y
  water.frustumCulled = false
  water.renderOrder = 2
  group.add(water)

  // Beach rubble — aquarium-style shapes, procedural stone maps.
  const rocks = createBeachRocks({
    quayHalf,
    beachWidth: BEACH_WIDTH,
    islandDist: (x, z) => islandDist(x, z, quayHalf),
    islandHeight: (x, z) => islandHeight(x, z, quayHalf),
  })
  group.add(rocks.group)

  // Near-shore clutter — swim rings / buoys just past the waterline (in view).
  const floats = createSeaFloats({
    quayHalf,
    beachWidth: BEACH_WIDTH,
    seaSize: size,
    shore,
    islandDist: (x, z) => islandDist(x, z, quayHalf),
  })
  group.add(floats.group)

  let elapsed = 0

  return {
    mesh: group,
    islandTopY: ISLAND_TOP_Y,
    setSnowBeach(enabled) {
      if (enabled === snowBeach) return
      snowBeach = enabled
      if (enabled) {
        ensureSnowMaps()
        sandMaterial.map = snowMap!
        sandMaterial.normalMap = snowNormal!
        // Stronger relief than sand — fine tiling keeps it from reading chunky.
        sandMaterial.normalScale.set(2.0, 2.0)
        sandMaterial.roughness = 0.88
        sandMaterial.emissive.set(0x141c24)
        sandMaterial.emissiveIntensity = 0.06
        uniforms.uSandMap.value = snowMap!
        uniforms.uSandRepeat.value.copy(snowMap!.repeat)
        uniforms.uBeachSnow.value = 1
        // Tropical clutter reads wrong on a snow shore.
        floats.group.visible = false
      } else {
        sandMaterial.map = sandMap
        sandMaterial.normalMap = sandNormal
        sandMaterial.normalScale.set(0.22, 0.22)
        sandMaterial.roughness = 0.96
        sandMaterial.emissive.set(0x2e2418)
        sandMaterial.emissiveIntensity = 0.12
        uniforms.uSandMap.value = sandMap
        uniforms.uSandRepeat.value.copy(sandMap.repeat)
        uniforms.uBeachSnow.value = 0
        floats.group.visible = true
      }
      sandMaterial.needsUpdate = true
      paintShoreColors(enabled)
    },
    update(camera) {
      elapsed += 1 / 60
      uniforms.uTime.value = elapsed
      uniforms.uEye.value.copy(camera.position)
      floats.update()
    },
    dispose() {
      floats.dispose()
      rocks.dispose()
      sandGeometry.dispose()
      sandMaterial.dispose()
      sandMap.dispose()
      sandNormal.dispose()
      snowMap?.dispose()
      snowNormal?.dispose()
      waterGeometry.dispose()
      waterMaterial.dispose()
    },
  }
}
