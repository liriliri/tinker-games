import * as THREE from 'three'
import {
  createMazeWorld,
  createWallMaterial,
  loadBallMazeTextures,
  type BallMazeTextures,
} from './materials'
import {
  braidMaze,
  BRAID_CHANCE,
  generateSquareMaze,
  pickLevelLayout,
} from './maze'
import { getPreviewMaze } from './thumbnail'
import type { ModelParameters } from '../../models/types'

const parameters: ModelParameters = {
  level: {
    label: 'Level',
    initial: 1,
    min: 1,
    max: 12,
    step: 1,
  },
  braidChance: {
    label: 'Braid',
    initial: BRAID_CHANCE,
    min: 0,
    max: 0.5,
    step: 0.05,
  },
}

let cachedTextures: BallMazeTextures | undefined
function getSharedTextures() {
  return (cachedTextures ??= loadBallMazeTextures(4))
}

export async function createBallMazePreview(options?: {
  level?: number
  braidChance?: number
}) {
  const level = Math.max(1, Math.round(Number(options?.level ?? 1)))
  const braid = Math.min(
    0.5,
    Math.max(0, Number(options?.braidChance ?? BRAID_CHANCE)),
  )
  const useDefault = level === 1 && braid === BRAID_CHANCE
  const { maze, layout } = useDefault
    ? getPreviewMaze()
    : (() => {
        const grid = generateSquareMaze(9 + level * 2)
        braidMaze(grid, braid)
        return { maze: grid, layout: pickLevelLayout(grid) }
      })()
  const dim = maze.dimension
  const textures = getSharedTextures()
  const root = new THREE.Group()

  // The maze generator/meshes are authored Z-up; rotate into preview's Y-up space.
  const world = new THREE.Group()
  world.rotation.x = -Math.PI / 2
  const half = (dim - 1) / 2
  world.position.set(-half, 0, half)
  root.add(world)

  const wallMaterial = createWallMaterial(textures)
  const meshes = createMazeWorld({
    maze,
    layout,
    textures,
    wallMaterial,
    grassScale: 1.8,
    grassRepeatScale: 0.45,
  })
  world.add(
    meshes.mazeMesh,
    meshes.wallContactMesh,
    meshes.grassMesh,
    meshes.planeMesh,
    meshes.ballMesh,
  )

  const lights = new THREE.Group()
  lights.add(new THREE.AmbientLight(0xffffff, 0.75))
  const sun = new THREE.DirectionalLight(0xfff4e0, 2.0)
  sun.position.set(-9, 12, 6)
  lights.add(sun, sun.target)
  const fill = new THREE.DirectionalLight(0xc8dcf8, 0.6)
  fill.position.set(8, 7, -6)
  lights.add(fill)
  root.add(lights)

  const pad = dim * 0.5 + 1.5
  const bounds = new THREE.Box3(
    new THREE.Vector3(-pad, -0.2, -pad),
    new THREE.Vector3(pad, 1.3, pad),
  )

  function dispose() {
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
