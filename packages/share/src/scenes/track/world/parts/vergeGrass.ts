import * as THREE from 'three'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import {
  Fn,
  cameraPosition,
  distance,
  dot,
  faceDirection,
  float,
  fract,
  mix,
  modelWorldMatrix,
  normalViewGeometry,
  positionLocal,
  sin,
  smoothstep as tslSmoothstep,
  vec2,
  vec4,
} from 'three/tsl'
import { instanceMatrixNode } from 'tinker-share/lib/shaders/instanceMatrix.tsl'
import { smoothstep } from 'tinker-share/lib/math'
import { createFbm, makeRng } from 'tinker-share/lib/textures/noise'

const CHUNK_SIZE = 20
const DRAW_DISTANCE = 30
const roughGrowth = createFbm({ freq: 7, octaves: 2, seed: 5729 })

function makeClump() {
  const rng = makeRng(2981)
  const positions: number[] = []
  const normals: number[] = []
  const colors: number[] = []
  const indices: number[] = []
  for (let blade = 0; blade < 5; blade++) {
    const angle = rng.range(0, Math.PI * 2)
    const x = Math.cos(angle)
    const z = Math.sin(angle)
    const rootX = x * rng.range(0.006, 0.035)
    const rootZ = z * rng.range(0.006, 0.035)
    const width = rng.range(0.003, 0.006)
    const height = rng.range(0.035, 0.085)
    const lean = rng.range(0.015, 0.045)
    const base = positions.length / 3
    for (let row = 0; row < 3; row++) {
      const t = row / 2
      const bend = lean * t * t
      const taper = width * (1 - t)
      const shade = 0.5 + 0.45 * t
      for (const side of row === 2 ? [0] : [-1, 1]) {
        positions.push(
          rootX + x * bend - z * taper * side,
          height * t,
          rootZ + z * bend + x * taper * side,
        )
        normals.push(0, 1, 0)
        colors.push(shade, shade, shade)
      }
    }
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2)
    indices.push(base + 2, base + 3, base + 4)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  )
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  return geometry
}

interface GrassRoot {
  x: number
  y: number
  z: number
  shade: number
  rough: boolean
}

export class VergeGrass {
  readonly group = new THREE.Group()
  private readonly geometry = makeClump()
  private readonly material = new MeshStandardNodeMaterial({
    color: 0x4e5839,
    side: THREE.DoubleSide,
    vertexColors: true,
    roughness: 1,
    envMapIntensity: 0.5,
  })
  private readonly chunks: THREE.InstancedMesh[] = []

  constructor(
    surface: THREE.BufferGeometry,
    triangles: readonly number[],
    roughTriangles: readonly number[],
    barrierOffsets: readonly number[],
    serviceRoad: readonly [number, number],
    seed: number,
  ) {
    this.group.name = 'VergeShortGrass'
    const rng = makeRng(seed)
    const position = surface.getAttribute('position')
    const color = surface.getAttribute('color')
    const shoulder = surface.getAttribute('aShoulder')
    const cells = new Map<number, GrassRoot[]>()
    const cellKey = (cx: number, cz: number) =>
      (cx + 32768) * 65536 + (cz + 32768)
    const a = new THREE.Vector3()
    const b = new THREE.Vector3()
    const c = new THREE.Vector3()
    const ab = new THREE.Vector3()
    const ac = new THREE.Vector3()
    for (const faces of [triangles, roughTriangles]) {
      const rough = faces === roughTriangles
      for (let i = 0; i < faces.length; i += 3) {
        const ia = faces[i]
        const ib = faces[i + 1]
        const ic = faces[i + 2]
        a.fromBufferAttribute(position, ia)
        b.fromBufferAttribute(position, ib)
        c.fromBufferAttribute(position, ic)
        ab.subVectors(b, a)
        ac.subVectors(c, a)
        const area = Math.abs(ab.x * ac.z - ab.z * ac.x) / 2
        const count = Math.floor(area * (rough ? 0.9 : 4) + rng())
        for (let j = 0; j < count; j++) {
          const r = Math.sqrt(rng())
          const u = 1 - r
          const v = r * rng()
          const w = r - v
          const x = u * a.x + v * b.x + w * c.x
          const z = u * a.z + v * b.z + w * c.z
          if (rough) {
            const offset =
              u * barrierOffsets[ia] +
              v * barrierOffsets[ib] +
              w * barrierOffsets[ic]
            if (
              offset < 0.45 ||
              offset > 17 ||
              (offset > serviceRoad[0] - 0.35 && offset < serviceRoad[1] + 0.35)
            )
              continue
            const patch = roughGrowth(
              THREE.MathUtils.euclideanModulo(x * 0.041, 1),
              THREE.MathUtils.euclideanModulo(z * 0.041, 1),
            )
            if (rng() > smoothstep(0.27, 0.7, patch)) continue
          } else {
            const edge =
              u * shoulder.getX(ia) +
              v * shoulder.getX(ib) +
              w * shoulder.getX(ic)
            if (
              rng() >
              smoothstep(0.18, 0.6, edge) * (1 - smoothstep(2.5, 4, edge))
            )
              continue
          }
          const y = u * a.y + v * b.y + w * c.y - 0.008
          const shade =
            u * color.getY(ia) + v * color.getY(ib) + w * color.getY(ic)
          const key = cellKey(
            Math.floor(x / CHUNK_SIZE),
            Math.floor(z / CHUNK_SIZE),
          )
          let roots = cells.get(key)
          if (!roots) cells.set(key, (roots = []))
          roots.push({ x, y, z, shade, rough })
        }
      }
    }

    const pose = new THREE.Object3D()
    const tint = new THREE.Color()
    for (const roots of cells.values()) {
      const mesh = new THREE.InstancedMesh(
        this.geometry,
        this.material,
        roots.length,
      )
      roots.forEach(({ x, y, z, shade, rough }, i) => {
        pose.position.set(x, y, z)
        pose.rotation.y = rng.range(0, Math.PI * 2)
        pose.scale.setScalar(rng.range(0.75, 1.25))
        if (rough) {
          pose.scale.x *= 1.5
          pose.scale.y *= rng.range(1.8, 3.7)
          pose.scale.z *= 1.5
        }
        pose.updateMatrix()
        mesh.setMatrixAt(i, pose.matrix)
        mesh.setColorAt(i, tint.setScalar(shade * rng.range(0.78, 1.13)))
      })
      mesh.computeBoundingBox()
      mesh.computeBoundingSphere()
      mesh.receiveShadow = true
      mesh.userData.shortGrass = true
      mesh.updateMatrixWorld()
      mesh.matrixAutoUpdate = false
      mesh.matrixWorldAutoUpdate = false
      mesh.visible = false
      this.chunks.push(mesh)
      this.group.add(mesh)
    }

    this.material.positionNode = Fn((builder) => {
      const instance = instanceMatrixNode(builder.object)
      const world = instance ? modelWorldMatrix.mul(instance) : modelWorldMatrix
      const root = world.mul(vec4(0, 0, 0, 1)).xyz
      const drawTo = mix(
        16.0,
        DRAW_DISTANCE,
        fract(sin(dot(root.xz, vec2(12.9898, 78.233))).mul(43758.5453)),
      )
      const scale = float(1.0).sub(
        tslSmoothstep(drawTo.sub(6.0), drawTo, distance(root, cameraPosition)),
      )
      return positionLocal.mul(scale)
    })()
    this.material.normalNode = normalViewGeometry.mul(faceDirection)
  }

  update(cameraPosition: THREE.Vector3) {
    for (const mesh of this.chunks) {
      mesh.visible =
        mesh.boundingBox!.distanceToPoint(cameraPosition) < DRAW_DISTANCE
    }
  }

  dispose() {
    this.group.removeFromParent()
    for (const mesh of this.chunks) mesh.dispose()
    this.geometry.dispose()
    this.material.dispose()
  }
}
