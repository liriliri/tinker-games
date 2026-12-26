import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { brickWall } from 'tinker-share/textures/materials/brickWall'
import { wornMetal } from 'tinker-share/textures/materials/wornMetal'
import { cobblestone } from 'tinker-share/textures/road/cobblestone'
import { grassGround } from 'tinker-share/textures/terrain/grassGround'
import type { PhotoSurface } from 'tinker-share/textures/types'
import {
  BALL_RADIUS,
  BALL_SEGMENT_HEIGHT,
  BALL_SEGMENT_WIDTH,
  CAMERA_LIGHT_HEIGHT,
  ENV_MAP_MOVE_THRESHOLD,
  ENV_MAP_UPDATE_INTERVAL_MS,
  getShadowCameraSpan,
  PLAY_LIGHT_INTENSITY,
  getCameraDistance,
} from './constants'
import type { LevelLayout, MazeGrid } from './maze'

export type GameTextures = {
  metal: PhotoSurface
  floor: PhotoSurface
  grass: PhotoSurface
  brick: PhotoSurface
}

export type LevelMeshes = {
  ballMesh: THREE.Mesh
  mazeMesh: THREE.InstancedMesh
  wallContactMesh: THREE.InstancedMesh
  grassMesh: THREE.Mesh
  planeMesh: THREE.Mesh
}

function configureRepeatTexture(texture: THREE.Texture, repeat: number) {
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(repeat, repeat)
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
}

function configureRepeat(surface: PhotoSurface, repeat: number) {
  configureRepeatTexture(surface.map, repeat)
  configureRepeatTexture(surface.normalMap, repeat)
}

export function loadGameTextures(anisotropy: number): GameTextures {
  const options = { anisotropy }
  return {
    metal: wornMetal.create(options),
    floor: cobblestone.create(options),
    grass: grassGround.create(options),
    brick: brickWall.create(options),
  }
}

export function createWallMaterial(textures: GameTextures) {
  configureRepeat(textures.brick, 0.5)

  const material = new THREE.MeshPhongMaterial({
    map: textures.brick.map,
    normalMap: textures.brick.normalMap,
    normalScale: new THREE.Vector2(2.7, 2.7),
    specular: 0x24201d,
    shininess: 18,
    color: 0xf2ebe2,
  })
  material.customProgramCacheKey = () => 'wall-phong-relief'
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
varying vec3 vWallWorldPos;
varying vec3 vWallWorldNormal;`,
    )
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
vec4 wallWorldPos = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  wallWorldPos = instanceMatrix * wallWorldPos;
#endif
vWallWorldPos = (modelMatrix * wallWorldPos).xyz;
vWallWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`,
    )
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
varying vec3 vWallWorldPos;
varying vec3 vWallWorldNormal;

vec2 wallOrientedMapUv(vec2 defaultUv) {
  if (abs(vWallWorldNormal.z) < 0.6) {
    if (abs(vWallWorldNormal.x) > abs(vWallWorldNormal.y)) {
      return vec2(vWallWorldPos.y, vWallWorldPos.z) * 0.5;
    }
    return vec2(vWallWorldPos.x, vWallWorldPos.z) * 0.5;
  }
  return defaultUv;
}`,
    )
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D(map, wallOrientedMapUv(vMapUv));
  #ifdef DECODE_VIDEO_TEXTURE
    sampledDiffuseColor = sRGBTransferEOTF(sampledDiffuseColor);
  #endif
  diffuseColor *= sampledDiffuseColor;
#endif`,
    )
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      THREE.ShaderChunk.normal_fragment_begin.replace(
        'vNormalMapUv',
        'wallOrientedMapUv(vNormalMapUv)',
      ),
    )
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      THREE.ShaderChunk.normal_fragment_maps.replace(
        'vec3 mapN = texture2D( normalMap, vNormalMapUv )',
        'vec3 mapN = texture2D( normalMap, wallOrientedMapUv(vNormalMapUv) )',
      ),
    )
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
float baseContact = 1.0 - smoothstep(0.0, 0.1, vWallWorldPos.z);
diffuseColor.rgb *= mix(1.0, 0.4, baseContact);
float topFace = smoothstep(0.6, 0.92, vWallWorldNormal.z);
diffuseColor.rgb *= mix(1.0, 0.84, topFace);`,
    )
  }
  return material
}

function createBallMaterial(textures: GameTextures, envMap: THREE.Texture) {
  const material = new THREE.MeshStandardMaterial({
    map: textures.metal.map,
    color: 0xffffff,
    emissive: 0x241a12,
    emissiveIntensity: 0.22,
    metalness: 0.55,
    roughness: 0.32,
    normalMap: textures.metal.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    envMap,
    envMapIntensity: 0.82,
  })
  material.customProgramCacheKey = () => 'bright-metal-ball'
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
diffuseColor.rgb = min(diffuseColor.rgb * 1.28 + vec3(0.035), vec3(1.0));`,
    )
  }
  return material
}

function generateMazeMeshes(
  field: MazeGrid,
  wallMaterial: THREE.MeshPhongMaterial,
) {
  const walls: THREE.Vector2[] = []

  for (let i = 0; i < field.dimension; i++) {
    for (let j = 0; j < field.dimension; j++) {
      if (!field[i][j]) {
        continue
      }

      walls.push(new THREE.Vector2(i, j))
    }
  }

  const wallHeight = 1.12
  const geometry = new RoundedBoxGeometry(1.02, 1.02, wallHeight, 1, 0.045)
  geometry.translate(0, 0, wallHeight / 2)

  const mazeMesh = new THREE.InstancedMesh(
    geometry,
    wallMaterial,
    Math.max(walls.length, 1),
  )
  mazeMesh.count = walls.length

  const matrix = new THREE.Matrix4()
  walls.forEach(({ x, y }, index) => {
    // Keep most wall tops level and scatter stable height variations by cell.
    const variation =
      ((Math.imul(x + 1, 73856093) ^ Math.imul(y + 1, 19349663)) >>> 0) % 100
    const heightScale = variation < 8 ? 0.65 : 1
    matrix.makeScale(1, 1, heightScale)
    matrix.setPosition(x, y, -0.122)
    mazeMesh.setMatrixAt(index, matrix)
  })
  mazeMesh.instanceMatrix.needsUpdate = true
  mazeMesh.castShadow = true
  mazeMesh.receiveShadow = true

  const contactGeometry = new THREE.PlaneGeometry(1.035, 1.035)
  const contactMaterial = new THREE.MeshBasicMaterial({
    color: 0x1d1813,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  })
  const wallContactMesh = new THREE.InstancedMesh(
    contactGeometry,
    contactMaterial,
    Math.max(walls.length, 1),
  )
  wallContactMesh.count = walls.length
  walls.forEach(({ x, y }, index) => {
    matrix.makeTranslation(x, y, 0.002)
    wallContactMesh.setMatrixAt(index, matrix)
  })
  wallContactMesh.instanceMatrix.needsUpdate = true
  wallContactMesh.renderOrder = 1

  return { mazeMesh, wallContactMesh }
}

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

function blendExitIntoGrass(
  material: THREE.MeshStandardMaterial,
  grass: PhotoSurface,
  { escapeX, escapeY }: LevelLayout,
  dimension: number,
  grassSize: number,
) {
  const outward = new THREE.Vector2(
    escapeX < 0 ? -1 : escapeX >= dimension ? 1 : 0,
    escapeY < 0 ? -1 : escapeY >= dimension ? 1 : 0,
  )
  const center = (dimension - 1) / 2
  const edge = new THREE.Vector2(
    escapeX - center,
    escapeY - center,
  ).addScaledVector(outward, -0.5)

  material.customProgramCacheKey = () => 'floor-exit-grass'
  material.onBeforeCompile = (shader) => {
    shader.uniforms.exitEdge = { value: edge }
    shader.uniforms.exitOutward = { value: outward }
    shader.uniforms.exitGrassSize = { value: grassSize }
    shader.uniforms.exitGrassRepeat = { value: grass.map.repeat.clone() }
    shader.uniforms.exitGrassMap = { value: grass.map }
    shader.uniforms.exitGrassNormal = { value: grass.normalMap }

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec2 vFloorPosition;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvFloorPosition = position.xy;',
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec2 vFloorPosition;
uniform vec2 exitEdge;
uniform vec2 exitOutward;
uniform float exitGrassSize;
uniform vec2 exitGrassRepeat;
uniform sampler2D exitGrassMap;
uniform sampler2D exitGrassNormal;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
vec2 fromExit = vFloorPosition - exitEdge;
float inward = -dot(fromExit, exitOutward);
float across = abs(dot(fromExit, vec2(-exitOutward.y, exitOutward.x)));
float grassBlend = 0.0;
vec2 grassUv = (vFloorPosition / exitGrassSize + 0.5) * exitGrassRepeat;
vec2 grassDx = dFdx(grassUv);
vec2 grassDy = dFdy(grassUv);
if (inward < 1.35 && across < 0.59) {
  float irregularity = sin(across * 39.0) * sin(fromExit.x * 17.0 + fromExit.y * 23.0);
  float reach = 1.05 + 0.25 * irregularity;
  grassBlend = (1.0 - smoothstep(0.08, reach, inward))
    * (1.0 - smoothstep(0.48, 0.59, across));
  diffuseColor.rgb = mix(diffuseColor.rgb,
    textureGrad(exitGrassMap, grassUv, grassDx, grassDy).rgb, grassBlend);
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.92, grassBlend);',
      )
      .replace(
        '#include <normal_fragment_maps>',
        THREE.ShaderChunk.normal_fragment_maps.replace(
          'mapN.xy *= normalScale;',
          `mapN.xy *= normalScale;
        if (grassBlend > 0.0) {
          vec3 grassN = textureGrad(exitGrassNormal, grassUv, grassDx, grassDy).xyz * 2.0 - 1.0;
          grassN.xy *= 0.75;
          mapN = mix(mapN, grassN, grassBlend);
        }`,
        ),
      )
  }
}

type BuildLevelArgs = {
  scene: THREE.Scene
  maze: MazeGrid
  layout: LevelLayout
  mazeDimension: number
  textures: GameTextures
  wallMaterial: THREE.MeshPhongMaterial
  envMap: THREE.Texture
  camera: THREE.PerspectiveCamera
  light: THREE.PointLight
}

export function buildLevelScene(args: BuildLevelArgs): LevelMeshes {
  const {
    scene,
    maze,
    layout,
    mazeDimension,
    textures,
    wallMaterial,
    envMap,
    camera,
    light,
  } = args
  const { startX, startY } = layout

  const aspect = window.innerWidth / window.innerHeight
  camera.aspect = aspect
  camera.updateProjectionMatrix()
  placeCameraAndLight(layout, camera, light)

  const ballMesh = new THREE.Mesh(
    new THREE.SphereGeometry(
      BALL_RADIUS,
      BALL_SEGMENT_WIDTH,
      BALL_SEGMENT_HEIGHT,
    ),
    createBallMaterial(textures, envMap),
  )
  ballMesh.position.set(startX, startY, BALL_RADIUS)
  ballMesh.quaternion.identity()
  ballMesh.castShadow = true
  ballMesh.receiveShadow = true
  scene.add(ballMesh)

  const { mazeMesh, wallContactMesh } = generateMazeMeshes(maze, wallMaterial)
  scene.add(mazeMesh)
  scene.add(wallContactMesh)

  configureRepeat(textures.grass, mazeDimension * 2.4)

  const grassSize = mazeDimension * 10
  // Both ground planes are flat, and three.js lights and normal-maps them
  // per fragment, so they do not need any subdivision.
  const grassMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(grassSize, grassSize),
    new THREE.MeshStandardMaterial({
      map: textures.grass.map,
      normalMap: textures.grass.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.0,
    }),
  )
  grassMesh.position.set(
    (mazeDimension - 1) / 2,
    (mazeDimension - 1) / 2,
    -0.006,
  )
  // Write the floor depth first so covered grass pixels can be rejected.
  grassMesh.renderOrder = 1
  grassMesh.receiveShadow = true
  scene.add(grassMesh)

  configureRepeat(textures.floor, mazeDimension * 0.32)

  const planeMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(mazeDimension, mazeDimension),
    new THREE.MeshStandardMaterial({
      map: textures.floor.map,
      normalMap: textures.floor.normalMap,
      normalScale: new THREE.Vector2(4.2, 4.2),
      color: 0xfff6ea,
      roughness: 0.52,
      metalness: 0.0,
    }),
  )
  blendExitIntoGrass(
    planeMesh.material,
    textures.grass,
    layout,
    mazeDimension,
    grassSize,
  )
  planeMesh.position.set(
    (mazeDimension - 1) / 2,
    (mazeDimension - 1) / 2,
    -0.001,
  )
  planeMesh.receiveShadow = true
  scene.add(planeMesh)

  return {
    ballMesh,
    mazeMesh,
    wallContactMesh,
    grassMesh,
    planeMesh,
  }
}

export class BallReflection {
  private lastUpdateAt = -Infinity
  private lastX = 0
  private lastY = 0

  /** How long the last cube-camera refresh took, in milliseconds. */
  lastCostMs = 0

  reset() {
    this.lastUpdateAt = -Infinity
    this.lastCostMs = 0
  }

  update(
    ballMesh: THREE.Mesh,
    renderer: THREE.WebGLRenderer,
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
  if (distance <= 0) {
    return
  }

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
