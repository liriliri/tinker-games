import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import {
  MeshPhongNodeMaterial,
  MeshStandardNodeMaterial,
} from 'three/webgpu'
import {
  color,
  float,
  mix,
  normalLocal,
  normalMap,
  positionLocal,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { brickWall } from '../../textures/materials/brickWall'
import { wornMetal } from '../../textures/materials/wornMetal'
import { cobblestone } from '../../textures/road/cobblestone'
import { grassGround } from '../../textures/terrain/grassGround'
import type { PhotoSurface } from '../../textures/types'
import type { LevelLayout, MazeGrid } from './maze'

export const BALL_RADIUS = 0.25
export const BALL_SEGMENT_WIDTH = 32
export const BALL_SEGMENT_HEIGHT = 24

export type BallMazeTextures = {
  metal: PhotoSurface
  floor: PhotoSurface
  grass: PhotoSurface
  brick: PhotoSurface
}

function configureRepeatTexture(tex: THREE.Texture, repeat: number) {
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(repeat, repeat)
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.magFilter = THREE.LinearFilter
}

export function configureRepeat(surface: PhotoSurface, repeat: number) {
  configureRepeatTexture(surface.map, repeat)
  configureRepeatTexture(surface.normalMap, repeat)
}

export function loadBallMazeTextures(anisotropy = 4): BallMazeTextures {
  const options = { anisotropy }
  return {
    metal: wornMetal.create(options),
    floor: cobblestone.create(options),
    grass: grassGround.create(options),
    brick: brickWall.create(options),
  }
}

export function createWallMaterial(textures: BallMazeTextures) {
  configureRepeat(textures.brick, 0.5)

  const localPos = positionLocal
  const localNormal = normalLocal
  const sideXUv = vec2(localPos.y, localPos.z).mul(0.5)
  const sideYUv = vec2(localPos.x, localPos.z).mul(0.5)
  const sideUv = localNormal.x
    .abs()
    .greaterThan(localNormal.y.abs())
    .select(sideXUv, sideYUv)
  const wallUv = localNormal.z
    .abs()
    .lessThan(0.6)
    .select(sideUv, uv().mul(0.5))

  // Use local Z so wall AO and top tint stay correct regardless of parent rotation/offset.
  const baseContact = float(1).sub(smoothstep(0.0, 0.1, localPos.z))
  const contactTint = mix(float(1), float(0.4), baseContact)
  const topFace = smoothstep(0.6, 0.92, localNormal.z)
  const topTint = mix(float(1), float(0.84), topFace)

  const material = new MeshPhongNodeMaterial({
    map: textures.brick.map,
    normalMap: textures.brick.normalMap,
    normalScale: new THREE.Vector2(2.7, 2.7),
    specular: 0x24201d,
    shininess: 18,
    color: 0xf2ebe2,
  })
  material.colorNode = vec4(
    texture(textures.brick.map, wallUv)
      .rgb.mul(color(0xf2ebe2))
      .mul(contactTint)
      .mul(topTint),
    1,
  )
  material.normalNode = normalMap(
    texture(textures.brick.normalMap, wallUv),
    vec2(2.7, 2.7),
  )
  return material
}

export function createFloorMaterial(
  textures: BallMazeTextures,
  { escapeX, escapeY }: LevelLayout,
  dimension: number,
  grassSize: number,
) {
  const floorMap = textures.floor.map
  const floorNormal = textures.floor.normalMap
  const grassMap = textures.grass.map
  const grassNormal = textures.grass.normalMap

  const outward = new THREE.Vector2(
    escapeX < 0 ? -1 : escapeX >= dimension ? 1 : 0,
    escapeY < 0 ? -1 : escapeY >= dimension ? 1 : 0,
  )
  const center = (dimension - 1) / 2
  const edge = new THREE.Vector2(
    escapeX - center,
    escapeY - center,
  ).addScaledVector(outward, -0.5)

  const floorPos = positionLocal.xy
  const uEdge = uniform(edge)
  const uOutward = uniform(outward)
  const uGrassSize = uniform(grassSize)
  const uGrassRepeat = uniform(grassMap.repeat.clone())
  const uFloorRepeat = uniform(floorMap.repeat.clone())

  const fromExit = floorPos.sub(uEdge)
  const inward = fromExit.dot(uOutward).negate()
  const perp = vec2(uOutward.y.negate(), uOutward.x)
  const across = fromExit.dot(perp).abs()

  const irregularity = across
    .mul(39.0)
    .sin()
    .mul(fromExit.x.mul(17.0).add(fromExit.y.mul(23.0)).sin())
  const reach = float(1.05).add(irregularity.mul(0.25))
  const rawBlend = float(1)
    .sub(smoothstep(0.08, reach, inward))
    .mul(float(1).sub(smoothstep(0.48, 0.59, across)))
  const insideZone = inward.lessThan(1.35).and(across.lessThan(0.59))
  const grassBlend = insideZone.select(rawBlend, float(0))

  const floorUv = uv().mul(uFloorRepeat)
  const grassUv = floorPos.div(uGrassSize).add(0.5).mul(uGrassRepeat)
  const grassDx = grassUv.dFdx()
  const grassDy = grassUv.dFdy()

  const floorColor = texture(floorMap, floorUv).rgb.mul(color(0xfff6ea))
  const grassColor = texture(grassMap, grassUv).grad(grassDx, grassDy).rgb

  const floorN = texture(floorNormal, floorUv).rgb.mul(2).sub(1)
  const grassN = texture(grassNormal, grassUv)
    .grad(grassDx, grassDy)
    .rgb.mul(2)
    .sub(1)
  const blendedN = mix(
    vec3(floorN.xy.mul(4.2), floorN.z),
    vec3(grassN.xy.mul(0.75), grassN.z),
    grassBlend,
  )

  const material = new MeshStandardNodeMaterial({
    map: floorMap,
    normalMap: floorNormal,
    color: 0xfff6ea,
    roughness: 0.52,
    metalness: 0.0,
  })
  material.colorNode = vec4(mix(floorColor, grassColor, grassBlend), 1)
  material.roughnessNode = mix(float(0.52), float(0.92), grassBlend)
  material.normalNode = normalMap(blendedN.mul(0.5).add(0.5))
  return material
}

export function generateMazeMeshes(
  field: MazeGrid,
  wallMaterial: MeshPhongNodeMaterial,
) {
  const walls: THREE.Vector2[] = []

  for (let i = 0; i < field.dimension; i++) {
    for (let j = 0; j < field.dimension; j++) {
      if (!field[i][j]) continue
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

export function createBallMaterial(
  textures: BallMazeTextures,
  envMap?: THREE.Texture,
) {
  const material = new MeshStandardNodeMaterial({
    map: textures.metal.map,
    color: 0xffffff,
    emissive: 0x241a12,
    emissiveIntensity: 0.22,
    metalness: 0.55,
    roughness: 0.32,
    normalMap: textures.metal.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    ...(envMap ? { envMap, envMapIntensity: 0.82 } : {}),
  })
  const sampled = texture(textures.metal.map, uv())
  material.colorNode = vec4(sampled.rgb.mul(1.28).add(0.035).min(1), sampled.a)
  return material
}

export interface MazeWorldMeshes {
  ballMesh: THREE.Mesh
  mazeMesh: THREE.InstancedMesh
  wallContactMesh: THREE.InstancedMesh
  grassMesh: THREE.Mesh
  planeMesh: THREE.Mesh
}

export function createMazeWorld(options: {
  maze: MazeGrid
  layout: LevelLayout
  textures: BallMazeTextures
  wallMaterial: MeshPhongNodeMaterial
  envMap?: THREE.Texture
  grassScale?: number
  grassRepeatScale?: number
}): MazeWorldMeshes {
  const {
    maze,
    layout,
    textures,
    wallMaterial,
    envMap,
    grassScale = 10,
    grassRepeatScale = 2.4,
  } = options
  const dim = maze.dimension
  const center = (dim - 1) / 2

  const ballMesh = new THREE.Mesh(
    new THREE.SphereGeometry(
      BALL_RADIUS,
      BALL_SEGMENT_WIDTH,
      BALL_SEGMENT_HEIGHT,
    ),
    createBallMaterial(textures, envMap),
  )
  ballMesh.position.set(layout.startX, layout.startY, BALL_RADIUS)
  ballMesh.quaternion.identity()
  ballMesh.castShadow = true
  ballMesh.receiveShadow = true

  const { mazeMesh, wallContactMesh } = generateMazeMeshes(maze, wallMaterial)

  configureRepeat(textures.grass, dim * grassRepeatScale)
  const grassSize = dim * grassScale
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
  grassMesh.position.set(center, center, -0.006)
  grassMesh.renderOrder = 1
  grassMesh.receiveShadow = true

  configureRepeat(textures.floor, dim * 0.32)
  const planeMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(dim, dim),
    createFloorMaterial(textures, layout, dim, grassSize),
  )
  planeMesh.position.set(center, center, -0.001)
  planeMesh.receiveShadow = true

  return { ballMesh, mazeMesh, wallContactMesh, grassMesh, planeMesh }
}
