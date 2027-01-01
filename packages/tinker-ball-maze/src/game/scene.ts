import * as THREE from 'three'
import type { MeshPhongNodeMaterial, WebGPURenderer } from 'three/webgpu'
import {
  createMazeWorld,
  createWallMaterial,
  loadBallMazeTextures,
  type BallMazeTextures,
  type MazeWorldMeshes,
} from 'tinker-share/scenes/ball-maze'
import {
  BALL_RADIUS,
  CAMERA_LIGHT_HEIGHT,
  ENV_MAP_MOVE_THRESHOLD,
  ENV_MAP_UPDATE_INTERVAL_MS,
  getCameraDistance,
  getShadowCameraSpan,
  PLAY_LIGHT_INTENSITY,
} from './constants'
import type { LevelLayout, MazeGrid } from './maze'

export type GameTextures = BallMazeTextures
export type LevelMeshes = MazeWorldMeshes

export function loadGameTextures(anisotropy: number): GameTextures {
  return loadBallMazeTextures(anisotropy)
}

export { createWallMaterial }

function disposeMesh(scene: THREE.Scene, mesh: THREE.Mesh) {
  scene.remove(mesh)
  mesh.geometry.dispose()

  const material = mesh.material
  if (Array.isArray(material)) {
    material.forEach((entry) => entry.dispose())
    return
  }
  material.dispose()
}

export function disposeLevelMeshes(scene: THREE.Scene, meshes: LevelMeshes) {
  // The wall material is shared by every level, so only its geometry goes.
  scene.remove(meshes.mazeMesh)
  meshes.mazeMesh.geometry.dispose()
  meshes.mazeMesh.dispose()
  meshes.wallContactMesh.dispose()

  disposeMesh(scene, meshes.wallContactMesh)
  disposeMesh(scene, meshes.grassMesh)
  disposeMesh(scene, meshes.planeMesh)
  disposeMesh(scene, meshes.ballMesh)
}

type BuildLevelArgs = {
  scene: THREE.Scene
  maze: MazeGrid
  layout: LevelLayout
  textures: GameTextures
  wallMaterial: MeshPhongNodeMaterial
  envMap: THREE.Texture
  camera: THREE.PerspectiveCamera
  light: THREE.PointLight
}

export function buildLevelScene(args: BuildLevelArgs): LevelMeshes {
  const { scene, maze, layout, textures, wallMaterial, envMap, camera, light } =
    args

  camera.aspect = window.innerWidth / window.innerHeight
  camera.updateProjectionMatrix()
  placeCameraAndLight(layout, camera, light)

  const meshes = createMazeWorld({ maze, layout, textures, wallMaterial, envMap })
  scene.add(
    meshes.ballMesh,
    meshes.mazeMesh,
    meshes.wallContactMesh,
    meshes.grassMesh,
    meshes.planeMesh,
  )
  return meshes
}

export class BallReflection {
  private lastUpdateAt = -Infinity
  private lastX = 0
  private lastY = 0

  lastCostMs = 0

  reset() {
    this.lastUpdateAt = -Infinity
    this.lastCostMs = 0
  }

  update(
    ballMesh: THREE.Mesh,
    renderer: WebGPURenderer,
    scene: THREE.Scene,
    envCamera: THREE.CubeCamera,
  ) {
    const x = ballMesh.position.x
    const y = ballMesh.position.y
    const moved =
      Math.hypot(x - this.lastX, y - this.lastY) > ENV_MAP_MOVE_THRESHOLD

    const now = performance.now()
    const elapsed = now - this.lastUpdateAt
    if (
      elapsed < ENV_MAP_UPDATE_INTERVAL_MS ||
      (Number.isFinite(elapsed) && !moved)
    ) {
      this.lastCostMs = 0
      return
    }

    this.lastUpdateAt = now
    this.lastX = x
    this.lastY = y

    ballMesh.visible = false
    envCamera.position.copy(ballMesh.position)
    const start = performance.now()
    envCamera.update(renderer, scene)
    this.lastCostMs = performance.now() - start
    ballMesh.visible = true
  }
}

export function rollBallMesh(
  ballMesh: THREE.Mesh,
  stepX: number,
  stepY: number,
) {
  const distance = Math.hypot(stepX, stepY)
  if (distance <= 0) return

  const rollAxis = new THREE.Vector3(-stepY, stepX, 0).normalize()
  ballMesh.rotateOnWorldAxis(rollAxis, distance / BALL_RADIUS)
}

function placeCameraAndLight(
  layout: LevelLayout,
  camera: THREE.PerspectiveCamera,
  light: THREE.PointLight,
) {
  light.intensity = PLAY_LIGHT_INTENSITY
  light.position.set(layout.startX, layout.startY, CAMERA_LIGHT_HEIGHT)
  camera.position.set(layout.startX, layout.startY, getCameraDistance())
}

function placeSideLight(
  x: number,
  y: number,
  sideLight: THREE.DirectionalLight,
  sideLightTarget: THREE.Object3D,
) {
  sideLight.position.set(x - 9, y + 6, 12)
  sideLightTarget.position.set(x, y, 0.5)
}

export function setInitialSceneLighting(
  layout: LevelLayout,
  camera: THREE.PerspectiveCamera,
  light: THREE.PointLight,
  sideLight: THREE.DirectionalLight,
  sideLightTarget: THREE.Object3D,
) {
  placeCameraAndLight(layout, camera, light)
  placeSideLight(layout.startX, layout.startY, sideLight, sideLightTarget)
}

export function updateFollowLighting(
  ballMesh: THREE.Mesh,
  camera: THREE.PerspectiveCamera,
  light: THREE.PointLight,
  sideLight: THREE.DirectionalLight,
  sideLightTarget: THREE.Object3D,
) {
  const targetZ = getCameraDistance()
  camera.position.x += (ballMesh.position.x - camera.position.x) * 0.1
  camera.position.y += (ballMesh.position.y - camera.position.y) * 0.1
  camera.position.z += (targetZ - camera.position.z) * 0.1

  light.position.x = camera.position.x
  light.position.y = camera.position.y
  light.position.z = CAMERA_LIGHT_HEIGHT

  placeSideLight(
    ballMesh.position.x,
    ballMesh.position.y,
    sideLight,
    sideLightTarget,
  )
}

export function updateShadowCamera(
  sideLight: THREE.DirectionalLight,
  aspect: number,
) {
  const span = getShadowCameraSpan(aspect)
  const shadowCamera = sideLight.shadow.camera
  shadowCamera.left = -span
  shadowCamera.right = span
  shadowCamera.top = span
  shadowCamera.bottom = -span
  shadowCamera.updateProjectionMatrix()
}
