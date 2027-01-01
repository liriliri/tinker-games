import * as THREE from 'three'
import { createBaker } from '../../lib/textures/bakeTexture'
import { createWetConcreteMaterial } from '../../shaders/surfaces/wetConcrete.tsl'
import { leaf } from '../../textures/masks/leaf'
import { wetness } from '../../textures/masks/wetness'
import { brick } from '../../textures/materials/brick'
import { pouredConcrete } from '../../textures/materials/pouredConcrete'
import { slab } from '../../textures/materials/slab'
import { steel } from '../../textures/materials/steel'
import { rock } from '../../textures/terrain/rock'
import { snow as snowTexture } from '../../textures/terrain/snow'
import { seaDetail } from '../../textures/water/seaDetail'
import {
  buildBorderRail,
  collectRiverCurbSpans,
  fillForestInstances,
  hasSnowCells,
} from './builder'
import {
  BRICK_GRID,
  BRICK_SIZE,
  FIELD_BLOCKS,
  FIELD_SIZE,
  HALF_FIELD,
  STEEL_GRID,
  STEEL_SIZE,
} from './constants'
import { createWetGroundSystem } from './environment/puddles'
import { createSea, DECK_CLEARANCE, ISLAND_TOP_Y } from './environment/sea'
import { cellToWorld, TankBattlefieldLayout } from './layout'
import {
  brickTintRgb,
  buildSnowWallCells,
  concreteMaterialParameters,
  createBrickGeometry,
  createBrickMaterial,
  createRiverCurbGeometry,
  createRiverCurbMaterial,
  createRiverFloorMaterial,
  createRiverMaterial,
  createSnowGeometry,
  createSnowMaskTexture,
  createSnowMaterial,
  createSteelGeometry,
  createSteelMaterial,
  createTreeGeometry,
  createTreeMaterial,
  RIVER_DEPTH,
  RIVER_WATER_OFFSET,
} from './models'
import { formatStageNumber, STAGES, type StageDefinition } from './stages'
import type { ModelParameters } from '../../models/types'

const SEA_SIZE = 36
const SUN_POSITION = new THREE.Vector3(11, 13, 7)

const stageChoices = Object.fromEntries(
  STAGES.map((_, index) => [`Stage ${formatStageNumber(index + 1)}`, index + 1]),
)

const parameters: ModelParameters = {
  stage: {
    label: 'Stage',
    initial: 'Stage 01',
    choices: stageChoices,
  },
}

let cachedBake: ReturnType<typeof createBaker> | undefined
function getBaker() {
  return (cachedBake ??= createBaker(
    () =>
      new Worker(new URL('../../preview/texture.worker.ts', import.meta.url), {
        type: 'module',
      }),
  ))
}

function loadSharedTextures() {
  const bake = getBaker()
  return Promise.all([
    bake(pouredConcrete),
    bake(slab),
    bake(brick),
    bake(steel),
    bake(leaf),
    bake(rock),
    bake(wetness, { size: 256, seed: 42 }),
  ]).then(([concrete, border, walls, steelWalls, foliage, stone, wet]) => {
    const curb = {
      map: stone.result.map.clone(),
      normalMap: stone.result.normalMap.clone(),
      roughnessMap: stone.result.roughnessMap.clone(),
    }
    for (const texture of Object.values(curb)) texture.needsUpdate = true
    return {
      concrete: concrete.result,
      border: border.result,
      walls: walls.result,
      steelWalls: steelWalls.result,
      foliage: foliage.result,
      stone: stone.result,
      curb,
      // Shared across stage previews; wetSystem.dispose must not free it.
      wetGround: { result: wet.result, dispose: () => {} },
    }
  })
}

let sharedTexturesPromise: ReturnType<typeof loadSharedTextures> | undefined
function getSharedTextures() {
  return (sharedTexturesPromise ??= loadSharedTextures().catch((error) => {
    sharedTexturesPromise = undefined
    throw error
  }))
}

export async function createTankBattlefieldPreview(
  input?: StageDefinition | { stage?: number },
) {
  const stage: StageDefinition =
    input && 'map' in input
      ? input
      : STAGES[
          Math.min(
            STAGES.length - 1,
            Math.max(0, Math.round(Number(input?.stage ?? 1)) - 1),
          )
        ]
  const textures = await getSharedTextures()
  const seaDetailPromise = getBaker()(seaDetail).then(({ result }) => result)

  const root = new THREE.Group()
  const layout = TankBattlefieldLayout.fromStage(stage)
  const matrix = new THREE.Matrix4()
  const identityQuat = new THREE.Quaternion()
  const color = new THREE.Color()

  // Lights matching BattleScene
  root.add(new THREE.AmbientLight(0xa8b8c8, 0.22))
  root.add(new THREE.HemisphereLight(0xc8dcff, 0x3e3226, 0.62))
  const sun = new THREE.DirectionalLight(0xffe2c0, 2.4)
  sun.position.copy(SUN_POSITION)
  root.add(sun, sun.target)
  const fill = new THREE.DirectionalLight(0xa8c4ff, 0.38)
  fill.position.set(-7, 9, -11)
  root.add(fill)
  const rim = new THREE.DirectionalLight(0x7ea2ff, 0.48)
  rim.position.set(-11, 7, 5)
  root.add(rim)

  const wetSystem = createWetGroundSystem(FIELD_SIZE, textures.wetGround)
  const quayHalf = HALF_FIELD + 0.55
  const sea = createSea({
    detail: seaDetailPromise,
    size: SEA_SIZE,
    rockMaps: textures.stone,
    quayHalf,
    sunDirection: SUN_POSITION,
  })
  root.add(sea.mesh)

  const sandTop = sea.islandTopY ?? ISLAND_TOP_Y
  const groundY = sandTop + DECK_CLEARANCE

  const arenaMaterial = createWetConcreteMaterial(
    concreteMaterialParameters(textures.concrete, {
      repeat: 6,
      color: 0xd0d5dc,
      exclusive: true,
    }),
    wetSystem.uniforms,
  )
  const arena = new THREE.Mesh(
    new THREE.PlaneGeometry(FIELD_SIZE, FIELD_SIZE),
    arenaMaterial,
  )
  arena.rotation.x = -Math.PI / 2
  arena.position.y = groundY + 0.01
  arena.receiveShadow = true
  root.add(arena)

  buildBorderRail(root, textures.border, groundY)

  // Bricks
  const brickMesh = new THREE.InstancedMesh(
    createBrickGeometry(),
    createBrickMaterial(textures.walls),
    BRICK_GRID * BRICK_GRID,
  )
  let brickCount = 0
  for (let index = 0; index < BRICK_GRID * BRICK_GRID; index += 1) {
    if (!layout.bricks[index]) continue
    const rect = layout.brickRect(index)
    const scaleY = 0.96 + ((index * 19) % 5) * 0.012
    const world = cellToWorld(rect.x + BRICK_SIZE / 2, rect.y + BRICK_SIZE / 2)
    matrix.compose(
      new THREE.Vector3(world.x, groundY + (BRICK_SIZE / 2) * scaleY, world.z),
      identityQuat,
      new THREE.Vector3(1, scaleY, 1),
    )
    brickMesh.setMatrixAt(brickCount, matrix)
    const [r, g, b] = brickTintRgb(index)
    color.setRGB(r, g, b)
    brickMesh.setColorAt(brickCount, color)
    brickCount += 1
  }
  brickMesh.count = brickCount
  brickMesh.instanceMatrix.needsUpdate = true
  if (brickMesh.instanceColor) brickMesh.instanceColor.needsUpdate = true
  root.add(brickMesh)

  // Steel
  const steelMesh = new THREE.InstancedMesh(
    createSteelGeometry(),
    createSteelMaterial(textures.steelWalls),
    STEEL_GRID * STEEL_GRID,
  )
  let steelCount = 0
  for (let index = 0; index < STEEL_GRID * STEEL_GRID; index += 1) {
    if (!layout.steels[index]) continue
    const rect = layout.steelRect(index)
    const world = cellToWorld(rect.x + STEEL_SIZE / 2, rect.y + STEEL_SIZE / 2)
    matrix.compose(
      new THREE.Vector3(world.x, groundY + STEEL_SIZE / 2, world.z),
      identityQuat,
      new THREE.Vector3(1, 1, 1),
    )
    steelMesh.setMatrixAt(steelCount, matrix)
    const shade = 0.92 + ((index * 29) % 7) * 0.02
    color.setRGB(shade, shade, shade)
    steelMesh.setColorAt(steelCount, color)
    steelCount += 1
  }
  steelMesh.count = steelCount
  steelMesh.instanceMatrix.needsUpdate = true
  if (steelMesh.instanceColor) steelMesh.instanceColor.needsUpdate = true
  root.add(steelMesh)

  // River trough + curbs
  const underlay = new THREE.Mesh(
    new THREE.PlaneGeometry(FIELD_SIZE + 0.04, FIELD_SIZE + 0.04),
    createRiverFloorMaterial(textures.concrete),
  )
  underlay.rotation.x = -Math.PI / 2
  underlay.position.y = Math.max(groundY - RIVER_DEPTH, sandTop + 0.08)
  underlay.receiveShadow = true
  root.add(underlay)

  const curbSpans = collectRiverCurbSpans(layout)
  const riverWallMesh = new THREE.InstancedMesh(
    createRiverCurbGeometry(),
    createRiverCurbMaterial(textures.curb),
    curbSpans.length,
  )
  const curbY = groundY + 0.01
  curbSpans.forEach((span, index) => {
    matrix.compose(
      new THREE.Vector3(span.x, curbY, span.z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, span.rotY, 0)),
      new THREE.Vector3(span.length, 1, 1),
    )
    riverWallMesh.setMatrixAt(index, matrix)
  })
  riverWallMesh.instanceMatrix.needsUpdate = true
  root.add(riverWallMesh)

  // Trees
  const hasSnow = hasSnowCells(layout)
  const treeFoliage = createTreeMaterial(textures.foliage)
  const treeMesh = new THREE.InstancedMesh(
    createTreeGeometry(),
    treeFoliage.material,
    FIELD_BLOCKS * FIELD_BLOCKS * 9,
  )
  fillForestInstances(treeMesh, layout, groundY, hasSnow)
  treeFoliage.setSnowCovered(hasSnow)
  treeFoliage.uniforms.uLightDirection.value.copy(SUN_POSITION).normalize()
  root.add(treeMesh)

  wetSystem.setRiverCells(layout.rivers)
  wetSystem.setSnowCells(layout.snows)

  const riverWater = createRiverMaterial(SUN_POSITION, FIELD_SIZE)
  riverWater.uniforms.uRiverMask.value = wetSystem.uniforms.uRiverMask.value
  riverWater.uniforms.uMaskScale.value = wetSystem.uniforms.uMaskScale.value
  riverWater.uniforms.uRiverCut.value = wetSystem.uniforms.uRiverCut.value
  if (wetSystem.uniforms.uRiverCut.value > 0.5) {
    const riverWaterGeo = new THREE.PlaneGeometry(
      FIELD_SIZE + 0.02,
      FIELD_SIZE + 0.02,
      FIELD_BLOCKS * 4,
      FIELD_BLOCKS * 4,
    )
    riverWaterGeo.rotateX(-Math.PI / 2)
    const riverMesh = new THREE.Mesh(riverWaterGeo, riverWater.material)
    riverMesh.position.y = groundY + RIVER_WATER_OFFSET
    riverMesh.receiveShadow = true
    riverMesh.renderOrder = 2
    root.add(riverMesh)
  }

  let snowMaps: ReturnType<typeof snowTexture.create> | undefined
  let snowMask: THREE.Texture | undefined
  sea.setSnowBeach(hasSnow)
  if (hasSnow) {
    snowMask = createSnowMaskTexture(layout.snows, buildSnowWallCells(layout))
    wetSystem.setSnowMask(snowMask)
    snowMaps = snowTexture.create()
    const snowMaterial = createSnowMaterial(
      snowMaps,
      snowMask,
      FIELD_SIZE,
      wetSystem.snowRutUniforms,
    )
    const snow = new THREE.Mesh(createSnowGeometry(), snowMaterial)
    snow.position.y = groundY + 0.025
    snow.receiveShadow = true
    snow.renderOrder = 1
    root.add(snow)
  }

  const bounds = new THREE.Box3(
    new THREE.Vector3(-HALF_FIELD - 4.5, groundY - 0.5, -HALF_FIELD - 4.5),
    new THREE.Vector3(HALF_FIELD + 4.5, groundY + 2.5, HALF_FIELD + 4.5),
  )

  function dispose() {
    wetSystem.dispose()
    sea.dispose()
    riverWater.dispose()
    snowMask?.dispose()
    if (snowMaps) {
      for (const value of Object.values(snowMaps)) {
        if (value instanceof THREE.Texture) value.dispose()
      }
    }
    const geometries = new Set<THREE.BufferGeometry>()
    const materials = new Set<THREE.Material>()
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return
      if (object instanceof THREE.InstancedMesh) object.dispose()
      geometries.add(object.geometry)
      const list = Array.isArray(object.material)
        ? object.material
        : [object.material]
      for (const mat of list) materials.add(mat)
    })
    for (const geo of geometries) geo.dispose()
    for (const mat of materials) mat.dispose()
  }

  return { root, bounds, anchors: {}, animations: {}, parameters, dispose }
}
